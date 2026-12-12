// OpenJus: índices oficiais para os cálculos (Selic, IPCA, INPC, IPCA-E, IPCA-15, IGP-M, TR, taxa legal e juros da
// poupança). A fonte é a API pública do Sistema Gerenciador de Séries Temporais (SGS) do Banco Central, sem chave:
//   GET https://api.bcb.gov.br/dados/serie/bcdata.sgs.<código>/dados?formato=json&dataInicial=dd/mm/aaaa&dataFinal=dd/mm/aaaa
//   → [{ "data": "01/01/2024", "valor": "0.97" }, ...]     (conferido em 12/12/2026)
// Séries mensais vêm inteiras num pedido só; séries diárias (a meta da Selic) aceitam no máximo 10 anos por pedido.
//
// Os valores são guardados em texto, como a fonte publica: o motor (src/calculo) lê sem ponto flutuante.
// A tabela é global (todos os escritórios leem a mesma) e só esta rotina escreve nela.
import { banco, foraDoContexto, query } from './db.js';
import { SERIES as SERIES_INDICES } from './calculo/regimes.js';
import { SERIES_TAXAS } from './calculo/bancario.js';

// índices de atualização e taxas médias de mercado (estas, para a revisional bancária)
const SERIES = { ...SERIES_INDICES, ...SERIES_TAXAS };

const cfg = () => ({
  base: (process.env.BCB_URL || 'https://api.bcb.gov.br').replace(/\/+$/, ''),
  tempoMs: Number(process.env.BCB_TEMPO_MS) || 30000,
});
const INICIO = '1994-07'; // Plano Real: antes disso o motor não calcula
const SGS_SELIC_META = 432; // meta da Selic (% a.a.), diária: base dos juros da poupança
const POUPANCA_FIXA_DE = '2009-07'; // Lei 11.960/2009
const POUPANCA_NOVA_DE = '2012-05'; // MP 567/2012 (Lei 12.703/2012): rendimento passa a depender da meta da Selic

const pad = (n) => String(n).padStart(2, '0');
const brDe = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const proximo = (mes) => { const a = Number(mes.slice(0, 4)); const m = Number(mes.slice(5, 7)); return m === 12 ? `${a + 1}-01` : `${a}-${pad(m + 1)}`; };
const voltar = (mes, n) => { let a = Number(mes.slice(0, 4)); let m = Number(mes.slice(5, 7)) - n; while (m < 1) { m += 12; a -= 1; } return `${a}-${pad(m)}`; };
// "hoje" no fuso de Brasília, que é o do Banco Central
const hojeBr = (agora = new Date()) => new Date(agora.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);

/**
 * Juros da poupança de um mês (percentual, texto com 4 casas), pela meta da Selic em vigor no dia 1º:
 * meta acima de 8,5% a.a. → 0,5% a.m.; senão, 70% da meta, mensalizada (Lei 8.177/1991, art. 12, II).
 * Antes de 05/2012 a poupança rendia 0,5% a.m. fixos.
 */
export function jurosPoupancaDoMes(mes, metaAoAno) {
  if (mes < POUPANCA_NOVA_DE) return '0.5';
  const meta = Number(metaAoAno);
  if (!Number.isFinite(meta) || meta <= 0) return null;
  if (meta > 8.5) return '0.5';
  return ((Math.pow(1 + (0.7 * meta) / 100, 1 / 12) - 1) * 100).toFixed(4);
}

