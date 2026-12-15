// OpenJus Previdenciário (P1): análise previdenciária por cliente, com períodos tipados.
//
//   GET    /api/previdenciario/analises?cliente_id=      lista
//   POST   /api/previdenciario/analises                  cria (vazia ou com a leitura do CNIS em `cnis`)
//   GET    /api/previdenciario/analises/:id              análise, períodos e resultado
//   PATCH  /api/previdenciario/analises/:id              título, segurado, data de referência e premissas
//   DELETE /api/previdenciario/analises/:id
//   POST   /api/previdenciario/analises/:id/duplicar     copia períodos e salários (origem_id)
//   PUT    /api/previdenciario/analises/:id/periodos     substitui a lista (valida tudo e registra antes e depois)
//   POST   /api/previdenciario/analises/:id/cnis         troca os períodos de origem CNIS pelos de uma nova leitura
//   POST   /api/previdenciario/analises/:id/conferir     advogado marca conferido (ou volta para a conferir)
//   GET    /api/previdenciario/analises/:id/historico    alterações dos períodos
//   GET    /api/previdenciario/catalogo                  categorias, origens e opções para a tela
//
// Ler e montar a análise: quem tem acesso jurídico. Marcar conferido: advogado. Mexer nos períodos volta a análise
// para "a conferir". O cálculo roda no servidor a cada gravação e o resultado fica guardado com a versão do motor.
import { linha, linhas, query, transacao } from './db.js';
import { falha, inteiro, booleano } from './http.js';
import { exigirJuridico, exigirAdvogado } from './auth.js';
import { registrarAuditoria } from './auditoria.js';
import { ErroCalculo, dataValida } from './calculo/numeros.js';
import { analisarPeriodos, normalizarPeriodos, vinculosParaRegras, CATEGORIAS, ESPECIAIS, ORIGENS, DEFICIENCIAS } from './calculo/prev-periodos.js';
import { calcular } from './calculos.js';

const dia = (v) => (v instanceof Date ? v.toISOString() : String(v ?? '')).slice(0, 10) || null;
const CAMPOS_PERIODO = ['inicio', 'fim', 'categoria', 'especial', 'fator_personalizado', 'deficiencia', 'conta_carencia', 'considerar', 'origem', 'cnis_seq', 'empregador', 'cnpj', 'indicadores', 'justificativa'];
const apresentarPeriodo = (p) => ({ id: p.id, ...Object.fromEntries(CAMPOS_PERIODO.map((k) => [k, k === 'inicio' || k === 'fim' ? dia(p[k]) : p[k]])), atualizado_em: p.atualizado_em, atualizado_por_nome: p.atualizado_por_nome ?? null });
const soCampos = (p) => Object.fromEntries(CAMPOS_PERIODO.map((k) => [k, k === 'inicio' || k === 'fim' ? dia(p[k]) : p[k] ?? null]));
const apresentar = (a) => ({
  id: a.id, cliente_id: a.cliente_id, cliente_nome: a.cliente_nome ?? null, processo_id: a.processo_id, numero_cnj: a.numero_cnj ?? null, origem_id: a.origem_id,
  titulo: a.titulo, sexo: a.sexo, data_nascimento: dia(a.data_nascimento), der: dia(a.der), premissas: a.premissas || {}, estado: a.estado,
  conferido_em: a.conferido_em, conferido_por_nome: a.conferido_por_nome ?? null, criado_em: a.criado_em, atualizado_em: a.atualizado_em, criado_por_nome: a.criado_por_nome ?? null,
  tempo: a.resultado?.contagem?.totais?.texto ?? null, carencia_meses: a.resultado?.contagem?.totais?.carencia_meses ?? null,
  alertas: a.resultado?.contagem?.alertas?.filter((x) => x.nivel !== 'info').length ?? 0,
});
const SELECAO = `SELECT a.*, cl.nome AS cliente_nome, p.numero_cnj, uc.nome AS criado_por_nome, uf.nome AS conferido_por_nome
  FROM prev_analises a JOIN clientes cl ON cl.id = a.cliente_id LEFT JOIN processos p ON p.id = a.processo_id
  LEFT JOIN usuarios uc ON uc.id = a.criado_por LEFT JOIN usuarios uf ON uf.id = a.conferido_por`;

