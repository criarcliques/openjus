// OpenJus: Bom dia do escritório. Toda manhã, cada pessoa da equipe recebe no WhatsApp o resumo do próprio dia:
// prazos que vencem hoje, prazos atrasados, audiências e compromissos, intimações a ler e tarefas pendentes.
//
// - Sai pelo WhatsApp que o escritório já conectou (src/whatsapp.js), para o telefone do cadastro de cada pessoa.
//   Com a API oficial da Meta, mensagem iniciada pelo escritório fora da janela de 24 h só passa com modelo aprovado:
//   nesse caso o envio falha e fica registrado (bom_dia_envios), sem tentar de novo no dia.
// - Um envio por pessoa por dia (UNIQUE no banco). Sem pendências, não manda nada, a menos que o escritório peça.
// - O texto não traz nome de parte nem conteúdo de publicação: só o que fazer e o número do processo.
import { banco, comConta, foraDoContexto, linha, linhas, query } from './db.js';
import { falha, booleano, inteiro } from './http.js';
import { ehJuridico } from './auth.js';
import { lerAjustes } from './ajustes.js';
import { hoje } from './datas.js';
import { lerConfig, gravarConfig } from './openjus-comum.js';
import { enviarTexto, jidDoTelefone } from './whatsapp.js';

const PADRAO = { ligado: false, hora: 7, dias_uteis: true, enviar_sem_pendencias: false };
const JANELA_H = 3; // se o servidor estava fora do ar às 7h, ainda manda até as 10h
const MAX_LINHAS = 6;

export async function lerConfigBomDia() {
  const c = await lerConfig();
  return { ...PADRAO, ...(c.bom_dia || {}) };
}

const dataBr = (iso) => String(iso).slice(0, 10).split('-').reverse().slice(0, 2).join('/');
const horaLocal = (d, fuso) => new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' }).format(new Date(d));
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Monta o resumo do dia de uma pessoa (dentro do escritório). Devolve { texto, itens, secoes }. */
export async function montarBomDia(u, { agora = new Date() } = {}) {
  const { fuso } = await lerAjustes();
  const dia = hoje(agora, fuso);
  const juridico = ehJuridico(u);
  const meu = '(responsavel_id = $1 OR responsavel_id IS NULL)';

  const prazos = juridico ? await linhas(`SELECT z.descricao, z.vencimento, z.origem, z.conferido_em, p.numero_cnj FROM prazos z LEFT JOIN processos p ON p.id = z.processo_id
    WHERE z.situacao = 'aberto' AND z.vencimento <= $2 AND (z.responsavel_id = $1 OR z.responsavel_id IS NULL) ORDER BY z.vencimento LIMIT 40`, [u.id, dia]) : [];
  const hojeP = prazos.filter((z) => String(z.vencimento instanceof Date ? z.vencimento.toISOString() : z.vencimento).slice(0, 10) === dia);
  const atras = prazos.filter((z) => !hojeP.includes(z));
  const compromissos = await linhas(`SELECT c.tipo, c.titulo, c.inicio, c.modalidade, p.numero_cnj FROM compromissos c LEFT JOIN processos p ON p.id = c.processo_id
    WHERE c.situacao IN ('agendado', 'confirmado') AND (c.inicio AT TIME ZONE $3)::date = $2::date AND (c.responsavel_id = $1 OR c.responsavel_id IS NULL)
    ORDER BY c.inicio LIMIT 20`, [u.id, dia, fuso]);
  const intim = juridico ? (await linha('SELECT count(*)::int AS n FROM intimacoes WHERE lida_em IS NULL AND NOT cancelada AND principal_id IS NULL')).n : 0;
  const tarefas = await linhas(`SELECT titulo, vencimento FROM tarefas WHERE situacao = 'aberta' AND vencimento IS NOT NULL AND vencimento <= $2 AND ${meu}
    ORDER BY vencimento LIMIT 40`, [u.id, dia]);
  const aConferir = juridico ? (await linha(`SELECT count(*)::int AS n FROM prazos WHERE situacao = 'aberto' AND origem = 'automacao' AND conferido_em IS NULL
    AND (responsavel_id = $1 OR responsavel_id IS NULL)`, [u.id])).n : 0;

  const ROT = { atendimento: 'Atendimento', audiencia: 'Audiência', pericia: 'Perícia', outro: 'Compromisso' };
  const lista = (itens, fn) => {
    const l = itens.slice(0, MAX_LINHAS).map((x) => `- ${fn(x)}`);
    if (itens.length > MAX_LINHAS) l.push(`- e mais ${itens.length - MAX_LINHAS}`);
    return l;
  };
  const secoes = [];
  if (hojeP.length) secoes.push([`Vencem hoje (${hojeP.length}):`, ...lista(hojeP, (z) => `${z.descricao}${z.numero_cnj ? ` · ${z.numero_cnj}` : ''}`)]);
  if (atras.length) secoes.push([`Prazos atrasados (${atras.length}):`, ...lista(atras, (z) => `${z.descricao}${z.numero_cnj ? ` · ${z.numero_cnj}` : ''} (venceu em ${dataBr(z.vencimento instanceof Date ? z.vencimento.toISOString() : z.vencimento)})`)]);
  if (compromissos.length) secoes.push([`Agenda de hoje (${compromissos.length}):`, ...lista(compromissos, (c) => `${horaLocal(c.inicio, fuso)} ${ROT[c.tipo] || 'Compromisso'}${c.titulo ? `: ${c.titulo}` : ''}${c.modalidade === 'online' ? ' (on-line)' : ''}${c.numero_cnj ? ` · ${c.numero_cnj}` : ''}`)]);
  if (tarefas.length) secoes.push([`Tarefas para hoje ou atrasadas (${tarefas.length}):`, ...lista(tarefas, (t) => String(t.titulo).slice(0, 90))]);
  const soltas = [];
  if (intim) soltas.push(`${plural(intim, 'intimação', 'intimações')} a ler.`);
  if (aConferir) soltas.push(`${plural(aConferir, 'prazo calculado', 'prazos calculados')} pela automação a conferir.`);
  if (soltas.length) secoes.push(soltas);

  const itens = hojeP.length + atras.length + compromissos.length + tarefas.length + intim + aConferir;
  const nome = String(u.nome || '').trim().split(/\s+/)[0];
  const cab = `Bom dia${nome ? `, ${nome}` : ''}. Seu dia no escritório (${dataBr(dia)}):`;
  const texto = itens
    ? [cab, ...secoes.map((s) => s.join('\n'))].join('\n\n')
    : `Bom dia${nome ? `, ${nome}` : ''}. Hoje (${dataBr(dia)}) não há prazo vencendo, compromisso nem tarefa atrasada no seu nome.`;
  return { texto, itens, dia, resumo: { vencem_hoje: hojeP.length, atrasados: atras.length, compromissos: compromissos.length, tarefas: tarefas.length, intimacoes: intim, a_conferir: aConferir } };
}

