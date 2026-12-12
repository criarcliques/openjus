// OpenJus: Raio-X da carteira. Junta os processos cadastrados no escritório com os que aparecem nas publicações do DJEN
// das OABs escolhidas (a do advogado e as dos sócios), lê fase, matéria, réu e ritmo de novas ações, e mostra o score e
// o potencial de limite. É uma simulação sem compromisso: não há taxa, parcela nem aceite nesta etapa.
//
// Contra a consulta da carteira alheia, nesta versão: (1) uma OAB só fica ativa em um escritório; (2) cada escritório
// tem um teto de OABs, e a removida continua contando; (3) OAB de quem não é da equipe só o responsável acrescenta;
// (4) cada Raio-X fica numa trilha que não se apaga. A prova de titularidade (certificado + nome no DJEN) é a etapa 2.
import { comConta, foraDoContexto, linha, linhas, query } from './db.js';
import { falha, inteiro } from './http.js';
import { exigirAdvogado, ipDe } from './auth.js';
import { consultarComunicacoes, normalizarComunicacao, ErroDjen } from './djen.js';
import { emSegundoPlano } from './intimacoes.js';
import { avaliarPendentes } from './credito-judicial.js';
import { hoje } from './datas.js';
import { lerValoresDoTexto, medirExito, resultadoDe } from './raiox-leitura.js';
import { lerPdfEmWorker, ErroLeitura } from './pdf-worker.js';
import { lerNumeroCnj } from './cnj.js';
import { CFG, ORDEM_FASES, PREMISSAS, lerFase, lerMateria, lerReu, pontuarCarteira } from './raiox-motor.js';

export const MAX_OABS = Number(process.env.RAIOX_MAX_OABS) || 5;
const MESES_VARREDURA = 12;
// RAIOX_VARREDURA=0: não dispara a varredura sozinho (testes e instalação sem saída para a internet)
const disparar = (contaId, oabId) => (process.env.RAIOX_VARREDURA === '0' ? false : emSegundoPlano(`raiox:${contaId}:${oabId}`, () => varrerOab(contaId, oabId)));
const UFS = new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const dia = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

function lerOab(corpo) {
  const bruto = String(corpo.oab || '').toUpperCase();
  const numero = String(corpo.numero ?? bruto).replace(/\D/g, '').replace(/^0+/, '');
  const uf = String(corpo.uf || bruto.replace(/[^A-Z]/g, '')).toUpperCase();
  if (!numero || numero.length > 7 || !UFS.has(uf)) falha(400, 'Informe a OAB como número e seccional (ex.: 123456/SP).');
  return { numero, uf };
}

// ---------- varredura do DJEN de uma OAB ----------
/** O que as publicações de um processo dizem sobre a fase. Pura: usada nos testes. */
export function sinaisDe(com) {
  const t = semAcento(`${com.nome_classe} ${com.tipo_documento} ${String(com.texto || '').slice(0, 6000)}`);
  return {
    sentenca: /sentenca/.test(semAcento(com.tipo_documento)) || /julgo (procedente|parcialmente procedente)/.test(t),
    cumprimento: /cumprimento de sentenca|cumprimento provisorio|fase de execucao|intime-se o executado|art\. ?523|penhora|sisbajud|alvara de levantamento/.test(t),
    recurso: /acordao|apelac|agravo|contrarrazoes|recurso (inominado|ordinario|especial|extraordinario)/.test(t),
    requisitorio: /(expedi|expeca)[^.]{0,80}(precatorio|requisicao de pequeno valor|\brpv\b|requisitorio)/.test(t) && !/carta precatoria/.test(t),
    suspenso: /sobrest|suspens[ao] do processo|tema repetitivo/.test(t),
  };
}