function dataDe(v, campo) {
  const s = String(v ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !dataValida(s)) falha(400, `Informe ${campo} (dia, mês e ano).`);
  return s;
}
function premissasDe(p, atual = {}) {
  const r = { ...atual };
  if (p && typeof p === 'object') {
    if ('professor' in p) r.professor = booleano(p.professor, false);
    if ('projetar' in p) r.projetar = booleano(p.projetar, true);
    if ('expectativa_sobrevida' in p) {
      const es = p.expectativa_sobrevida === null || String(p.expectativa_sobrevida).trim() === '' ? null : String(p.expectativa_sobrevida).trim().replace(',', '.');
      if (es !== null && !/^\d{1,2}(\.\d{1,4})?$/.test(es)) falha(400, 'Expectativa de sobrevida inválida. Informe como na tábua do IBGE (por exemplo, 22,5).');
      r.expectativa_sobrevida = es;
    }
  }
  return r;
}

// espécies de benefício do CNIS que viram período da análise (o motor decide se o benefício está intercalado)
const ESPECIE = { 31: 'beneficio_incapacidade', 91: 'beneficio_incapacidade', 32: 'aposentadoria_invalidez', 92: 'aposentadoria_invalidez', 80: 'salario_maternidade' };

/** Leitura do CNIS (resposta de POST /api/calculos/cnis/ler) → períodos tipados, salários e alertas da leitura. */
export function periodosDaLeitura(cnis) {
  if (!cnis || typeof cnis !== 'object' || !Array.isArray(cnis.periodos)) falha(400, 'Leitura do CNIS inválida. Envie o extrato de novo.');
  const porSeq = new Map((Array.isArray(cnis.vinculos) ? cnis.vinculos : []).map((v) => [Number(v.seq), v]));
  const periodos = cnis.periodos.slice(0, 300).map((p) => {
    const v = porSeq.get(Number(p.seq)) || {};
    return {
      inicio: p.inicio, fim: p.fim || null, categoria: CATEGORIAS[v.tipo] ? v.tipo : 'outro', especial: 'comum', origem: 'cnis',
      cnis_seq: Number.isInteger(Number(p.seq)) ? Number(p.seq) : null, empregador: v.origem || p.descricao || null, cnpj: v.cnpj || null,
      indicadores: Array.isArray(v.indicadores) ? v.indicadores : [],
    };
  });
  for (const b of Array.isArray(cnis.beneficios) ? cnis.beneficios : []) {
    const categoria = ESPECIE[Number(b.especie)];
    if (!categoria || !b.inicio) continue;
    periodos.push({ inicio: b.inicio, fim: b.fim || null, categoria, especial: 'comum', origem: 'cnis', cnis_seq: Number.isInteger(Number(b.seq)) ? Number(b.seq) : null,
      empregador: `Benefício ${b.especie}${b.nb ? ` · NB ${b.nb}` : ''}`.slice(0, 120), indicadores: [] });
  }
  periodos.sort((a, b) => (a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : 0));
  const salarios = (Array.isArray(cnis.salarios) ? cnis.salarios : []).filter((s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s?.competencia)) && Number.isSafeInteger(s.valor_centavos) && s.valor_centavos > 0).slice(0, 720);
  // da leitura ficam só os alertas que a análise não refaz: o do benefício (agora ele é um período e o motor decide) e
  // os de indicador do vínculo (o motor repete por período) saem
  const repetido = (al) => /^Benefício /.test(String(al.texto)) || (porSeq.get(Number(al.seq))?.indicadores || []).some((ind) => String(al.texto).includes(`: ${ind}, `));
  const alertas = (Array.isArray(cnis.alertas) ? cnis.alertas : []).filter((al) => al && !repetido(al)).slice(0, 100).map((a) => ({ seq: a.seq ?? null, nivel: ['info', 'atencao', 'bloqueia'].includes(a.nivel) ? a.nivel : 'atencao', texto: String(a.texto || '').slice(0, 600) }));
  return { periodos, salarios, alertas };
}