/** Envia o resumo de uma pessoa (dentro do escritório). Grava o resultado; nunca envia duas vezes no dia. */
export async function enviarBomDia(u, { agora = new Date(), forcar = false, enviarFn = enviarTexto } = {}) {
  const cfg = await lerConfigBomDia();
  const r = await montarBomDia(u, { agora });
  const jid = jidDoTelefone(u.telefone);
  if (!jid) return { situacao: 'sem_telefone' };
  if (!forcar) {
    // reserva o dia antes de enviar: duas rodadas ao mesmo tempo não mandam duas mensagens
    const reserva = await linha(`INSERT INTO bom_dia_envios (usuario_id, dia, situacao, itens) VALUES ($1, $2, $3, $4)
      ON CONFLICT (conta_id, usuario_id, dia) DO NOTHING RETURNING id`, [u.id, r.dia, r.itens || cfg.enviar_sem_pendencias ? 'enviado' : 'sem_pendencias', r.itens]);
    if (!reserva) return { situacao: 'ja_enviado' };
    if (!r.itens && !cfg.enviar_sem_pendencias) return { situacao: 'sem_pendencias' };
    try { await enviarFn(u.conta_id, jid, r.texto); return { situacao: 'enviado', itens: r.itens }; }
    catch (e) {
      await query(`UPDATE bom_dia_envios SET situacao = 'falhou', erro = $2 WHERE id = $1`, [reserva.id, String(e.message).slice(0, 300)]);
      return { situacao: 'falhou', erro: e.message };
    }
  }
  await enviarFn(u.conta_id, jid, r.texto);
  return { situacao: 'enviado', itens: r.itens };
}

/** Está na hora? Pura: usada nos testes. */
export function naJanela(cfg, agora, fuso) {
  if (!cfg.ligado) return false;
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: fuso, hour: 'numeric', hourCycle: 'h23', weekday: 'short' }).formatToParts(agora).map((p) => [p.type, p.value]));
  const h = Number(partes.hour);
  if (cfg.dias_uteis && ['Sat', 'Sun'].includes(partes.weekday)) return false;
  return h >= cfg.hora && h < cfg.hora + JANELA_H;
}

