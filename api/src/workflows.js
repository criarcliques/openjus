// OpenJus: Workflows. O modelo de tarefas de cada rotina do escritório (contratação, requerimento no INSS, inicial,
// cumprimento de sentença...), com o prazo de cada tarefa e os honorários. Aplicar a um cliente ou a um processo cria
// todas as tarefas de uma vez, com as datas já contadas pelos feriados do escritório.
import { linha, linhas, query, transacao } from './db.js';
import { falha, texto, inteiro, booleano, data } from './http.js';
import { exigirJuridico, exigirAdvogado, exigirMembro } from './auth.js';
import { calcularVencimento, hoje } from './datas.js';
import { lerAjustes } from './ajustes.js';
import { exigirFaturar } from './rotas-cobranca.js';
import { registrarAuditoria } from './auditoria.js';

const MAX_ETAPAS = 60;

function lerEtapas(lista) {
  if (!Array.isArray(lista) || !lista.length) falha(400, 'Inclua ao menos uma tarefa no workflow.');
  if (lista.length > MAX_ETAPAS) falha(400, `No máximo ${MAX_ETAPAS} tarefas por workflow.`);
  return lista.map((e, i) => ({
    titulo: texto(e?.titulo, { campo: `o título da tarefa ${i + 1}`, max: 200, obrigatorio: true }),
    descricao: texto(e?.descricao, { campo: 'descrição', max: 2000 }),
    dias: inteiro(e?.dias ?? 0, { campo: `o prazo da tarefa ${i + 1}`, min: 0, max: 3650 }) ?? 0,
    dias_uteis: booleano(e?.dias_uteis, true),
  }));
}

function lerWorkflow(c) {
  const honorario = c.honorario_centavos === null || c.honorario_centavos === undefined || c.honorario_centavos === '' ? null
    : inteiro(c.honorario_centavos, { campo: 'o valor dos honorários', min: 1, max: 1000000000 });
  return {
    nome: texto(c.nome, { campo: 'o nome', max: 120, obrigatorio: true }),
    descricao: texto(c.descricao, { campo: 'descrição', max: 1000 }),
    honorario_centavos: honorario,
    honorario_descricao: honorario ? texto(c.honorario_descricao, { campo: 'a descrição dos honorários', max: 250 }) : null,
    honorario_parcelas: honorario ? (inteiro(c.honorario_parcelas, { campo: 'parcelas', min: 1, max: 120 }) || 1) : 1,
  };
}

async function completo(id) {
  const w = await linha('SELECT * FROM workflows WHERE id = $1', [id]);
  if (!w) return null;
  w.honorario_centavos = w.honorario_centavos === null ? null : Number(w.honorario_centavos);
  w.etapas = await linhas('SELECT id, ordem, titulo, descricao, dias, dias_uteis FROM workflow_etapas WHERE workflow_id = $1 ORDER BY ordem, id', [id]);
  return w;
}

async function gravarEtapas(workflowId, etapas) {
  await query('DELETE FROM workflow_etapas WHERE workflow_id = $1', [workflowId]);
  for (const [i, e] of etapas.entries()) {
    await query('INSERT INTO workflow_etapas (workflow_id, ordem, titulo, descricao, dias, dias_uteis) VALUES ($1, $2, $3, $4, $5, $6)',
      [workflowId, i + 1, e.titulo, e.descricao, e.dias, e.dias_uteis]);
  }
}

/** datas de cada etapa a partir do início (0 dias = o próprio dia) */
export function datasDasEtapas(etapas, inicio, feriados = []) {
  return etapas.map((e) => (e.dias > 0 ? calcularVencimento(inicio, e.dias, { diasUteis: e.dias_uteis, feriados }) : inicio));
}