async function lerPeriodos(analiseId) {
  return linhas(`SELECT p.*, u.nome AS atualizado_por_nome FROM prev_periodos p LEFT JOIN usuarios u ON u.id = p.atualizado_por
    WHERE p.analise_id = $1 ORDER BY p.ordem, p.inicio, p.id`, [analiseId]);
}

/** roda o motor com o que está gravado e guarda o resultado; nunca derruba a gravação por causa do cálculo das regras */
async function recalcular(analiseId) {
  const a = await linha('SELECT * FROM prev_analises WHERE id = $1', [analiseId]);
  const periodos = (await lerPeriodos(analiseId)).map(soCampos);
  const entrada = { sexo: a.sexo, data_nascimento: dia(a.data_nascimento), der: dia(a.der), periodos };
  const contagem = analisarPeriodos(entrada);
  let regras = null; let regrasErro = null;
  const vinculos = vinculosParaRegras(entrada, contagem).filter((v) => v.inicio <= entrada.der);
  if (vinculos.length) {
    const sal = await linhas('SELECT competencia, valor_centavos FROM prev_salarios WHERE analise_id = $1 AND considerar ORDER BY competencia', [analiseId]);
    try {
      regras = await calcular('previdenciario', { sexo: a.sexo, data_nascimento: entrada.data_nascimento, der: entrada.der, professor: a.premissas?.professor === true,
        projetar: a.premissas?.projetar !== false, expectativa_sobrevida: a.premissas?.expectativa_sobrevida ?? null, vinculos,
        salarios: sal.map((s) => ({ competencia: dia(s.competencia).slice(0, 7), valor_centavos: Number(s.valor_centavos) })) });
    } catch (e) { if (e?.status === 400) regrasErro = e.message; else throw e; }
  }
  const resultado = { contagem, regras, regras_erro: regrasErro, calculado_em: new Date().toISOString() };
  await query('UPDATE prev_analises SET resultado = $2, atualizado_em = now() WHERE id = $1', [analiseId, JSON.stringify(resultado)]);
  return resultado;
}

