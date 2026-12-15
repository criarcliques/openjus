// Propostas do OpenJus IA: a IA monta, a pessoa confirma. As ferramentas *_propor só gravam a proposta (pendente);
// confirmar chama a MESMA rota de quem cria à mão (mesmas validações, mesmo cálculo de prazo, mesmos lembretes), com a
// identidade de quem confirmou. Nada é criado sem o clique da pessoa.
import { linha, query, transacao } from '../db.js';
import { falha } from '../http.js';
import { ehAdvogado, ehJuridico } from '../auth.js';
import { pode, comCargo } from '../cargos.js';
import { registrarAuditoria } from '../auditoria.js';
import { rotasEscritorio } from '../rotas-escritorio.js';
import { rotasSecretaria } from '../secretaria.js';

const VALIDADE_H = 24;
const MAX_PENDENTES = 12; // por conversa

// tipo → como criar de verdade
const TIPOS = {
  tarefa: { modulo: 'agenda', rota: rotasEscritorio, caminho: '/api/tarefas', chave: 'tarefa', nome: 'Tarefa', destino: 'agenda' },
  compromisso: { modulo: 'agenda', rota: rotasSecretaria, caminho: '/api/compromissos', chave: 'compromisso', nome: 'Compromisso', destino: 'agenda' },
  prazo: { modulo: 'processos', rota: rotasEscritorio, caminho: '/api/prazos', chave: 'prazo', nome: 'Prazo', destino: 'prazos', soAdvogado: true },
};

/** Por que esta pessoa não pode criar este tipo (ou null). Conferido ao propor E ao confirmar. */
export function motivoSemCriar(tipo, u) {
  const t = TIPOS[tipo];
  if (!t) return 'Tipo de proposta desconhecido.';
  if (t.soAdvogado && !ehAdvogado(u)) return 'Só advogado(a) cria prazo processual.';
  if (comCargo(u) && !pode(u.cargo.permissoes, t.modulo, 'criar')) return 'O seu cargo não permite criar isso.';
  return null;
}

/** Grava a proposta pendente. → o que vai para a tela ({ id, tipo, estado, ...cartao }) */
export async function criarProposta({ u, conversaId, tipo, dados, cartao }) {
  const pendentes = (await linha(`SELECT count(*)::int AS n FROM ia_propostas WHERE conversa_id = $1 AND estado = 'pendente'`, [conversaId])).n;
  if (pendentes >= MAX_PENDENTES) return { erro: 'Há propostas demais aguardando nesta conversa. Peça para a pessoa confirmar ou descartar as anteriores.' };
  const p = await linha('INSERT INTO ia_propostas (conversa_id, usuario_id, tipo, dados, cartao) VALUES ($1, $2, $3, $4, $5) RETURNING id', [conversaId, u.id, tipo, JSON.stringify(dados), JSON.stringify(cartao)]);
  return { id: p.id, tipo, estado: 'pendente', ...cartao };
}

export const apresentarProposta = (p) => ({ id: p.id, tipo: p.tipo, estado: p.estado, criado_id: p.criado_id, destino: TIPOS[p.tipo]?.destino || null, ...p.cartao });

async function ler(id) {
  const p = await linha('SELECT id, tipo, dados, cartao, estado, criado_id, criado_em FROM ia_propostas WHERE id = $1', [id]);
  if (!p) falha(404, 'Proposta não encontrada.');
  if (p.estado === 'pendente' && Date.now() - new Date(p.criado_em).getTime() > VALIDADE_H * 3600000) {
    await query(`UPDATE ia_propostas SET estado = 'expirada', decidido_em = now() WHERE id = $1 AND estado = 'pendente'`, [id]);
    p.estado = 'expirada';
  }
  return p;
}

export async function rotasPropostas(req, caminho, corpo, u) {
  const r = caminho.match(/^\/api\/ia\/propostas\/(\d+)\/(confirmar|descartar)$/);
  if (!r || req.method !== 'POST') return null;
  const id = Number(r[1]);
  const p = await ler(id);
  if (p.estado === 'expirada') falha(409, 'Esta proposta venceu (24 horas). Peça de novo à IA.');
  if (p.estado !== 'pendente') falha(409, p.estado === 'confirmada' ? 'Esta proposta já foi confirmada.' : 'Esta proposta já foi descartada.');
  if (r[2] === 'descartar') {
    await query(`UPDATE ia_propostas SET estado = 'descartada', decidido_em = now() WHERE id = $1 AND estado = 'pendente'`, [id]);
    return [200, { proposta: apresentarProposta({ ...p, estado: 'descartada' }) }];
  }
  const sem = motivoSemCriar(p.tipo, u);
  if (sem) falha(403, sem);
  const t = TIPOS[p.tipo];
  // tudo ou nada: se a criação falhar (cliente apagado, data que já passou), a proposta segue pendente
  const criadoId = await transacao(async () => {
    const trava = await linha(`UPDATE ia_propostas SET estado = 'confirmada', decidido_em = now() WHERE id = $1 AND estado = 'pendente' RETURNING id`, [id]);
    if (!trava) falha(409, 'Esta proposta já foi decidida.'); // dois cliques
    const pedido = Object.create(req, { method: { value: 'POST' } });
    const resp = await t.rota(pedido, t.caminho, p.dados, u, new URLSearchParams());
    if (!resp || resp[0] !== 201) falha(resp?.[0] >= 400 ? resp[0] : 500, resp?.[1]?.erro || 'Não foi possível criar.');
    const novoId = resp[1][t.chave].id;
    await query('UPDATE ia_propostas SET criado_id = $2 WHERE id = $1', [id, novoId]);
    return novoId;
  });
  await registrarAuditoria({ usuario: u, acao: 'ia_proposta_confirmada', entidade: t.chave, entidadeId: criadoId, depois: { proposta_id: id, campos: Object.keys(p.dados) }, req });
  return [200, { proposta: apresentarProposta({ ...p, estado: 'confirmada', criado_id: criadoId }) }];
}

