// OpenJus: painel de atividades. Lista as tarefas do escritório com os três papéis (executor, revisor, interessado),
// as etiquetas e o que a tela precisa para montar a pauta da semana, as atrasadas, as sem data e as concluídas.
// Quem não é do jurídico só vê as tarefas em que tem algum papel (ou as que não têm executor).
import { linha, linhas, query, transacao } from './db.js';
import { falha, texto, inteiro } from './http.js';
import { ehJuridico, exigirMembro } from './auth.js';

const DIAS_CONCLUIDAS = 60; // as concluídas aparecem por este tempo

async function podeMexer(u, tarefaId) {
  const t = await linha('SELECT id, responsavel_id, revisor_id FROM tarefas WHERE id = $1', [tarefaId]);
  if (!t) falha(404, 'Tarefa não encontrada.');
  if (!ehJuridico(u) && t.responsavel_id && t.responsavel_id !== u.id && t.revisor_id !== u.id) falha(403, 'Esta tarefa é de outra pessoa da equipe.');
  return t;
}

export async function rotasAtividades(req, caminho, corpo, u) {
  const m = req.method;
  let r;
  if (caminho === '/api/atividades' && m === 'GET') {
    const soMinhas = !ehJuridico(u);
    const tarefas = await linhas(`SELECT t.id, t.titulo, t.descricao, t.vencimento, t.situacao, t.concluida_em, t.criado_em, t.etapa,
        t.responsavel_id, r.nome AS responsavel_nome, t.revisor_id, rv.nome AS revisor_nome,
        t.cliente_id, c.nome AS cliente_nome, t.processo_id, p.numero_cnj,
        COALESCE((SELECT array_agg(i.usuario_id ORDER BY i.usuario_id) FROM tarefa_interessados i WHERE i.tarefa_id = t.id), '{}') AS interessados,
        COALESCE((SELECT array_agg(e.etiqueta_id ORDER BY e.etiqueta_id) FROM etiquetas_itens e WHERE e.entidade = 'tarefa' AND e.entidade_id = t.id), '{}') AS etiquetas
      FROM tarefas t
      LEFT JOIN usuarios r ON r.id = t.responsavel_id LEFT JOIN usuarios rv ON rv.id = t.revisor_id
      LEFT JOIN clientes c ON c.id = t.cliente_id LEFT JOIN processos p ON p.id = t.processo_id
      WHERE (t.situacao = 'aberta' OR (t.situacao = 'concluida' AND t.concluida_em >= now() - make_interval(days => ${DIAS_CONCLUIDAS})))
        ${soMinhas ? `AND (t.responsavel_id IS NULL OR t.responsavel_id = $1 OR t.revisor_id = $1
          OR EXISTS (SELECT 1 FROM tarefa_interessados i WHERE i.tarefa_id = t.id AND i.usuario_id = $1))` : ''}
      ORDER BY t.vencimento NULLS LAST, t.criado_em LIMIT 2000`, soMinhas ? [u.id] : []);
    return [200, { tarefas, dias_concluidas: DIAS_CONCLUIDAS, ve_todas: !soMinhas }];
  }
  // revisor e interessados de uma tarefa
  if ((r = caminho.match(/^\/api\/tarefas\/(\d+)\/papeis$/)) && m === 'PUT') {
    const id = Number(r[1]);
    await podeMexer(u, id);
    const revisor = corpo.revisor_id === undefined ? undefined : (corpo.revisor_id ? await exigirMembro(inteiro(corpo.revisor_id, { campo: 'revisor' }), u.conta_id) : null);
    let interessados;
    if (corpo.interessados !== undefined) {
      const ids = [...new Set((Array.isArray(corpo.interessados) ? corpo.interessados : []).map((x) => inteiro(x, { campo: 'interessado' })).filter(Boolean))];
      if (ids.length > 20) falha(400, 'No máximo 20 pessoas acompanhando a tarefa.');
      interessados = [];
      for (const pessoa of ids) interessados.push(await exigirMembro(pessoa, u.conta_id));
    }
    await transacao(async () => {
      if (revisor !== undefined) await query('UPDATE tarefas SET revisor_id = $2 WHERE id = $1', [id, revisor]);
      if (interessados !== undefined) {
        await query('DELETE FROM tarefa_interessados WHERE tarefa_id = $1', [id]);
        for (const pessoa of interessados) await query('INSERT INTO tarefa_interessados (tarefa_id, usuario_id) VALUES ($1, $2)', [id, pessoa]);
      }
    });
    const t = await linha('SELECT revisor_id FROM tarefas WHERE id = $1', [id]);
    const ints = await linhas('SELECT usuario_id FROM tarefa_interessados WHERE tarefa_id = $1 ORDER BY usuario_id', [id]);
    return [200, { revisor_id: t.revisor_id, interessados: ints.map((x) => x.usuario_id) }];
  }

  // visões salvas (de cada pessoa)
  if (caminho === '/api/atividades/visoes' && m === 'GET') {
    return [200, { visoes: await linhas('SELECT id, nome, filtros FROM atividades_visoes WHERE usuario_id = $1 ORDER BY lower(nome)', [u.id]) }];
  }
  if (caminho === '/api/atividades/visoes' && m === 'POST') {
    const nome = texto(corpo.nome, { campo: 'o nome da visão', max: 60, obrigatorio: true });
    const f = corpo.filtros && typeof corpo.filtros === 'object' && !Array.isArray(corpo.filtros) ? corpo.filtros : {};
    const json = JSON.stringify(f);
    if (json.length > 2000) falha(400, 'Filtros grandes demais para salvar.');
    if ((await linha('SELECT count(*)::int AS n FROM atividades_visoes WHERE usuario_id = $1', [u.id])).n >= 30) falha(400, 'Você já tem 30 visões salvas. Apague alguma.');
    return [201, { visao: await linha('INSERT INTO atividades_visoes (usuario_id, nome, filtros) VALUES ($1, $2, $3) RETURNING id, nome, filtros', [u.id, nome, json]) }];
  }
  if ((r = caminho.match(/^\/api\/atividades\/visoes\/(\d+)$/)) && m === 'DELETE') {
    const apagada = await linha('DELETE FROM atividades_visoes WHERE id = $1 AND usuario_id = $2 RETURNING id', [Number(r[1]), u.id]);
    if (!apagada) falha(404, 'Visão não encontrada.');
    return [200, { ok: true }];
  }
  return null;
}
