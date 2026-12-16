// OpenJus · Notícias jurídicas: do item do RSS ao registro que vai para o índice.
//
// Só passa o necessário: título em texto simples, link conferido, data de publicação com fuso conhecido, o identificador
// do veículo (quando há) e as categorias do canal. Corpo, resumo, imagem, autor e HTML não chegam aqui.
// Item sem título, sem link válido, sem data confiável ou com data no futuro é descartado, e a coleta registra só o
// motivo e a quantidade. A hora da coleta NUNCA entra no lugar da data de publicação.
import { RETENCAO_DIAS } from './canais.js';

export const FUTURO_TOLERADO_MS = 10 * 60 * 1000;
const TITULO_MAX = 400;
const URL_MAX = 600;

// ---------- data ----------
const MESES_EN = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MESES_PT = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };

/** Diferença (ms) entre o relógio do fuso e o UTC naquele instante. */
function deslocamento(fuso, instanteMs) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: 'numeric',
    day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(instanteMs)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(instanteMs / 1000) * 1000;
}

/** Relógio de parede → instante. deslocMs fixo (data com fuso) ou nome de fuso IANA (data sem fuso, regra do canal). */
function instante(c, { deslocMs = null, fuso = null }) {
  const utc = Date.UTC(c.ano, c.mes - 1, c.dia, c.h, c.min, c.s);
  const d = new Date(utc);
  // 31 de fevereiro, 25h, mês 13: o Date "arredonda" em vez de recusar
  if (d.getUTCFullYear() !== c.ano || d.getUTCMonth() !== c.mes - 1 || d.getUTCDate() !== c.dia || d.getUTCHours() !== c.h || d.getUTCMinutes() !== c.min) return null;
  if (deslocMs !== null) return new Date(utc - deslocMs);
  if (!fuso) return null;
  let t = utc - deslocamento(fuso, utc);
  t = utc - deslocamento(fuso, t); // segunda passada: acerta a virada de horário de verão, onde houver
  return new Date(t);
}

