// OpenJus: quadro de tarefas (kanban). As tarefas são as mesmas de /api/tarefas; aqui elas ganham coluna e ordem.
// A coluna "Feito" e a situação "concluída" andam juntas por gatilho no banco (migracoes/058).
import { linha, linhas, transacao } from './db.js';
import { falha, inteiro, opcao } from './http.js';
import { ehJuridico } from './auth.js';

export const ETAPAS = [
  { id: 'a_fazer', nome: 'A fazer' },
  { id: 'fazendo', nome: 'Fazendo' },
  { id: 'aguardando', nome: 'Aguardando' },
  { id: 'feito', nome: 'Feito' },
];
const IDS = ETAPAS.map((e) => e.id);
const FEITO_DIAS = 14; // a coluna "Feito" mostra só o que foi concluído há pouco

export async function rotasKanban(req, caminho, corpo, u, params) {
  const m = req.method;
  let r;

  if (caminho === '/api/kanban' && m === 'GET') {
    const vals = [];
    const f = [`t.situacao <> 'cancelada'`, `(t.etapa <> 'feito' OR t.concluida_em > now() - interval '${FEITO_DIAS} days')`];
    // quem não é do jurídico vê as próprias e as sem dono, como na lista de tarefas
    if (params.get('de') === 'eu' || !ehJuridico(u)) { vals.push(u.id); f.push(`(t.responsavel_id = $${vals.length} OR t.responsavel_id IS NULL)`); }
    const resp = inteiro(params.get('responsavel'), { campo: 'responsável' });
    if (resp && ehJuridico(u)) { vals.push(resp); f.push(`t.responsavel_id = $${vals.length}`); }
    const tarefas = await linhas(`SELECT t.id, t.titulo, t.descricao, t.vencimento, t.etapa, t.ordem, t.situacao, t.origem, t.intimacao_id,
        t.responsavel_id, r.nome AS responsavel_nome, t.cliente_id, c.nome AS cliente_nome, t.processo_id, p.numero_cnj,
        t.concluida_em, t.criado_em
      FROM tarefas t LEFT JOIN usuarios r ON r.id = t.responsavel_id LEFT JOIN clientes c ON c.id = t.cliente_id
      LEFT JOIN processos p ON p.id = t.processo_id WHERE ${f.join(' AND ')}
      ORDER BY t.ordem, t.vencimento NULLS LAST, t.id LIMIT 800`, vals);
    return [200, { colunas: ETAPAS.map((e) => ({ ...e, tarefas: tarefas.filter((t) => t.etapa === e.id) })) }];
  }

  // mover o cartão: { etapa, antes_de? } — antes_de é o cartão que fica logo abaixo (sem ele, vai para o fim da coluna)
  if ((r = caminho.match(/^\/api\/tarefas\/(\d+)\/mover$/)) && m === 'POST') {
    const id = Number(r[1]);
    const etapa = opcao(corpo.etapa, IDS, { campo: 'a coluna' });
    if (!etapa) falha(400, 'Informe a coluna de destino.');
    const antesDe = inteiro(corpo.antes_de, { campo: 'antes_de' });
    const tarefa = await transacao(async () => {
      const t = await linha('SELECT id, responsavel_id, situacao FROM tarefas WHERE id = $1 FOR UPDATE', [id]);
      if (!t) falha(404, 'Tarefa não encontrada.');
      if (t.situacao === 'cancelada') falha(400, 'Tarefa cancelada não entra no quadro. Reabra antes.');
      if (!ehJuridico(u) && t.responsavel_id && t.responsavel_id !== u.id) falha(403, 'Esta tarefa é de outra pessoa da equipe.');
      let ordem;
      const alvo = antesDe && antesDe !== id ? await linha('SELECT ordem FROM tarefas WHERE id = $1 AND etapa = $2', [antesDe, etapa]) : null;
      if (alvo) {
        const acima = await linha(`SELECT max(ordem) AS o FROM tarefas WHERE etapa = $1 AND ordem < $2 AND id <> $3 AND situacao <> 'cancelada'`, [etapa, alvo.ordem, id]);
        ordem = acima?.o === null || acima?.o === undefined ? Number(alvo.ordem) - 1 : (Number(acima.o) + Number(alvo.ordem)) / 2;
      } else {
        const fim = await linha(`SELECT max(ordem) AS o FROM tarefas WHERE etapa = $1 AND id <> $2 AND situacao <> 'cancelada'`, [etapa, id]);
        ordem = (fim?.o === null || fim?.o === undefined ? 0 : Number(fim.o)) + 1;
      }
      return linha('UPDATE tarefas SET etapa = $2, ordem = $3 WHERE id = $1 RETURNING *', [id, etapa, ordem]);
    });
    return [200, { tarefa }];
  }
  return null;
}
