// OpenJus · Notícias jurídicas: a consulta ao RSS de um canal.
//
// Só endereços do cadastro (src/noticias/canais.js): https, host na lista do canal, sem usuário, senha ou porta.
// Cada redirecionamento passa pela mesma conferência (no máximo 2). O IP é conferido na hora de conectar, contra DNS
// que muda de resposta: nada de rede interna. Há um prazo TOTAL (não só de silêncio) e um teto para o corpo já
// descomprimido. `inseguro` (http e 127.0.0.1) existe para os testes, que sobem um servidor local; nenhuma variável de
// ambiente liga isso.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import zlib from 'node:zlib';
import { ipInterno } from '../webhooks.js';

export class ErroRede extends Error {
  constructor(motivo, mensagem) { super(mensagem); this.motivo = motivo; }
}

export const TEMPO_MS = 10000;
export const LIMITE_BYTES = 3 * 1024 * 1024;
const REDIRECIONAMENTOS_MAX = 2;
const AGENTE = () => (process.env.NOTICIAS_USER_AGENT || 'OpenJus-Noticias/1.0').slice(0, 200);

const lookupSeguro = (host, opts, cb) => dns.lookup(host, { ...opts, all: true }, (e, lista) => {
  if (e) return cb(e);
  if (lista.some((a) => ipInterno(a.address))) return cb(new ErroRede('endereco_interno', 'Endereço interno não é permitido.'));
  return opts.all ? cb(null, lista) : cb(null, lista[0].address, lista[0].family);
});

function conferir(endereco, canal, inseguro) {
  let u;
  try { u = new URL(endereco); } catch { throw new ErroRede('endereco_invalido', 'Endereço inválido.'); }
  if (u.protocol !== 'https:' && !(inseguro && u.protocol === 'http:')) throw new ErroRede('endereco_invalido', 'O canal precisa ser https://.');
  if (u.username || u.password || (u.port && !inseguro)) throw new ErroRede('endereco_invalido', 'Endereço com usuário, senha ou porta.');
  if (!canal.dominios.includes(u.hostname)) throw new ErroRede('dominio_fora_da_lista', `O host ${u.hostname.slice(0, 80)} não está na lista do canal.`);
  return u;
}

function pedir(u, cabecalhos, { inseguro, limite, ate }) {
  return new Promise((ok, erro) => {
    let feito = false;
    let req = null;
    const prazo = setTimeout(() => falhar(new ErroRede('tempo', 'O canal não respondeu a tempo.')), Math.max(1, ate - Date.now()));
    const fim = (fn, v) => { if (feito) return; feito = true; clearTimeout(prazo); fn(v); };
    function falhar(e) { req?.destroy(); fim(erro, e instanceof ErroRede ? e : new ErroRede('rede', String(e?.code || e?.message || e).slice(0, 120))); }
    req = (u.protocol === 'https:' ? https : http).request(u, { method: 'GET', headers: cabecalhos, agent: false, ...(inseguro ? {} : { lookup: lookupSeguro }) }, (res) => {
      const base = { status: res.statusCode, cabecalhos: res.headers };
      // só o 200 tem corpo que interessa; o resto (304, 3xx, 4xx, 5xx) é decidido pelo status e pelos cabeçalhos
      if (res.statusCode !== 200) { res.resume(); res.destroy(); return fim(ok, { ...base, corpo: null }); }
      const cod = String(res.headers['content-encoding'] || 'identity').trim().toLowerCase();
      const desc = cod === 'gzip' || cod === 'x-gzip' ? zlib.createGunzip() : cod === 'br' ? zlib.createBrotliDecompress() : cod === 'deflate' ? zlib.createInflate()
        : cod === 'identity' || cod === '' ? null : undefined;
      if (desc === undefined) return falhar(new ErroRede('compactacao', 'O canal respondeu com uma compactação desconhecida.'));
      const grande = () => falhar(new ErroRede('grande_demais', 'A resposta do canal passou do tamanho permitido.'));
      let bruto = 0, total = 0;
      const partes = [];
      res.on('data', (b) => { bruto += b.length; if (bruto > limite) grande(); });
      res.on('aborted', () => falhar(new ErroRede('rede', 'Resposta interrompida.')));
      res.on('error', falhar);
      const saida = desc ? res.pipe(desc) : res;
      if (desc) desc.on('error', () => falhar(new ErroRede('compactacao', 'A resposta compactada do canal veio corrompida.')));
      saida.on('data', (b) => { total += b.length; if (total > limite) return grande(); partes.push(b); });
      saida.on('end', () => fim(ok, { ...base, corpo: Buffer.concat(partes) }));
    });
    // host escrito como IP não passa pelo lookup: confere o endereço de fato conectado
    req.on('socket', (s) => {
      const conferirIp = () => { if (!inseguro && ipInterno(s.remoteAddress)) falhar(new ErroRede('endereco_interno', 'Endereço interno não é permitido.')); };
      if (s.connecting) s.once('connect', conferirIp); else conferirIp();
    });
    req.on('error', falhar);
    req.end();
  });
}