export async function rotasWorkflows(req, caminho, corpo, u) {
  const m = req.method;
  let r;
  if (caminho === '/api/workflows' && m === 'GET') {
    exigirJuridico(u);
    const lista = await linhas(`SELECT w.*, (SELECT count(*) FROM workflow_etapas e WHERE e.workflow_id = w.id)::int AS tarefas,
        (SELECT count(*) FROM workflow_aplicacoes a WHERE a.workflow_id = w.id)::int AS aplicacoes
      FROM workflows w WHERE w.ativo ORDER BY lower(w.nome)`);
    for (const w of lista) w.honorario_centavos = w.honorario_centavos === null ? null : Number(w.honorario_centavos);
    return [200, { workflows: lista }];
  }
  if (caminho === '/api/workflows' && m === 'POST') {
    exigirAdvogado(u);
    const w = lerWorkflow(corpo);
    const etapas = lerEtapas(corpo.etapas);
    const id = await transacao(async () => {
      const novo = await linha(`INSERT INTO workflows (nome, descricao, honorario_descricao, honorario_centavos, honorario_parcelas, criado_por)
        VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [w.nome, w.descricao, w.honorario_descricao, w.honorario_centavos, w.honorario_parcelas, u.id]);
      await gravarEtapas(novo.id, etapas);
      return novo.id;
    });
    return [201, { workflow: await completo(id) }];
  }
  if ((r = caminho.match(/^\/api\/workflows\/(\d+)$/))) {
    const id = Number(r[1]);
    const atual = await linha('SELECT id FROM workflows WHERE id = $1 AND ativo', [id]);
    if (!atual) falha(404, 'Workflow não encontrado.');
    if (m === 'GET') { exigirJuridico(u); return [200, { workflow: await completo(id) }]; }
    if (m === 'PUT') {
      exigirAdvogado(u);
      const w = lerWorkflow(corpo);
      const etapas = lerEtapas(corpo.etapas);
      await transacao(async () => {
        await query(`UPDATE workflows SET nome = $2, descricao = $3, honorario_descricao = $4, honorario_centavos = $5, honorario_parcelas = $6, atualizado_em = now() WHERE id = $1`,
          [id, w.nome, w.descricao, w.honorario_descricao, w.honorario_centavos, w.honorario_parcelas]);
        await gravarEtapas(id, etapas);
      });
      return [200, { workflow: await completo(id) }];
    }
    if (m === 'DELETE') {
      exigirAdvogado(u);
      // some da lista; as tarefas já criadas e o histórico de aplicações ficam
      await query('UPDATE workflows SET ativo = false, atualizado_em = now() WHERE id = $1', [id]);
      return [200, { ok: true }];
    }
  }
  // prévia das datas e aplicação
  if ((r = caminho.match(/^\/api\/workflows\/(\d+)\/(previa|aplicar)$/)) && m === 'POST') {
    exigirJuridico(u);
    const w = await completo(Number(r[1]));
    if (!w || !w.ativo) falha(404, 'Workflow não encontrado.');
    const { feriados, fuso } = await lerAjustes();
    const inicio = data(corpo.inicio, { campo: 'início' }) || hoje(new Date(), fuso);
    const datas = datasDasEtapas(w.etapas, inicio, feriados);
    if (r[2] === 'previa') return [200, { inicio, etapas: w.etapas.map((e, i) => ({ titulo: e.titulo, dias: e.dias, dias_uteis: e.dias_uteis, vencimento: datas[i] })) }];

    const clienteId = inteiro(corpo.cliente_id, { campo: 'cliente' });
    const processoId = inteiro(corpo.processo_id, { campo: 'processo' });
    if (clienteId && !(await linha('SELECT 1 FROM clientes WHERE id = $1', [clienteId]))) falha(400, 'Cliente não encontrado.');
    if (processoId && !(await linha('SELECT 1 FROM processos WHERE id = $1', [processoId]))) falha(400, 'Processo não encontrado.');
    const responsavelId = corpo.responsavel_id ? await exigirMembro(inteiro(corpo.responsavel_id, { campo: 'responsável' }), u.conta_id) : u.id;
    // honorários: só com cliente, e só para quem pode faturar. Sem permissão, as tarefas saem e a resposta avisa.
    const querHonorario = !!w.honorario_centavos && booleano(corpo.criar_honorario, true);
    let podeHonorario = false;
    if (querHonorario && clienteId) podeHonorario = await exigirFaturar(u).then(() => true, () => false);

    const feito = await transacao(async () => {
      const ap = await linha(`INSERT INTO workflow_aplicacoes (workflow_id, workflow_nome, cliente_id, processo_id, inicio, tarefas, aplicado_por)
        VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [w.id, w.nome, clienteId, processoId, inicio, w.etapas.length, u.id]);
      const tarefas = [];
      for (const [i, e] of w.etapas.entries()) {
        tarefas.push(await linha(`INSERT INTO tarefas (titulo, descricao, vencimento, responsavel_id, cliente_id, processo_id, criado_por, workflow_aplicacao_id, ordem)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, titulo, vencimento`,
        [e.titulo, e.descricao, datas[i], responsavelId, clienteId, processoId, u.id, ap.id, i + 1]));
      }
      let honorarioId = null;
      if (podeHonorario) {
        honorarioId = (await linha(`INSERT INTO honorarios (cliente_id, processo_id, descricao, modalidade, valor_total_centavos, parcelas, vencimento, criado_por)
          VALUES ($1, $2, $3, 'fixo', $4, $5, $6, $7) RETURNING id`,
        [clienteId, processoId, w.honorario_descricao || w.nome, w.honorario_centavos, w.honorario_parcelas, inicio, u.id])).id;
        await query('UPDATE workflow_aplicacoes SET honorario_id = $2 WHERE id = $1', [ap.id, honorarioId]);
      }
      return { aplicacao_id: ap.id, tarefas, honorario_id: honorarioId };
    });
    await registrarAuditoria({ usuario: u, acao: 'workflow.aplicar', entidade: 'workflow', entidadeId: w.id, depois: { aplicacao_id: feito.aplicacao_id, cliente_id: clienteId, processo_id: processoId, tarefas: feito.tarefas.length, honorario_id: feito.honorario_id }, req });
    const aviso = querHonorario && !feito.honorario_id
      ? (clienteId ? 'As tarefas foram criadas. Os honorários não: você não tem permissão para lançar contratos.' : 'As tarefas foram criadas. Os honorários não: escolha um cliente para lançar o contrato.')
      : null;
    return [201, { ...feito, aviso }];
  }
  return null;
}