const RFC822 = /^(?:[A-Za-z]{3},\s*)?(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?(?:\s*(GMT|UTC|UT|Z|[+-]\d{2}:?\d{2}))?$/;
const ISO = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?\s*(Z|[+-]\d{2}:?\d{2})?$/;
const STJ = /^(?:[A-Za-zÀ-ÿ]{3},\s*)?([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/;

function deslocDoTexto(z) {
  if (/^(GMT|UTC|UT|Z)$/i.test(z)) return 0;
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(z);
  if (!m || Number(m[2]) > 14 || Number(m[3]) > 59) return null;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60000;
}

/**
 * Lê a data de publicação pela regra do canal (src/noticias/canais.js). Devolve Date ou null.
 * Data sem fuso só vale se o canal disser qual é o fuso; sem regra, o item é descartado.
 */
export function lerData(texto, regra = { formato: 'rfc822' }) {
  const s = String(texto ?? '').trim().replace(/\s+/g, ' ');
  if (!s || s.length > 60) return null;
  let m;
  if (regra.formato === 'stj') {
    if (!(m = STJ.exec(s))) return null;
    const mes = MESES_PT[m[1].toLowerCase()];
    if (!mes) return null;
    return instante({ ano: Number(m[3]), mes, dia: Number(m[2]), h: Number(m[4]), min: Number(m[5]), s: Number(m[6] || 0) }, { fuso: regra.fuso });
  }
  let c, zona;
  if ((m = RFC822.exec(s))) {
    const mes = MESES_EN[m[2].toLowerCase()];
    if (!mes) return null;
    c = { ano: Number(m[3]), mes, dia: Number(m[1]), h: Number(m[4]), min: Number(m[5]), s: Number(m[6] || 0) };
    zona = m[7];
  } else if ((m = ISO.exec(s))) { // Atom e dc:date
    c = { ano: Number(m[1]), mes: Number(m[2]), dia: Number(m[3]), h: Number(m[4]), min: Number(m[5]), s: Number(m[6] || 0) };
    zona = m[7];
  } else return null;
  if (!zona) return regra.fuso ? instante(c, { fuso: regra.fuso }) : null;
  const desloc = deslocDoTexto(zona);
  if (desloc === null) return null;
  // canal que escreve "GMT" com o relógio local: vale o fuso da regra. Se um dia mandar outro fuso, vale o que mandar.
  if (desloc === 0 && regra.gmtEh) return instante(c, { fuso: regra.gmtEh });
  return instante(c, { deslocMs: desloc });
}

// ---------- link ----------
const RASTREIO = /^(utm_[a-z0-9_]*|fbclid|gclid)$/i;

/** Endereço da matéria normalizado, ou null. Só https, só nos domínios do canal, sem fragmento nem rastreadores. */
export function normalizarUrl(bruta, canal) {
  const s = String(bruta ?? '').trim();
  if (!s || s.length > URL_MAX * 2) return null;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  const host = canal.hostCanonico?.[u.hostname] || u.hostname;
  if (!canal.dominiosLinks.includes(u.hostname) && !canal.dominiosLinks.includes(host)) return null;
  u.hostname = host;
  u.hash = '';
  // tira só os rastreadores conhecidos; o que identifica a matéria (?p=123, ?id=...) fica, na ordem em que veio
  for (const nome of [...new Set(u.searchParams.keys())]) if (RASTREIO.test(nome)) u.searchParams.delete(nome);
  const final = u.toString();
  return final.length <= URL_MAX ? final : null;
}

// ---------- título ----------
const ENTIDADES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const semEntidades = (s) => s.replace(/&(amp|quot|apos|lt|gt|nbsp|#\d{1,7}|#x[0-9a-f]{1,6});/gi, (tudo, e) => {
  const nome = e.toLowerCase();
  if (ENTIDADES[nome]) return ENTIDADES[nome];
  const cp = nome[1] === 'x' ? parseInt(nome.slice(2), 16) : parseInt(nome.slice(1), 10);
  return Number.isInteger(cp) && cp > 31 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : ' ';
});

/** Título em texto simples (a redação da fonte, sem marcação, controles nem caracteres invisíveis), ou null. */
export function limparTexto(bruto, max = TITULO_MAX) {
  let s = String(bruto ?? '');
  if (s.length > max * 20) return null;
  s = semEntidades(s)                                  // canal que codifica duas vezes (&amp;quot;)
    .replace(/<\/?[a-zA-Z][^<>]{0,300}>/g, ' ')        // marcação solta no título
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, ' ')
    .normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!s || s.length > max) return null;
  return s;
}

function categoriasDe(lista) {
  const vistas = new Set();
  const out = [];
  for (const bruta of Array.isArray(lista) ? lista : []) {
    const c = limparTexto(bruta, 60);
    if (!c || vistas.has(c.toLowerCase())) continue;
    vistas.add(c.toLowerCase());
    out.push(c);
    if (out.length === 12) break;
  }
  return out;
}

/**
 * Item do canal → { ok: true, artigo } ou { ok: false, motivo }.
 * Motivos: sem_titulo, link_invalido, sem_data, data_futura, antigo.
 */
export function normalizarItem(item, canal, agora = new Date()) {
  const titulo = limparTexto(item?.titulo);
  if (!titulo) return { ok: false, motivo: 'sem_titulo' };
  const url = normalizarUrl(item.link, canal);
  if (!url) return { ok: false, motivo: 'link_invalido' };
  const publicadoEm = lerData(item.data, canal.data);
  if (!publicadoEm) return { ok: false, motivo: 'sem_data' };
  if (publicadoEm.getTime() > agora.getTime() + FUTURO_TOLERADO_MS) return { ok: false, motivo: 'data_futura' };
  // mais velho que a retenção: entraria e seria apagado em seguida, a cada coleta
  const retencao = Math.min(RETENCAO_DIAS, canal.retencaoDias || RETENCAO_DIAS);
  if (publicadoEm.getTime() < agora.getTime() - retencao * 86400000) return { ok: false, motivo: 'antigo' };
  let idExterno = null;
  try { idExterno = canal.idExterno ? canal.idExterno(item) : null; } catch { idExterno = null; }
  idExterno = typeof idExterno === 'string' && idExterno && idExterno.length <= 120 ? idExterno : null;
  return { ok: true, artigo: { url, titulo, idExterno, categorias: categoriasDe(item.categorias), publicadoEm } };
}
