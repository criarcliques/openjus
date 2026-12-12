// OpenJus: motor do Raio-X da carteira (funções puras, sem banco). Recebe os processos já lidos e devolve a nota de
// cada um, o score da carteira e o potencial de limite. Tudo aqui é PREMISSA DE LARGADA, a recalibrar com dados reais:
// fatores por matéria, conversão por fase, pesos e teto. O resultado é uma simulação, não uma oferta de crédito.
//
// O foco é o cumprimento de sentença: é onde está o crédito da maior parte dos escritórios. Precatório e RPV entram
// como um caso particular (requisitório expedido), não como o centro do cálculo.

export const PREMISSAS = {
  // k: fração do valor da causa que costuma virar condenação; hc/hs: honorários contratuais e de sucumbência;
  // mediana: valor da causa usado quando o processo não tem valor conhecido (entra com desconto, ver SEM_VALOR)
  materia: {
    prev: { nome: 'Previdenciário', k: 0.70, hc: 0.30, hs: 0.10, mediana: 40000 },
    trab: { nome: 'Trabalhista', k: 0.35, hc: 0.30, hs: 0.10, mediana: 60000 },
    cons: { nome: 'Consumidor e bancário', k: 0.40, hc: 0.30, hs: 0.10, mediana: 20000 },
    civ: { nome: 'Cível', k: 0.45, hc: 0.20, hs: 0.10, mediana: 60000 },
    trib: { nome: 'Tributário', k: 0.55, hc: 0.15, hs: 0.10, mediana: 100000 },
    saude: { nome: 'Saúde', k: 0.50, hc: 0.25, hs: 0.10, mediana: 40000 },
  },
  // p: chance de êxito na fase; t: meses até receber; conv: fração dos honorários que vira lastro
  fase: {
    conh: { nome: 'Conhecimento', p: 0.45, t: 30, conv: 0.15 },
    rec: { nome: 'Recursal', p: 0.65, t: 18, conv: 0.25 },
    cumpr: { nome: 'Cumprimento de sentença', p: 0.92, t: 9, conv: 0.45 },
    req: { nome: 'Requisitório expedido', p: 0.98, t: 6, conv: 0.70 },
  },
  reu: {
    pub: { nome: 'Ente público', p: 0.97 },
    corp: { nome: 'Grande empresa', p: 0.93 },
    pme: { nome: 'Pequena ou média empresa', p: 0.55 },
    pf: { nome: 'Pessoa física', p: 0.45 },
    rj: { nome: 'Em recuperação ou falência', p: 0.15 },
    nd: { nome: 'Não identificado', p: 0.55 },
  },
};
export const CFG = { desconto: 0.015, teto: 300000, concentracao: 0.30, horizonte: 24, exitoNeutro: 0.60, semValor: 0.5, meses: 24 };
export const ORDEM_FASES = ['req', 'cumpr', 'rec', 'conh'];

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const media = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const faixaDe = (s) => (s >= 800 ? 'alta' : s >= 550 ? 'media' : s >= 300 ? 'baixa' : 'critica');