async function gravarPeriodos(analiseId, lista, u, { soOrigem = null } = {}) {
  const atuais = await linhas('SELECT * FROM prev_periodos WHERE analise_id = $1', [analiseId]);
  const porId = new Map(atuais.map((p) => [p.id, p]));
  const vistos = new Set();
  const hist = (periodoId, acao, antes, depois) => query(`INSERT INTO prev_periodos_historico (analise_id, periodo_id, acao, antes, depois, usuario_id, usuario_nome) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [analiseId, periodoId, acao, antes ? JSON.stringify(antes) : null, depois ? JSON.stringify(depois) : null, u.id, u.nome]);
  const valores = (p, ordem) => [p.inicio, p.fim, p.categoria, p.especial, p.fator_personalizado, p.deficiencia, p.conta_carencia, p.considerar, p.origem, p.cnis_seq, p.empregador, p.cnpj, p.indicadores, p.justificativa, ordem, u.id];
  let mudou = 0;
  for (const [ordem, p] of lista.entries()) {
    const antigo = p.id ? porId.get(p.id) : null;
    if (p.id && !antigo) falha(409, 'A lista de períodos mudou em outra janela. Recarregue a análise.');
    if (antigo) {
      vistos.add(antigo.id);
      const antes = soCampos(antigo); const depois = soCampos(p);
      if (JSON.stringify(antes) !== JSON.stringify(depois)) {
        await query(`UPDATE prev_periodos SET inicio=$1, fim=$2, categoria=$3, especial=$4, fator_personalizado=$5, deficiencia=$6, conta_carencia=$7, considerar=$8, origem=$9, cnis_seq=$10,
          empregador=$11, cnpj=$12, indicadores=$13, justificativa=$14, ordem=$15, atualizado_por=$16, atualizado_em=now() WHERE id=$17`, [...valores(p, ordem), antigo.id]);
        await hist(antigo.id, 'alterar', antes, depois); mudou += 1;
      } else if (antigo.ordem !== ordem) await query('UPDATE prev_periodos SET ordem = $2 WHERE id = $1', [antigo.id, ordem]);
    } else {
      const novo = await linha(`INSERT INTO prev_periodos (inicio, fim, categoria, especial, fator_personalizado, deficiencia, conta_carencia, considerar, origem, cnis_seq, empregador, cnpj, indicadores, justificativa, ordem, atualizado_por, analise_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`, [...valores(p, ordem), analiseId]);
      await hist(novo.id, 'criar', null, soCampos(p)); mudou += 1;
    }
  }
  for (const antigo of atuais) {
    if (vistos.has(antigo.id) || (soOrigem && antigo.origem !== soOrigem)) continue;
    await query('DELETE FROM prev_periodos WHERE id = $1', [antigo.id]);
    await hist(antigo.id, 'remover', soCampos(antigo), null); mudou += 1;
  }
  return mudou;
}

async function gravarSalarios(analiseId, salarios) {
  await query(`DELETE FROM prev_salarios WHERE analise_id = $1 AND origem = 'cnis'`, [analiseId]);
  for (const s of salarios) {
    await query(`INSERT INTO prev_salarios (analise_id, competencia, valor_centavos, origem) VALUES ($1, $2, $3, 'cnis')
      ON CONFLICT (conta_id, analise_id, competencia) DO NOTHING`, [analiseId, `${s.competencia}-01`, s.valor_centavos]);
  }
}

async function completa(id) {
  const a = await linha(`${SELECAO} WHERE a.id = $1`, [id]);
  if (!a) falha(404, 'Análise não encontrada.');
  const sal = await linha('SELECT count(*)::int AS n, min(competencia) AS de, max(competencia) AS ate FROM prev_salarios WHERE analise_id = $1 AND considerar', [id]);
  return { analise: { ...apresentar(a), resultado: a.resultado }, periodos: (await lerPeriodos(id)).map(apresentarPeriodo),
    salarios: { quantidade: sal.n, de: sal.de ? dia(sal.de).slice(0, 7) : null, ate: sal.ate ? dia(sal.ate).slice(0, 7) : null } };
}

const erroDeCalculo = async (fn) => { try { return await fn(); } catch (e) { if (e instanceof ErroCalculo) falha(400, e.message); throw e; } };

export async function rotasPrevidenciario(req, caminho, corpo, u, params) {
  if (!caminho.startsWith('/api/previdenciario')) return null;
  exigirJuridico(u);
  const m = req.method;
  let r;

  if (caminho === '/api/previdenciario/catalogo' && m === 'GET') return [200, { categorias: CATEGORIAS, especiais: ESPECIAIS, origens: ORIGENS, deficiencias: DEFICIENCIAS }];

  if (caminho === '/api/previdenciario/analises' && m === 'GET') {
    const cliente = inteiro(params.get('cliente_id'), { campo: 'o cliente' });
    const lista = await linhas(`${SELECAO} WHERE ($1::int IS NULL OR a.cliente_id = $1) ORDER BY a.atualizado_em DESC LIMIT 300`, [cliente]);
    return [200, { analises: lista.map(apresentar) }];
  }

  if (caminho === '/api/previdenciario/analises' && m === 'POST') {
    const clienteId = inteiro(corpo.cliente_id, { campo: 'o cliente' });
    if (!clienteId) falha(400, 'Escolha o cliente da análise.');
    const cli = await linha('SELECT id, nome FROM clientes WHERE id = $1', [clienteId]);
    if (!cli) falha(404, 'Cliente não encontrado.');
    const processoId = inteiro(corpo.processo_id, { campo: 'o processo' });
    if (processoId && !(await linha('SELECT id FROM processos WHERE id = $1', [processoId]))) falha(404, 'Processo não encontrado.');
    const sexo = ['M', 'F'].includes(corpo.sexo) ? corpo.sexo : falha(400, 'Informe o sexo do segurado (as regras mudam para homem e mulher).');
    const nasc = dataDe(corpo.data_nascimento, 'a data de nascimento');
    const der = dataDe(corpo.der || new Date().toISOString().slice(0, 10), 'a data de referência');
    if (!(nasc < der)) falha(400, 'A data de referência precisa ser posterior ao nascimento.');
    const titulo = String(corpo.titulo || '').trim().slice(0, 160) || `Análise de ${cli.nome}`.slice(0, 160);
    const lido = corpo.cnis ? periodosDaLeitura(corpo.cnis) : null;
    const periodos = await erroDeCalculo(() => normalizarPeriodos(lido?.periodos || [], { data_nascimento: nasc }));
    const premissas = premissasDe(corpo.premissas, lido ? { cnis_alertas: lido.alertas, cnis_lido_em: new Date().toISOString() } : {});
    const id = await transacao(async () => {
      const a = await linha(`INSERT INTO prev_analises (cliente_id, processo_id, titulo, sexo, data_nascimento, der, premissas, criado_por)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`, [clienteId, processoId, titulo, sexo, nasc, der, JSON.stringify(premissas), u.id]);
      await gravarPeriodos(a.id, periodos, u);
      if (lido) await gravarSalarios(a.id, lido.salarios);
      await erroDeCalculo(() => recalcular(a.id));
      return a.id;
    });
    await registrarAuditoria({ usuario: u, acao: 'previdenciario.analise_criar', entidade: 'prev_analise', entidadeId: id, depois: { cliente_id: clienteId, periodos: periodos.length, do_cnis: !!lido }, req });
    return [201, await completa(id)];
  }

  if (!(r = caminho.match(/^\/api\/previdenciario\/analises\/(\d+)(?:\/(duplicar|periodos|cnis|conferir|historico))?$/))) return null;
  const id = Number(r[1]);
  const acao = r[2] || null;
  const a = await linha('SELECT * FROM prev_analises WHERE id = $1', [id]);
  if (!a) falha(404, 'Análise não encontrada.');

  if (!acao && m === 'GET') return [200, await completa(id)];

  if (!acao && m === 'PATCH') {
    const sexo = corpo.sexo === undefined ? a.sexo : ['M', 'F'].includes(corpo.sexo) ? corpo.sexo : falha(400, 'Sexo inválido.');
    const nasc = corpo.data_nascimento === undefined ? dia(a.data_nascimento) : dataDe(corpo.data_nascimento, 'a data de nascimento');
    const der = corpo.der === undefined ? dia(a.der) : dataDe(corpo.der, 'a data de referência');
    if (!(nasc < der)) falha(400, 'A data de referência precisa ser posterior ao nascimento.');
    const titulo = corpo.titulo === undefined ? a.titulo : String(corpo.titulo || '').trim().slice(0, 160) || falha(400, 'Dê um título à análise.');
    const premissas = premissasDe(corpo.premissas, a.premissas || {});
    const mudouCalculo = sexo !== a.sexo || nasc !== dia(a.data_nascimento) || der !== dia(a.der) || JSON.stringify(premissas) !== JSON.stringify(a.premissas || {});
    await transacao(async () => {
      await query(`UPDATE prev_analises SET titulo = $2, sexo = $3, data_nascimento = $4, der = $5, premissas = $6, atualizado_em = now(),
        estado = CASE WHEN $7 THEN 'a_conferir' ELSE estado END, conferido_por = CASE WHEN $7 THEN NULL ELSE conferido_por END, conferido_em = CASE WHEN $7 THEN NULL ELSE conferido_em END
        WHERE id = $1`, [id, titulo, sexo, nasc, der, JSON.stringify(premissas), mudouCalculo]);
      if (mudouCalculo) await erroDeCalculo(() => recalcular(id));
    });
    await registrarAuditoria({ usuario: u, acao: 'previdenciario.analise_alterar', entidade: 'prev_analise', entidadeId: id,
      antes: { titulo: a.titulo, sexo: a.sexo, data_nascimento: dia(a.data_nascimento), der: dia(a.der) }, depois: { titulo, sexo, data_nascimento: nasc, der }, req });
    return [200, await completa(id)];
  }

  if (!acao && m === 'DELETE') {
    exigirAdvogado(u);
    await query('DELETE FROM prev_analises WHERE id = $1', [id]);
    await registrarAuditoria({ usuario: u, acao: 'previdenciario.analise_apagar', entidade: 'prev_analise', entidadeId: id, antes: { titulo: a.titulo, cliente_id: a.cliente_id }, req });
    return [200, { ok: true }];
  }

  if (acao === 'duplicar' && m === 'POST') {
    const novoId = await transacao(async () => {
      const n = await linha(`INSERT INTO prev_analises (cliente_id, processo_id, origem_id, titulo, sexo, data_nascimento, der, premissas, criado_por)
        SELECT cliente_id, processo_id, id, left('Cópia de ' || titulo, 160), sexo, data_nascimento, der, premissas, $2 FROM prev_analises WHERE id = $1 RETURNING id`, [id, u.id]);
      await gravarPeriodos(n.id, (await lerPeriodos(id)).map((p) => ({ ...soCampos(p), id: null })), u);
      await query(`INSERT INTO prev_salarios (analise_id, competencia, valor_centavos, origem, considerar) SELECT $2, competencia, valor_centavos, origem, considerar FROM prev_salarios WHERE analise_id = $1`, [id, n.id]);
      await recalcular(n.id);
      return n.id;
    });
    await registrarAuditoria({ usuario: u, acao: 'previdenciario.analise_duplicar', entidade: 'prev_analise', entidadeId: novoId, depois: { origem_id: id }, req });
    return [201, await completa(novoId)];
  }

  if ((acao === 'periodos' && m === 'PUT') || (acao === 'cnis' && m === 'POST')) {
    const doCnis = acao === 'cnis';
    const lido = doCnis ? periodosDaLeitura(corpo.cnis) : null;
    const lista = await erroDeCalculo(() => normalizarPeriodos(doCnis ? lido.periodos : corpo.periodos, { data_nascimento: dia(a.data_nascimento) }));
    if (!doCnis && !Array.isArray(corpo.periodos)) falha(400, 'Envie a lista de períodos.');
    const mudou = await transacao(async () => {
      const n = await gravarPeriodos(id, lista, u, { soOrigem: doCnis ? 'cnis' : null });
      if (doCnis) {
        await gravarSalarios(id, lido.salarios);
        await query('UPDATE prev_analises SET premissas = premissas || $2::jsonb WHERE id = $1', [id, JSON.stringify({ cnis_alertas: lido.alertas, cnis_lido_em: new Date().toISOString() })]);
      }
      if (n || doCnis) await query(`UPDATE prev_analises SET estado = 'a_conferir', conferido_por = NULL, conferido_em = NULL WHERE id = $1`, [id]);
      await erroDeCalculo(() => recalcular(id));
      return n;
    });
    await registrarAuditoria({ usuario: u, acao: doCnis ? 'previdenciario.cnis_importar' : 'previdenciario.periodos_alterar', entidade: 'prev_analise', entidadeId: id, depois: { periodos: lista.length, alteracoes: mudou }, req });
    return [200, await completa(id)];
  }

  if (acao === 'conferir' && m === 'POST') {
    exigirAdvogado(u);
    const conferido = booleano(corpo.conferido, true);
    if (conferido && a.resultado?.contagem?.alertas?.some((x) => x.nivel === 'bloqueia')) falha(400, 'Há alerta que impede a conferência. Resolva antes de marcar como conferida.');
    await query(`UPDATE prev_analises SET estado = $2, conferido_por = $3, conferido_em = $4 WHERE id = $1`, [id, conferido ? 'conferido' : 'a_conferir', conferido ? u.id : null, conferido ? new Date().toISOString() : null]);
    await registrarAuditoria({ usuario: u, acao: conferido ? 'previdenciario.analise_conferir' : 'previdenciario.analise_reabrir', entidade: 'prev_analise', entidadeId: id, req });
    return [200, await completa(id)];
  }

  if (acao === 'historico' && m === 'GET') {
    const h = await linhas('SELECT id, periodo_id, acao, antes, depois, usuario_nome, criado_em FROM prev_periodos_historico WHERE analise_id = $1 ORDER BY id DESC LIMIT 300', [id]);
    return [200, { historico: h }];
  }
  return null;
}