async function baixarSerie(sgs, deIso, ateIso) {
  const { base, tempoMs } = cfg();
  const url = `${base}/dados/serie/bcdata.sgs.${sgs}/dados?formato=json&dataInicial=${encodeURIComponent(brDe(deIso))}&dataFinal=${encodeURIComponent(brDe(ateIso))}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(tempoMs) });
  if (res.status === 404) return []; // o SGS responde 404 quando não há valor no período
  if (!res.ok) throw new Error(`Banco Central respondeu ${res.status} para a série ${sgs}.`);
  const dados = await res.json().catch(() => null);
  if (!Array.isArray(dados)) throw new Error(`Resposta inesperada do Banco Central para a série ${sgs}.`);
  const out = [];
  for (const d of dados) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(d?.data || ''));
    const v = String(d?.valor ?? '').trim();
    if (!m || !/^-?\d{1,6}(\.\d{1,12})?$/.test(v)) continue; // linha fora do formato não entra
    out.push({ dia: `${m[3]}-${m[2]}-${m[1]}`, valor: v });
  }
  return out;
}

async function gravar(serie, linhas, fonte) {
  // um mês por linha (se a fonte repetir, vale a última): o ON CONFLICT não aceita a mesma chave duas vezes no lote
  linhas = [...new Map(linhas.map((l) => [l.mes, l])).values()];
  if (!linhas.length) return 0;
  const r = await banco().query(`INSERT INTO indices_mensais (serie, competencia, valor, fonte)
    SELECT $1, c::date, v, $4 FROM unnest($2::text[], $3::text[]) AS t(c, v)
    ON CONFLICT (serie, competencia) DO UPDATE SET valor = EXCLUDED.valor, fonte = EXCLUDED.fonte, atualizado_em = now()
    WHERE indices_mensais.valor IS DISTINCT FROM EXCLUDED.valor`,
  [serie, linhas.map((l) => `${l.mes}-01`), linhas.map((l) => l.valor), fonte]);
  return r.rowCount || 0;
}
async function marcar(serie, erro) {
  await banco().query(`INSERT INTO indices_series (serie, sincronizado_em, tentativa_em, erro) VALUES ($1, CASE WHEN $2::text IS NULL THEN now() END, now(), $2)
    ON CONFLICT (serie) DO UPDATE SET tentativa_em = now(), erro = EXCLUDED.erro,
      sincronizado_em = CASE WHEN EXCLUDED.erro IS NULL THEN now() ELSE indices_series.sincronizado_em END`, [serie, erro]);
}
async function ultimoMes(serie) {
  const r = await banco().query(`SELECT to_char(max(competencia), 'YYYY-MM') AS m FROM indices_mensais WHERE serie = $1`, [serie]);
  return r.rows[0]?.m || null;
}

async function sincronizarSerie(serie, { completo, hoje }) {
  const def = SERIES[serie];
  const mesAtual = hoje.slice(0, 7);
  const ultimo = completo ? null : await ultimoMes(serie);
  // refaz os 3 últimos meses: o IBGE e o BC às vezes republicam
  const de = ultimo ? voltar(ultimo, 3) : (def.desde || INICIO);
  if (def.sgs) {
    const dados = await baixarSerie(def.sgs, `${de}-01`, hoje);
    const linhas = dados.map((d) => ({ mes: d.dia.slice(0, 7), valor: d.valor }))
      // a Selic "acumulada no mês" do mês em curso ainda está parcial: só entra depois de o mês fechar
      .filter((l) => l.mes >= INICIO && !(serie === 'selic' && l.mes >= mesAtual));
    return gravar(serie, linhas, `Banco Central, SGS ${def.sgs}`);
  }
  if (def.derivada === 'selic_meta') {
    const linhas = [];
    const inicio = de < POUPANCA_FIXA_DE ? POUPANCA_FIXA_DE : de;
    for (let m = inicio; m < POUPANCA_NOVA_DE && m <= mesAtual; m = proximo(m)) linhas.push({ mes: m, valor: '0.5' });
    let n = await gravar(serie, linhas, 'Lei 8.177/1991, art. 12, II (0,5% a.m.)');
    // meta da Selic no dia 1º de cada mês, em janelas de até 10 anos
    const meta = [];
    let ini = `${inicio < POUPANCA_NOVA_DE ? POUPANCA_NOVA_DE : inicio}-01`;
    while (ini <= hoje) {
      const fimJanela = `${Number(ini.slice(0, 4)) + 9}-12-31`;
      const fim = fimJanela < hoje ? fimJanela : hoje;
      const dados = await baixarSerie(SGS_SELIC_META, ini, fim);
      for (const d of dados) if (d.dia.endsWith('-01')) meta.push(d);
      ini = `${Number(fim.slice(0, 4)) + 1}-01-01`;
      if (fim === hoje) break;
    }
    const derivadas = meta.map((d) => ({ mes: d.dia.slice(0, 7), valor: jurosPoupancaDoMes(d.dia.slice(0, 7), d.valor) })).filter((l) => l.valor);
    n += await gravar(serie, derivadas, `Calculado da meta da Selic (Banco Central, SGS ${SGS_SELIC_META})`);
    return n;
  }
  return 0;
}

let emAndamento = null;
/**
 * Sincroniza todas as séries. Erro de uma série fica registrado e não impede as outras.
 * Roda fora do contexto de qualquer requisição: cada consulta pega e devolve uma conexão do pool, sem segurar
 * conexão durante as chamadas de rede.
 */
export function sincronizarIndices({ completo = false, agora = new Date() } = {}) {
  if (emAndamento) return emAndamento;
  emAndamento = foraDoContexto(async () => {
    const hoje = hojeBr(agora);
    const resumo = { alteradas: 0, erros: [] };
    for (const serie of Object.keys(SERIES)) {
      try {
        resumo.alteradas += await sincronizarSerie(serie, { completo, hoje });
        await marcar(serie, null);
      } catch (e) {
        const msg = String(e?.name === 'TimeoutError' ? 'O Banco Central não respondeu a tempo.' : e?.message || e).slice(0, 300);
        resumo.erros.push({ serie, erro: msg });
        await marcar(serie, msg).catch(() => {});
      }
    }
    limparCacheIndices();
    return resumo;
  }).finally(() => { emAndamento = null; });
  return emAndamento;
}

// ---------- leitura (com cache em memória: são poucas centenas de linhas por série) ----------
let cache = null;
let cacheAte = 0;
export function limparCacheIndices() { cache = null; cacheAte = 0; }
// Dentro de uma requisição a leitura usa a conexão dela (query): com o banco local há uma conexão só, e pedir outra
// ao pool travaria. A tabela é global, com leitura liberada para todo escritório.
async function tudo() {
  if (cache && Date.now() < cacheAte) return cache;
  const r = await query(`SELECT serie, to_char(competencia, 'YYYY-MM') AS mes, valor FROM indices_mensais`);
  const mapa = {};
  for (const l of r.rows) (mapa[l.serie] || (mapa[l.serie] = {}))[l.mes] = l.valor;
  cache = mapa;
  cacheAte = Date.now() + 5 * 60000;
  return mapa;
}
/** { serie: { 'AAAA-MM': 'valor' } } para o motor */
export async function carregarIndices(series = Object.keys(SERIES)) {
  const t = await tudo();
  const out = {};
  for (const s of series) out[s] = t[s] || {};
  return out;
}

/** Situação de cada série, para a tela. */
export async function estadoIndices() {
  const r = await query(`SELECT i.serie, to_char(min(i.competencia), 'YYYY-MM') AS primeiro, to_char(max(i.competencia), 'YYYY-MM') AS ultimo, count(*)::int AS meses
    FROM indices_mensais i GROUP BY i.serie`);
  const s = await query('SELECT serie, sincronizado_em, tentativa_em, erro FROM indices_series');
  const dados = new Map(r.rows.map((x) => [x.serie, x]));
  const sinc = new Map(s.rows.map((x) => [x.serie, x]));
  return {
    sincronizando: emAndamento !== null,
    series: Object.entries(SERIES).map(([id, def]) => ({
      serie: id, nome: def.nome, fonte: def.sgs ? `Banco Central, SGS ${def.sgs}` : `Calculado da meta da Selic (SGS ${SGS_SELIC_META})`,
      primeiro: dados.get(id)?.primeiro || null, ultimo: dados.get(id)?.ultimo || null, meses: dados.get(id)?.meses || 0,
      sincronizado_em: sinc.get(id)?.sincronizado_em || null, tentativa_em: sinc.get(id)?.tentativa_em || null, erro: sinc.get(id)?.erro || null,
    })),
  };
}

/** Dispara a sincronização sem prender a requisição (o painel acompanha pelo estado). */
export function sincronizarEmSegundoPlano() {
  if (emAndamento) return false;
  sincronizarIndices().catch((e) => console.error('Índices:', e.message));
  return true;
}

// ---------- rotina ----------
let timer = null;
async function rodada() {
  const r = await banco().query(`SELECT count(*)::int AS n, min(sincronizado_em) AS mais_antiga FROM indices_series`);
  const { n, mais_antiga: antiga } = r.rows[0] || {};
  const vencida = !antiga || Date.now() - new Date(antiga).getTime() > 20 * 3600 * 1000;
  // série sem nenhum valor (fonte fora do ar na primeira vez, série nova no catálogo): tenta de novo sem esperar 20 horas
  const comDados = (await banco().query('SELECT count(DISTINCT serie)::int AS n FROM indices_mensais')).rows[0]?.n || 0;
  if (n < Object.keys(SERIES).length || comDados < Object.keys(SERIES).length || vencida) {
    const res = await sincronizarIndices();
    if (res.erros.length) console.warn('Índices: falhou em', res.erros.map((x) => x.serie).join(', '));
    else if (res.alteradas) console.log(`Índices: ${res.alteradas} valores novos ou corrigidos.`);
  }
}
/** Liga a sincronização: uma rodada logo depois de subir e uma conferência a cada 6 horas. INDICES_SINCRONIZAR=0 desliga. */
export function iniciarIndices() {
  if (process.env.INDICES_SINCRONIZAR === '0' || timer) return;
  const rodar = () => foraDoContexto(rodada).catch((e) => console.error('Índices:', e.message));
  setTimeout(rodar, 4000).unref();
  timer = setInterval(rodar, 6 * 3600 * 1000);
  timer.unref();
}