export async function varrerOab(contaId, oabId, { fetchFn, agora = new Date() } = {}) {
  const o = await comConta(contaId, () => linha(`UPDATE raiox_oabs SET situacao = 'varrendo', progresso = 0, erro = NULL WHERE id = $1 AND removida_em IS NULL RETURNING *`, [oabId]));
  if (!o) return { ok: false };
  const fim = hoje(agora);
  const porProcesso = new Map();
  const nomes = new Map();
  try {
    // um mês por vez, do mais recente para trás: a tela já mostra o avanço
    for (let m = 0; m < o.meses; m += 1) {
      const ate = dia(fim, -30 * m);
      const de = dia(fim, -30 * (m + 1) + 1);
      const r = await consultarComunicacoes({ numeroOab: o.numero, ufOab: o.uf, inicio: de, fim: ate }, { fetchFn });
      for (const bruto of r.itens || []) {
        const c = bruto.numero_limpo ? bruto : normalizarComunicacao(bruto);
        if (!c.numero_limpo || c.numero_limpo.length !== 20 || c.cancelada) continue;
        const a = porProcesso.get(c.numero_limpo) || { numero_limpo: c.numero_limpo, numero_cnj: c.numero_cnj, tribunal: c.sigla_tribunal, classe: c.nome_classe, orgao: c.nome_orgao,
          primeira: c.data_disponibilizacao, ultima: c.data_disponibilizacao, n: 0, distribuido: null, sinais: {}, partes: [], resultado: null, resultado_em: null };
        a.n += 1;
        if (c.data_disponibilizacao && (!a.primeira || c.data_disponibilizacao < a.primeira)) a.primeira = c.data_disponibilizacao;
        if (c.data_disponibilizacao && (!a.ultima || c.data_disponibilizacao > a.ultima)) { a.ultima = c.data_disponibilizacao; a.classe = c.nome_classe || a.classe; a.orgao = c.nome_orgao || a.orgao; }
        if (/distribui/.test(semAcento(c.tipo_comunicacao)) && c.data_disponibilizacao) a.distribuido = c.data_disponibilizacao;
        const res = resultadoDe(c);
        if (res && c.data_disponibilizacao && (!a.resultado_em || c.data_disponibilizacao >= a.resultado_em)) { a.resultado = res; a.resultado_em = c.data_disponibilizacao; }
        const s = sinaisDe(c);
        for (const k of Object.keys(s)) if (s[k]) a.sinais[k] = true;
        if (!a.partes.length && c.destinatarios?.length) a.partes = c.destinatarios.slice(0, 12);
        porProcesso.set(c.numero_limpo, a);
        for (const ad of c.advogados || []) {
          if (String(ad.numero_oab || '').replace(/\D/g, '').replace(/^0+/, '') === o.numero && String(ad.uf_oab || '').toUpperCase() === o.uf && ad.nome) nomes.set(ad.nome, (nomes.get(ad.nome) || 0) + 1);
        }
      }
      await comConta(contaId, () => query('UPDATE raiox_oabs SET progresso = $2 WHERE id = $1', [o.id, Math.round(((m + 1) / o.meses) * 95)]));
    }
  } catch (e) {
    const msg = e instanceof ErroDjen ? e.message : 'Não foi possível consultar o DJEN agora.';
    if (!(e instanceof ErroDjen)) console.error('Raio-X, varredura:', e.message);
    await comConta(contaId, () => query(`UPDATE raiox_oabs SET situacao = 'erro', erro = $2 WHERE id = $1`, [o.id, msg]));
    return { ok: false, erro: msg };
  }
  const titular = [...nomes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  await comConta(contaId, async () => {
    await query('DELETE FROM raiox_processos WHERE oab_id = $1', [o.id]);
    const lista = [...porProcesso.values()];
    for (let i = 0; i < lista.length; i += 200) {
      await query(`INSERT INTO raiox_processos (oab_id, numero_limpo, numero_cnj, tribunal, classe, orgao, primeira_pub, ultima_pub, publicacoes, distribuido_em, sinais, partes, resultado, resultado_em)
        SELECT $1, x.numero_limpo, x.numero_cnj, x.tribunal, x.classe, x.orgao, x.primeira::date, x.ultima::date, x.n, x.distribuido::date, x.sinais, x.partes, x.resultado, x.resultado_em::date
        FROM jsonb_to_recordset($2::jsonb) AS x(numero_limpo text, numero_cnj text, tribunal text, classe text, orgao text, primeira text, ultima text, n int, distribuido text, sinais jsonb, partes jsonb, resultado text, resultado_em text)
        ON CONFLICT (conta_id, oab_id, numero_limpo) DO NOTHING`, [o.id, JSON.stringify(lista.slice(i, i + 200))]);
    }
    await query(`UPDATE raiox_oabs SET situacao = 'pronta', progresso = 100, varrida_em = now(), titular_nome = COALESCE($2, titular_nome) WHERE id = $1`, [o.id, titular]);
  });
  return { ok: true, processos: porProcesso.size, titular };
}

// ---------- montagem da carteira ----------
const polosPassivos = (partes) => (partes || []).filter((p) => /^p/i.test(String(p.polo || '')));
function reuDe(partes, nomesClientes = []) {
  const meus = new Set(nomesClientes.map(semAcento));
  const passivos = polosPassivos(partes).filter((p) => !meus.has(semAcento(p.nome)));
  const r = passivos[0] || null;
  return { reu: lerReu(r?.nome), reu_nome: r?.nome ? String(r.nome).slice(0, 120) : null };
}

export async function montarCarteira(oabIds, { agora = new Date() } = {}) {
  await avaliarPendentes({ limite: 500 }).catch(() => {});
  const dia180 = dia(hoje(agora), -180);
  // 1. processos cadastrados no escritório
  const cad = await linhas(`SELECT p.id, p.numero_limpo, p.numero_cnj, p.tribunal, p.classe, p.assuntos, p.orgao_julgador, p.grau, p.valor_causa, p.data_ajuizamento,
      p.requisitorio, p.fase_execucao,
      (SELECT max(m.data_hora) FROM movimentacoes m WHERE m.processo_id = p.id) AS ultima_mov,
      (SELECT min(m.data_hora) FROM movimentacoes m WHERE m.processo_id = p.id) AS primeira_mov,
      EXISTS (SELECT 1 FROM movimentacoes m WHERE m.processo_id = p.id AND m.nome ~* 'sobrest|suspens') AS suspenso,
      (SELECT pc.polo FROM processo_clientes pc WHERE pc.processo_id = p.id ORDER BY pc.cliente_id LIMIT 1) AS polo,
      (SELECT jsonb_agg(c.nome) FROM processo_clientes pc JOIN clientes c ON c.id = pc.cliente_id WHERE pc.processo_id = p.id) AS clientes,
      (SELECT jsonb_agg(jsonb_build_object('nome', pp.nome, 'polo', pp.polo)) FROM processo_partes pp WHERE pp.processo_id = p.id) AS partes,
      (SELECT jsonb_build_object('pct', h.percentual_exito, 'valor', h.valor_total_centavos, 'modalidade', h.modalidade) FROM honorarios h
        WHERE h.processo_id = p.id AND h.situacao = 'aberto' ORDER BY (h.modalidade = 'exito') DESC, h.id DESC LIMIT 1) AS contrato
    FROM processos p WHERE p.arquivado_em IS NULL LIMIT 5000`);
  // 2. processos vistos no DJEN das OABs escolhidas
  const vistos = oabIds.length ? await linhas(`SELECT rp.*, o.numero AS oab_numero, o.uf AS oab_uf FROM raiox_processos rp JOIN raiox_oabs o ON o.id = rp.oab_id
    WHERE rp.oab_id = ANY($1) AND o.removida_em IS NULL ORDER BY rp.ultima_pub DESC NULLS LAST LIMIT 20000`, [oabIds]) : [];
  // valores que o advogado confirmou (documento enviado ou digitado)
  const valores = new Map((await linhas('SELECT * FROM raiox_valores')).map((v) => [v.numero_limpo, v]));
  const doc = (numero) => { const v = valores.get(numero); return v ? { condenacao: Number(v.condenacao_centavos || 0) / 100, causa: Number(v.valor_causa_centavos || 0) / 100, sucumbencia_pct: v.sucumbencia_pct ? Number(v.sucumbencia_pct) : 0, fonte: v.fonte } : null; };
  // sentenças já guardadas em Intimações (processos cadastrados): entram na medida do êxito
  const sentencas = await linhas(`SELECT DISTINCT ON (i.numero_limpo) i.numero_limpo, i.tipo_documento, i.texto, i.data_disponibilizacao FROM intimacoes i
    WHERE i.tipo_documento ILIKE 'senten%' AND NOT i.cancelada AND i.data_disponibilizacao > now() - interval '36 months' ORDER BY i.numero_limpo, i.data_disponibilizacao DESC LIMIT 5000`);
  const resultadoCad = new Map(sentencas.map((s) => [s.numero_limpo, resultadoDe(s)]).filter(([, r]) => r));
  const porNumero = new Map();
  for (const v of vistos) {
    const a = porNumero.get(v.numero_limpo);
    if (!a) porNumero.set(v.numero_limpo, { ...v, oabs: [`${v.oab_numero}/${v.oab_uf}`] });
    else { a.oabs.push(`${v.oab_numero}/${v.oab_uf}`); a.sinais = { ...v.sinais, ...a.sinais }; if (!a.resultado && v.resultado) { a.resultado = v.resultado; a.resultado_em = v.resultado_em; } }
  }
  const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
  const processos = [];
  const datas = [];
  for (const p of cad) {
    const dj = porNumero.get(p.numero_limpo);
    porNumero.delete(p.numero_limpo);
    const partes = p.partes?.length ? p.partes : dj?.partes || [];
    const sinais = { ...(dj?.sinais || {}), requisitorio: !!p.requisitorio || !!dj?.sinais?.requisitorio, cumprimento: !!p.fase_execucao || !!dj?.sinais?.cumprimento };
    const ult = [iso(p.ultima_mov), iso(dj?.ultima_pub)].filter(Boolean).sort().pop() || null;
    const c = p.contrato;
    processos.push({
      numero_cnj: p.numero_cnj, processo_id: p.id, origem: 'cadastrado', oabs: dj?.oabs || [], tribunal: p.tribunal, classe: p.classe || dj?.classe || null,
      materia: lerMateria({ classe: p.classe || dj?.classe, assuntos: p.assuntos, tribunal: p.tribunal, orgao: p.orgao_julgador, partes }),
      fase: lerFase({ classe: p.classe || dj?.classe, grau: p.grau, sinais }), ...reuDe(partes, p.clientes || []),
      cliente: p.clientes?.[0] || null, polo: p.polo === 'passivo' ? 'passivo' : 'ativo', valor_causa: doc(p.numero_limpo)?.causa || Number(p.valor_causa) || 0,
      condenacao: doc(p.numero_limpo)?.condenacao || 0, sucumbencia_pct: doc(p.numero_limpo)?.sucumbencia_pct || 0, valor_documento: !!doc(p.numero_limpo), numero_limpo: p.numero_limpo,
      resultado: resultadoCad.get(p.numero_limpo) || dj?.resultado || null,
      percentual_contrato: c?.modalidade === 'exito' && Number(c.pct) > 0 ? Number(c.pct) : null,
      honorario_fixo_centavos: c && c.modalidade !== 'exito' ? Number(c.valor) || 0 : 0,
      parado: !!ult && ult < dia180, suspenso: !!p.suspenso || !!sinais.suspenso, ultima: ult,
    });
    datas.push(iso(p.data_ajuizamento) || iso(dj?.distribuido_em) || iso(p.primeira_mov));
  }
  for (const v of porNumero.values()) {
    const ano = Number(String(v.numero_limpo).slice(9, 13));
    const primeira = iso(v.primeira_pub);
    processos.push({
      numero_cnj: v.numero_cnj || v.numero_limpo, processo_id: null, origem: 'djen', oabs: v.oabs, tribunal: v.tribunal, classe: v.classe,
      materia: lerMateria({ classe: v.classe, tribunal: v.tribunal, orgao: v.orgao, partes: v.partes }), fase: lerFase({ classe: v.classe, sinais: v.sinais || {} }),
      ...reuDe(v.partes), cliente: null, polo: 'ativo', valor_causa: doc(v.numero_limpo)?.causa || 0, percentual_contrato: null, honorario_fixo_centavos: 0,
      condenacao: doc(v.numero_limpo)?.condenacao || 0, sucumbencia_pct: doc(v.numero_limpo)?.sucumbencia_pct || 0, valor_documento: !!doc(v.numero_limpo), numero_limpo: v.numero_limpo, resultado: v.resultado || null,
      parado: !!iso(v.ultima_pub) && iso(v.ultima_pub) < dia180, suspenso: !!v.sinais?.suspenso, ultima: iso(v.ultima_pub),
    });
    // data de ajuizamento: a lista de distribuição do DJEN; sem ela, a 1ª publicação só vale se for do ano do número
    datas.push(iso(v.distribuido_em) || (primeira && Number(primeira.slice(0, 4)) === ano ? primeira : null));
  }
  return { processos, datas, cadastrados: cad.length, so_djen: porNumero.size, exito: medirExito(processos, { neutro: CFG.exitoNeutro }) };
}

function apresentar(res, extra) {
  const brl = (v) => Math.round(v * 100);
  const por = (chave, nomes) => Object.entries(res.processos.reduce((a, p) => {
    const k = p[chave] || 'nd'; (a[k] = a[k] || { n: 0, lastro: 0, honorarios: 0 }).n += 1; a[k].lastro += p.lastro; a[k].honorarios += p.hNom; return a;
  }, {})).map(([k, v]) => ({ id: k, nome: nomes?.[k]?.nome || k, n: v.n, lastro_centavos: brl(v.lastro), honorarios_centavos: brl(v.honorarios) }));
  const reus = Object.entries(res.processos.reduce((a, p) => { const k = p.reu_nome || 'Não identificado'; (a[k] = a[k] || { lastro: 0, n: 0, tipo: p.reu }).lastro += p.lastro; a[k].n += 1; return a; }, {}))
    .map(([nome, v]) => ({ nome, tipo: PREMISSAS.reu[v.tipo]?.nome || '', n: v.n, lastro_centavos: brl(v.lastro) })).sort((a, b) => b.lastro_centavos - a.lastro_centavos).slice(0, 6);
  const fases = por('fase', PREMISSAS.fase).sort((a, b) => ORDEM_FASES.indexOf(a.id) - ORDEM_FASES.indexOf(b.id)).map((f) => ({ ...f, conv: PREMISSAS.fase[f.id]?.conv ?? null }));
  return {
    ...extra,
    score: res.score, faixa: res.faixa, potencial_centavos: brl(res.potencial), define: res.define, teto_centavos: brl(CFG.teto),
    lastro_bruto_centavos: brl(res.lastro_bruto), lastro_centavos: brl(res.lastro), honorarios_centavos: brl(res.honorarios),
    fatores: res.fatores, ritmo: res.ritmo, exito_premissa: res.exito, sem_valor: res.sem_valor, lastro_estimado_centavos: brl(res.lastro_estimado),
    fases, materias: por('materia', PREMISSAS.materia).sort((a, b) => b.n - a.n), reus,
    processos: res.processos.sort((a, b) => b.lastro - a.lastro).slice(0, 1500).map((p) => ({
      numero_cnj: p.numero_cnj, processo_id: p.processo_id, origem: p.origem, resultado: p.resultado || null, condenacao_centavos: brl(p.condenacao || 0), sucumbencia_pct: p.sucumbencia_pct || null, oabs: p.oabs, tribunal: p.tribunal, classe: p.classe, cliente: p.cliente,
      materia: p.materia, materia_nome: PREMISSAS.materia[p.materia]?.nome, fase: p.fase, fase_nome: PREMISSAS.fase[p.fase]?.nome, reu: p.reu, reu_tipo: PREMISSAS.reu[p.reu]?.nome, reu_nome: p.reu_nome,
      polo: p.polo, valor_causa_centavos: brl(p.valor_causa), origem_valor: p.origem_valor, honorarios_centavos: brl(p.hNom), conv: p.conv, score: p.score, faixa: p.faixa,
      lastro_centavos: brl(p.lastro), meses: Math.round(p.t), p_exito: p.pExito, p_receb: p.pReceb, liquidez: p.liq, parado: p.parado, suspenso: p.suspenso, ultima: p.ultima,
    })),
    avisos: [
      'Simulação sem compromisso. Não é oferta nem aprovação de crédito.',
      extra.exito.decididas ? `Taxa de êxito medida em ${extra.exito.decididas} ${extra.exito.decididas === 1 ? 'sentença' : 'sentenças'} do DJEN (${Math.round(extra.exito.taxa_medida * 100)}% favoráveis). Com poucas sentenças, o cálculo puxa a taxa para 60%: está usando ${Math.round(extra.exito.taxa_usada * 100)}%.`
        : 'Nenhuma sentença com resultado legível nas publicações lidas: a taxa de êxito usa a premissa de 60%.',
      'O resultado da sentença é lido por regra, só em 1º grau, e supõe o escritório no polo ativo quando o processo não está cadastrado.',
      ...(res.sem_valor ? [`${res.sem_valor} ${res.sem_valor === 1 ? 'processo está' : 'processos estão'} sem valor: entram pela mediana da matéria, com desconto de 50%. Abra o processo na lista e envie a sentença ou o cumprimento de sentença para trocar a estimativa pelo valor real.`] : []),
      'A busca por OAB enxerga os processos com publicação no DJEN nos últimos 12 meses. Processo sem publicação no período só entra se estiver cadastrado.',
    ],
  };
}

// ---------- rotas ----------
export async function rotasRaioX(req, caminho, corpo, u, params) {
  if (!caminho.startsWith('/api/raio-x')) return null;
  exigirAdvogado(u);
  const m = req.method;
  let r;
  const listar = () => linhas(`SELECT o.id, o.numero, o.uf, o.usuario_id, us.nome AS usuario_nome, o.titular_nome, o.situacao, o.progresso, o.erro, o.varrida_em,
      (SELECT count(*)::int FROM raiox_processos rp WHERE rp.oab_id = o.id) AS processos
    FROM raiox_oabs o LEFT JOIN usuarios us ON us.id = o.usuario_id WHERE o.removida_em IS NULL ORDER BY o.id`);

  if (caminho === '/api/raio-x' && m === 'GET') {
    const oabs = await listar();
    const usadas = (await linha('SELECT count(*)::int AS n FROM raiox_oabs')).n;
    // OABs da equipe que ainda não estão no Raio-X (cadastro de cada pessoa e OABs monitoradas)
    const equipe = await linhas(`SELECT DISTINCT x.numero, x.uf, x.usuario_id, us.nome FROM (
        SELECT om.numero, om.uf, om.usuario_id FROM oabs_monitoradas om WHERE om.ativo AND om.usuario_id IS NOT NULL
        UNION
        SELECT ltrim(regexp_replace(split_part(us2.oab, '/', 1), '\\D', '', 'g'), '0'), upper(regexp_replace(split_part(us2.oab, '/', 2), '[^A-Za-z]', '', 'g')), us2.id
          FROM usuarios us2 WHERE us2.conta_id = conta_atual() AND us2.ativo AND us2.oab ~ '^[0-9. ]+/[A-Za-z]{2}$'
      ) x JOIN usuarios us ON us.id = x.usuario_id AND us.conta_id = conta_atual()
      WHERE x.numero <> '' AND NOT EXISTS (SELECT 1 FROM raiox_oabs o WHERE o.numero = x.numero AND o.uf = x.uf AND o.removida_em IS NULL)`);
    return [200, { oabs, sugestoes: equipe, limite_oabs: MAX_OABS, usadas, pode_incluir_socio: u.papel === 'dono', meses: MESES_VARREDURA }];
  }

  if (caminho === '/api/raio-x/oabs' && m === 'POST') {
    const { numero, uf } = lerOab(corpo);
    // de quem é: alguém da equipe com esta OAB no cadastro, ou um sócio informado à mão (só o responsável inclui)
    const dono = await linha(`SELECT us.id FROM usuarios us WHERE us.conta_id = conta_atual() AND us.ativo AND (
        EXISTS (SELECT 1 FROM oabs_monitoradas om WHERE om.usuario_id = us.id AND om.numero = $1 AND om.uf = $2 AND om.ativo)
        OR (ltrim(regexp_replace(split_part(us.oab, '/', 1), '\\D', '', 'g'), '0') = $1 AND upper(regexp_replace(split_part(us.oab, '/', 2), '[^A-Za-z]', '', 'g')) = $2)
      ) ORDER BY (us.id = $3) DESC LIMIT 1`, [numero, uf, u.id]);
    if (!dono && u.papel !== 'dono') falha(403, 'Só o responsável pelo escritório inclui a OAB de um sócio. A sua OAB precisa estar no seu cadastro.');
    if (dono && dono.id !== u.id && u.papel !== 'dono') falha(403, 'Você só pode incluir a sua própria OAB.');
    const ja = await linha('SELECT id FROM raiox_oabs WHERE numero = $1 AND uf = $2 AND removida_em IS NULL', [numero, uf]);
    if (ja) falha(409, 'Esta OAB já está no Raio-X do escritório.', { id: ja.id });
    const usadas = (await linha('SELECT count(*)::int AS n FROM raiox_oabs')).n;
    if (usadas >= MAX_OABS) falha(409, `O escritório já usou as ${MAX_OABS} OABs do Raio-X. OAB removida continua contando.`);
    let o;
    try {
      o = await linha('INSERT INTO raiox_oabs (numero, uf, usuario_id, meses, criado_por) VALUES ($1, $2, $3, $4, $5) RETURNING *', [numero, uf, dono?.id ?? null, MESES_VARREDURA, u.id]);
    } catch (e) {
      // índice único entre escritórios: a OAB já está ativa em outra conta
      if (e.code === '23505') falha(409, 'Esta OAB já está vinculada ao Raio-X de outro escritório. Se ela é sua, fale com o suporte.');
      throw e;
    }
    const varrendo = disparar(u.conta_id, o.id);
    return [201, { oab: o, varrendo }];
  }

  if ((r = caminho.match(/^\/api\/raio-x\/oabs\/(\d+)\/varrer$/)) && m === 'POST') {
    const o = await linha('SELECT id, varrida_em FROM raiox_oabs WHERE id = $1 AND removida_em IS NULL', [Number(r[1])]);
    if (!o) falha(404, 'OAB não encontrada.');
    if (o.varrida_em && Date.now() - new Date(o.varrida_em).getTime() < 6 * 3600000) falha(429, 'Esta OAB foi varrida há menos de 6 horas.');
    return [200, { varrendo: disparar(u.conta_id, o.id) }];
  }

  if ((r = caminho.match(/^\/api\/raio-x\/oabs\/(\d+)$/)) && m === 'DELETE') {
    if (u.papel !== 'dono') falha(403, 'Só o responsável pelo escritório remove uma OAB do Raio-X.');
    const o = await linha('UPDATE raiox_oabs SET removida_em = now() WHERE id = $1 AND removida_em IS NULL RETURNING id', [Number(r[1])]);
    if (!o) falha(404, 'OAB não encontrada.');
    await query('DELETE FROM raiox_processos WHERE oab_id = $1', [o.id]);
    return [200, { ok: true }];
  }

  // documento do processo (sentença, cumprimento, autos): lê os valores e devolve para o advogado conferir. Não grava.
  if (caminho === '/api/raio-x/documentos/analisar' && m === 'POST') {
    const cnj = lerNumeroCnj(corpo.numero_cnj);
    if (cnj.erro) falha(400, cnj.erro);
    const b64 = String(corpo.arquivo?.base64 || '').replace(/^data:[^;]*;base64,/, '');
    if (!b64) falha(400, 'Envie o PDF da sentença, do cumprimento de sentença ou dos autos.');
    const buf = Buffer.from(b64, 'base64');
    if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') falha(400, 'O arquivo precisa ser um PDF.');
    let paginas;
    try { paginas = await lerPdfEmWorker(buf, { maxPaginas: 400 }); }
    catch (e) { if (e instanceof ErroLeitura) falha(422, e.message); throw e; }
    const texto = (paginas || []).map((p) => (typeof p === 'string' ? p : p?.texto || '')).join('\n');
    if (texto.replace(/\s/g, '').length < 200) falha(422, 'Este PDF é uma imagem escaneada, sem texto para ler. Envie o PDF baixado do sistema do tribunal ou digite os valores.');
    const lido = lerValoresDoTexto(texto);
    const citado = texto.replace(/\D/g, '').includes(cnj.limpo);
    return [200, { numero_cnj: cnj.formatado, paginas: paginas.length, ...lido, cita_o_processo: citado,
      aviso: citado ? null : 'O número deste processo não aparece no documento. Confira se é o arquivo certo.' }];
  }
  // confirma os valores de um processo (vindos do documento ou digitados)
  if (caminho === '/api/raio-x/valores' && m === 'PUT') {
    const cnj = lerNumeroCnj(corpo.numero_cnj);
    if (cnj.erro) falha(400, cnj.erro);
    const num = (v, campo, max) => (v === null || v === undefined || v === '' ? null : inteiro(v, { campo, min: 0, max }));
    const causa = num(corpo.valor_causa_centavos, 'o valor da causa', 100000000000);
    const cond = num(corpo.condenacao_centavos, 'o valor da condenação', 100000000000);
    const suc = corpo.sucumbencia_pct === null || corpo.sucumbencia_pct === undefined || corpo.sucumbencia_pct === '' ? null : Number(corpo.sucumbencia_pct);
    if (suc !== null && !(suc >= 0 && suc <= 30)) falha(400, 'A sucumbência fica entre 0 e 30%.');
    if (!causa && !cond) falha(400, 'Informe o valor da causa ou o valor da condenação.');
    const trechos = Array.isArray(corpo.trechos) ? corpo.trechos.slice(0, 4).map((t) => String(t).slice(0, 400)) : [];
    const v = await linha(`INSERT INTO raiox_valores (numero_limpo, valor_causa_centavos, condenacao_centavos, sucumbencia_pct, fonte, arquivo_nome, trechos, confirmado_por)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (conta_id, numero_limpo) DO UPDATE SET valor_causa_centavos = EXCLUDED.valor_causa_centavos, condenacao_centavos = EXCLUDED.condenacao_centavos,
        sucumbencia_pct = EXCLUDED.sucumbencia_pct, fonte = EXCLUDED.fonte, arquivo_nome = EXCLUDED.arquivo_nome, trechos = EXCLUDED.trechos, confirmado_por = EXCLUDED.confirmado_por, atualizado_em = now()
      RETURNING *`, [cnj.limpo, causa, cond, suc, corpo.arquivo_nome ? 'documento' : 'manual', corpo.arquivo_nome ? String(corpo.arquivo_nome).slice(0, 200) : null, JSON.stringify(trechos), u.id]);
    return [200, { valores: v }];
  }
  if ((r = caminho.match(/^\/api\/raio-x\/valores\/(\d{20})$/)) && m === 'DELETE') {
    await query('DELETE FROM raiox_valores WHERE numero_limpo = $1', [r[1]]);
    return [200, { ok: true }];
  }

  if (caminho === '/api/raio-x/resultado' && m === 'GET') {
    const pedidas = String(params.get('oabs') || '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
    const oabs = (await listar()).filter((o) => (pedidas.length ? pedidas.includes(o.id) : true));
    const prontas = oabs.filter((o) => o.situacao === 'pronta');
    const cart = await montarCarteira(prontas.map((o) => o.id));
    const res = pontuarCarteira(cart.processos, cart.datas, { exito: cart.exito.taxa_usada });
    await query('INSERT INTO raiox_consultas (usuario_id, oabs, processos, score, potencial_centavos, ip) VALUES ($1, $2, $3, $4, $5, $6)',
      [u.id, JSON.stringify(prontas.map((o) => `${o.numero}/${o.uf}`)), res.n, res.score, Math.round(res.potencial * 100), ipDe(req)]);
    return [200, apresentar(res, { oabs: prontas.map((o) => ({ id: o.id, numero: o.numero, uf: o.uf, titular: o.titular_nome || o.usuario_nome })),
      aguardando: oabs.filter((o) => o.situacao !== 'pronta').length, n: res.n, cadastrados: cart.cadastrados, so_djen: cart.so_djen, exito: cart.exito })];
  }
  return null;
}

// varredura que ficou no meio (servidor reiniciou): recomeça ao subir
export async function retomarVarreduras() {
  await foraDoContexto(async () => {
    const { banco } = await import('./db.js');
    const contas = (await banco().query('SELECT id FROM contas WHERE ativo')).rows;
    for (const { id } of contas) {
      const pend = await comConta(id, () => linhas(`SELECT id FROM raiox_oabs WHERE situacao IN ('pendente', 'varrendo') AND removida_em IS NULL`)).catch(() => []);
      for (const o of pend) disparar(id, o.id);
    }
  });
}