/**
 * Consulta o RSS do canal. Devolve { status, etag, modificado, tentarEm, tipo, corpo } (corpo só no 200).
 * `etag` e `modificado`, quando informados, viram If-None-Match e If-Modified-Since. Lança ErroRede.
 */
export async function buscarCanal(canal, { etag = null, modificado = null, inseguro = false, tempoMs = TEMPO_MS, limite = LIMITE_BYTES } = {}) {
  const ate = Date.now() + tempoMs;
  const cabecalhos = {
    'User-Agent': AGENTE(),
    Accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8',
    'Accept-Encoding': 'gzip, br',
    ...(etag ? { 'If-None-Match': etag } : {}),
    ...(modificado ? { 'If-Modified-Since': modificado } : {}),
  };
  let endereco = canal.url;
  for (let salto = 0; ; salto++) {
    const u = conferir(endereco, canal, inseguro);
    const r = await pedir(u, cabecalhos, { inseguro, limite, ate });
    if ([301, 302, 303, 307, 308].includes(r.status)) {
      if (salto >= REDIRECIONAMENTOS_MAX) throw new ErroRede('redirecionamentos', 'O canal redirecionou vezes demais.');
      const destino = String(r.cabecalhos.location || '');
      if (!destino) throw new ErroRede('redirecionamentos', 'Redirecionamento sem destino.');
      try { endereco = new URL(destino, u).toString(); } catch { throw new ErroRede('endereco_invalido', 'Redirecionamento para endereço inválido.'); }
      continue;
    }
    const um = (v) => (Array.isArray(v) ? v[0] : v) || null;
    return {
      status: r.status,
      etag: um(r.cabecalhos.etag)?.slice(0, 300) || null,
      modificado: um(r.cabecalhos['last-modified'])?.slice(0, 80) || null,
      tentarEm: um(r.cabecalhos['retry-after'])?.slice(0, 80) || null,
      tipo: um(r.cabecalhos['content-type']) || '',
      corpo: r.corpo,
    };
  }
}

/** Bytes → texto, pela codificação que o canal declara (cabeçalho, depois a declaração do XML; sem nenhuma, UTF-8). */
export function decodificar(corpo, tipo = '') {
  const doCabecalho = /charset\s*=\s*"?([\w-]{2,30})/i.exec(String(tipo))?.[1];
  const doXml = /<\?xml[^>]{0,200}encoding\s*=\s*["']([\w-]{2,30})["']/i.exec(corpo.subarray(0, 300).toString('latin1'))?.[1];
  for (const nome of [doCabecalho, doXml, 'utf-8']) {
    if (!nome) continue;
    try { return new TextDecoder(nome.toLowerCase()).decode(corpo); } catch { /* codificação que o Node não conhece: tenta a próxima */ }
  }
  return corpo.toString('utf8');
}