/** Uma rodada: passa por todos os escritórios e manda para quem ainda não recebeu hoje. */
export async function rodadaBomDia({ agora = new Date(), enviarFn = enviarTexto } = {}) {
  const contas = (await banco().query('SELECT id FROM contas WHERE ativo ORDER BY id')).rows;
  let enviados = 0;
  for (const { id: contaId } of contas) {
    try {
      enviados += await comConta(contaId, async () => {
        const cfg = await lerConfigBomDia();
        const { fuso } = await lerAjustes();
        if (!naJanela(cfg, agora, fuso)) return 0;
        const dia = hoje(agora, fuso);
        const pessoas = await linhas(`SELECT us.id, us.conta_id, us.nome, us.papel, us.telefone FROM usuarios us
          WHERE us.conta_id = conta_atual() AND us.ativo AND us.bom_dia AND us.telefone IS NOT NULL AND us.telefone <> ''
            AND NOT EXISTS (SELECT 1 FROM bom_dia_envios e WHERE e.usuario_id = us.id AND e.dia = $1) ORDER BY us.id LIMIT 200`, [dia]);
        let n = 0;
        for (const p of pessoas) {
          const r = await enviarBomDia(p, { agora, enviarFn }).catch((e) => ({ situacao: 'falhou', erro: e.message }));
          if (r.situacao === 'enviado') n += 1;
        }
        return n;
      });
    } catch (e) { console.error(`Bom dia do escritório ${contaId}:`, e.message); }
  }
  return enviados;
}

let timer = null;
export function iniciarBomDia({ intervaloMin = 5 } = {}) {
  if (timer || process.env.BOM_DIA === '0') return;
  timer = setInterval(() => foraDoContexto(() => rodadaBomDia()).catch((e) => console.error('Bom dia:', e.message)), intervaloMin * 60000);
  timer.unref();
}
export function pararBomDia() { if (timer) clearInterval(timer); timer = null; }

export async function rotasBomDia(req, caminho, corpo, u) {
  if (!caminho.startsWith('/api/bom-dia')) return null;
  const m = req.method;
  const eu = () => linha('SELECT id, conta_id, nome, papel, telefone, bom_dia FROM usuarios WHERE id = $1 AND conta_id = conta_atual()', [u.id]);

  if (caminho === '/api/bom-dia' && m === 'GET') {
    const cfg = await lerConfigBomDia();
    const pessoa = await eu();
    const previa = await montarBomDia({ ...u, nome: pessoa.nome });
    const ultimos = await linhas(`SELECT e.dia, e.situacao, e.erro, e.itens FROM bom_dia_envios e WHERE e.usuario_id = $1 ORDER BY e.dia DESC LIMIT 7`, [u.id]);
    const equipe = u.papel === 'dono' ? await linhas(`SELECT us.id, us.nome, us.bom_dia, (us.telefone IS NOT NULL AND us.telefone <> '') AS tem_telefone,
        (SELECT e.situacao FROM bom_dia_envios e WHERE e.usuario_id = us.id ORDER BY e.dia DESC LIMIT 1) AS ultimo
      FROM usuarios us WHERE us.conta_id = conta_atual() AND us.ativo ORDER BY lower(us.nome)`) : undefined;
    return [200, { config: cfg, pode_configurar: u.papel === 'dono', eu: { receber: pessoa.bom_dia, tem_telefone: !!jidDoTelefone(pessoa.telefone) }, previa: previa.texto, resumo: previa.resumo, ultimos, equipe }];
  }
  if (caminho === '/api/bom-dia/config' && m === 'PUT') {
    if (u.papel !== 'dono') falha(403, 'Só o responsável pelo escritório liga o Bom dia.');
    const atual = await lerConfigBomDia();
    const novo = { ...atual };
    if (corpo.ligado !== undefined) novo.ligado = booleano(corpo.ligado, false);
    if (corpo.hora !== undefined) novo.hora = inteiro(corpo.hora, { campo: 'a hora', min: 5, max: 11 }) ?? atual.hora;
    if (corpo.dias_uteis !== undefined) novo.dias_uteis = booleano(corpo.dias_uteis, true);
    if (corpo.enviar_sem_pendencias !== undefined) novo.enviar_sem_pendencias = booleano(corpo.enviar_sem_pendencias, false);
    await gravarConfig({ bom_dia: novo });
    return [200, { config: novo }];
  }
  if (caminho === '/api/bom-dia/eu' && m === 'PUT') {
    await query('UPDATE usuarios SET bom_dia = $2 WHERE id = $1 AND conta_id = conta_atual()', [u.id, booleano(corpo.receber, true)]);
    return [200, { receber: booleano(corpo.receber, true) }];
  }
  // manda agora para mim (não conta como o envio do dia)
  if (caminho === '/api/bom-dia/teste' && m === 'POST') {
    const pessoa = await eu();
    if (!jidDoTelefone(pessoa.telefone)) falha(400, 'Cadastre o seu celular em Meu perfil para receber o Bom dia.');
    try { await enviarBomDia({ ...u, nome: pessoa.nome, telefone: pessoa.telefone }, { forcar: true }); }
    catch (e) { falha(e.status || 502, `Não foi possível enviar pelo WhatsApp do escritório: ${e.message}`); }
    return [200, { ok: true }];
  }
  return null;
}