// ---------- leitura do que o processo é ----------
export function lerMateria({ classe, assuntos, tribunal, orgao, partes }) {
  const t = semAcento(`${classe} ${JSON.stringify(assuntos || [])} ${orgao}`);
  const trib = semAcento(tribunal);
  if (/^trt|^tst/.test(trib) || /trabalh|reclamat/.test(t)) return 'trab';
  if (/previd|aposentad|auxilio|beneficio|\bbpc\b|loas|pensao por morte/.test(t) || (partes || []).some((p) => /\binss\b|seguro social/.test(semAcento(p.nome)))) return 'prev';
  if (/tribut|fiscal|\bicms\b|\biss\b|imposto|contribuic|repeticao de indebito/.test(t)) return 'trib';
  if (/saude|medicament|plano de saude|tratamento medico/.test(t)) return 'saude';
  if (/consumidor|bancari|cartao de credito|emprestimo consignado|negativacao|juizado especial civel/.test(t)) return 'cons';
  return 'civ';
}
export function lerReu(nome) {
  const n = semAcento(nome);
  if (!n) return 'nd';
  if (/recuperacao judicial|massa falida|falid[oa]\b/.test(n)) return 'rj';
  if (/\buniao\b|fazenda|\bestado d[eoa]\b|municipio|prefeitura|distrito federal|\binss\b|seguro social|autarquia|\bincra\b|universidade (federal|estadual)|instituto federal|governo/.test(n)) return 'pub';
  if (/\bs\.? ?a\.?\b|s\/a|\bbanco\b|segurador|telecom|companhia|\bcia\b|financeira|operadora|holding/.test(n)) return 'corp';
  if (/\bltda\b|\bme\b|\bepp\b|eireli|\bmei\b|comercio|servicos|industria|associacao|condominio/.test(n)) return 'pme';
  return 'pf';
}
/** sinais: { requisitorio, cumprimento, recurso, sentenca }. grau: G1, G2... */
export function lerFase({ classe, grau, sinais = {} }) {
  const c = semAcento(classe);
  if (sinais.requisitorio) return 'req';
  if (sinais.cumprimento || /cumprimento de sentenca|cumprimento provisorio|execucao de (titulo|sentenca)|execucao contra|liquidacao/.test(c)) return 'cumpr';
  if (sinais.recurso || /^g2|^gr|^tr|^sup/i.test(String(grau || '')) || /apelac|agravo|recurso|embargos de declarac/.test(c)) return 'rec';
  return 'conh';
}

// ---------- nota de um processo ----------
export function pontuarProcesso(p, exito = CFG.exitoNeutro) {
  const m = PREMISSAS.materia[p.materia] || PREMISSAS.materia.civ;
  const f = PREMISSAS.fase[p.fase] || PREMISSAS.fase.conh;
  const r = PREMISSAS.reu[p.reu] || PREMISSAS.reu.nd;
  let pExito = f.p;
  if (p.fase === 'conh' || p.fase === 'rec') pExito = clamp(f.p * (0.75 + 0.5 * exito), 0.05, 0.95);
  // já há sentença publicada: ela pesa mais que a média do escritório
  const favoravel = p.resultado && (p.polo === 'passivo' ? p.resultado === 'improcedente' : ['procedente', 'parcial', 'acordo'].includes(p.resultado));
  if (p.resultado && p.resultado !== 'extinto' && (p.fase === 'conh' || p.fase === 'rec')) pExito = favoravel ? Math.max(pExito, 0.78) : Math.min(pExito, 0.15);
  let pReceb = r.p;
  let t = f.t;
  let mS = 1;
  if (p.suspenso) t += 18;
  if (p.parado) { pReceb *= 0.6; t *= 1.3; }
  if (p.reu === 'rj') mS *= 0.4;
  if (p.polo === 'passivo') mS *= 0.6; // defesa: só há honorário de êxito se o contrato disser
  // base dos honorários: contrato cadastrado no escritório > valor da causa > mediana da matéria (com desconto)
  let hNom, origem;
  const hs = p.sucumbencia_pct > 0 ? p.sucumbencia_pct / 100 : m.hs;
  const h = (p.percentual_contrato ? p.percentual_contrato / 100 : m.hc) + hs;
  if (p.honorario_fixo_centavos > 0) { hNom = p.honorario_fixo_centavos / 100; origem = 'contrato'; }
  // condenação ou execução lida de documento: já é o valor devido, sem o fator da matéria
  else if (p.condenacao > 0) { hNom = p.condenacao * h; origem = 'documento'; }
  else if (p.valor_causa > 0) { hNom = p.valor_causa * m.k * h; origem = p.valor_documento ? 'documento' : p.percentual_contrato ? 'contrato' : 'valor_causa'; }
  else { hNom = m.mediana * m.k * h * CFG.semValor; origem = 'estimado'; }
  const liq = Math.max(0, 1 - t / 60);
  const score = Math.min(1000, Math.round(1000 * (0.4 * pExito + 0.3 * pReceb + 0.3 * liq) * mS));
  const lastro = hNom * f.conv * (score / 1000);
  const he = hNom * pExito * pReceb;
  return { ...p, pExito, pReceb, t, liq, score, faixa: faixaDe(score), hNom, origem_valor: origem, conv: f.conv, lastro, he, vpar: he / (1 + CFG.desconto) ** t };
}

// ---------- ritmo de novas ações ----------
/** datas: ['AAAA-MM-DD']. Devolve a contagem dos últimos 24 meses, do mais antigo ao mês atual. */
export function ajuizamentosPorMes(datas, agora = new Date(), meses = CFG.meses) {
  const base = agora.getUTCFullYear() * 12 + agora.getUTCMonth();
  const serie = Array.from({ length: meses }, () => 0);
  for (const d of datas) {
    if (!d) continue;
    const k = Number(String(d).slice(0, 4)) * 12 + Number(String(d).slice(5, 7)) - 1;
    const i = meses - 1 - (base - k);
    if (i >= 0 && i < meses) serie[i] += 1;
  }
  return serie;
}
export function ritmo(serie) {
  const lambda = media(serie);
  const sd = Math.sqrt(media(serie.map((x) => (x - lambda) ** 2)));
  const estabilidade = lambda > 0 ? 1 - Math.min(1, sd / lambda) : 0;
  const ult6 = media(serie.slice(-6));
  const ant = media(serie.slice(0, -6));
  const tendencia = ant > 0 ? ult6 / ant : ult6 > 0 ? 1.5 : 1;
  const score = Math.round(1000 * (0.5 * Math.min(1, lambda / 10) + 0.3 * estabilidade + 0.2 * clamp(tendencia - 0.5, 0, 1)));
  return { media_mensal: lambda, estabilidade, tendencia, score };
}

// ---------- carteira ----------
export function pontuarCarteira(processos, datasAjuizamento, { exito = CFG.exitoNeutro, agora = new Date() } = {}) {
  const ps = processos.map((p) => pontuarProcesso(p, exito));
  const n = ps.length;
  const lastroBruto = ps.reduce((s, p) => s + p.lastro, 0);
  // trava de concentração: nenhum processo responde por mais de 30% do total
  let lastro = lastroBruto;
  for (let i = 0; i < 6; i += 1) { const cap = CFG.concentracao * lastro; lastro = ps.reduce((s, p) => s + Math.min(p.lastro, cap), 0); }
  if (n < 4) lastro = lastroBruto * 0.5;
  const serie = ajuizamentosPorMes(datasAjuizamento, agora);
  const rit = ritmo(serie);
  const vpar = ps.reduce((s, p) => s + p.vpar, 0);
  const sProc = vpar > 0 ? ps.reduce((s, p) => s + p.score * p.vpar, 0) / vpar : media(ps.map((p) => p.score));
  const porReu = {};
  for (const p of ps) porReu[p.reu_nome || 'Não identificado'] = (porReu[p.reu_nome || 'Não identificado'] || 0) + p.vpar;
  const hhi = vpar > 0 ? Object.values(porReu).reduce((s, v) => s + (v / vpar) ** 2, 0) : 1;
  const score = n ? Math.round(0.45 * sProc + 0.20 * rit.score + 0.20 * 1000 * exito + 0.15 * 1000 * (1 - hhi)) : 0;
  const bruto = Math.min(lastro, CFG.teto);
  const potencial = Math.floor(bruto / 500) * 500;
  const estimado = ps.filter((p) => p.origem_valor === 'estimado');
  return {
    processos: ps, n, score, faixa: faixaDe(score), potencial, define: bruto === CFG.teto && lastro >= CFG.teto ? 'teto' : 'lastro',
    lastro_bruto: lastroBruto, lastro, honorarios: ps.reduce((s, p) => s + p.hNom, 0),
    fatores: { processos: Math.round(sProc), ritmo: rit.score, exito: Math.round(1000 * exito), diversificacao: Math.round(1000 * (1 - hhi)) },
    ritmo: { ...rit, serie }, exito, sem_valor: estimado.length, lastro_estimado: estimado.reduce((s, p) => s + p.lastro, 0),
  };
}
