// OpenJus · Notícias jurídicas: leitura do RSS 2.0, do RSS 1.0 (RDF) e do Atom.
//
// Usa o leitor de XML do projeto (src/mni.js, lerXml): linear, com limites de tag, profundidade e nós, e que ignora
// DOCTYPE (nenhuma entidade externa é expandida). De cada item saem só título, link, identificador, data e categorias;
// descrição, corpo (content:encoded), imagem e autor são deixados para trás aqui mesmo.
import { lerXml } from '../mni.js';

export class ErroFeed extends Error {
  constructor(motivo, mensagem) { super(mensagem); this.motivo = motivo; }
}

const ITENS_MAX = 500;
const todos = (no, nome) => (no?.filhos || []).filter((f) => f.nome === nome);
const primeiroTexto = (no, nomes) => {
  for (const nome of nomes) for (const f of todos(no, nome)) { const t = f.texto.trim(); if (t) return t; }
  return null;
};

// <link>https://...</link> (RSS) ou <link href="..." rel="alternate"/> (Atom, e atom:link dentro de item de RSS)
function linkDe(no) {
  const links = todos(no, 'link');
  for (const l of links) { const t = l.texto.trim(); if (t) return t; }
  const comHref = links.filter((l) => l.attrs.href);
  const alternativo = comHref.find((l) => !l.attrs.rel || l.attrs.rel === 'alternate');
  return (alternativo || null)?.attrs.href?.trim() || null;
}

function itemDe(no) {
  return {
    titulo: primeiroTexto(no, ['title']),
    link: linkDe(no),
    guid: primeiroTexto(no, ['guid', 'id']),
    data: primeiroTexto(no, ['pubDate', 'published', 'date', 'updated']),
    categorias: todos(no, 'category').map((c) => c.texto.trim() || c.attrs.term || '').filter(Boolean),
  };
}

/**
 * Texto do canal → { formato, itens: [{ titulo, link, guid, data, categorias }] }.
 * Lança ErroFeed quando não é RSS nem Atom (página de erro em HTML devolvida com status 200, XML quebrado, etc.).
 */
export function lerFeed(texto) {
  const xml = String(texto ?? '').replace(/^\ufeff/, '');
  if (!xml.trim()) throw new ErroFeed('vazio', 'O canal respondeu sem conteúdo.');
  let raiz;
  try { raiz = lerXml(xml); } catch { throw new ErroFeed('xml_invalido', 'O canal respondeu com XML fora do formato.'); }
  const topo = raiz.filhos[0];
  let formato, nos;
  if (topo?.nome === 'rss') {
    const canal = todos(topo, 'channel')[0];
    if (!canal) throw new ErroFeed('nao_e_feed', 'RSS sem a seção do canal.');
    formato = 'rss';
    nos = todos(canal, 'item');
  } else if (topo?.nome === 'feed') {
    formato = 'atom';
    nos = todos(topo, 'entry');
  } else if (topo?.nome === 'RDF') {
    formato = 'rdf';
    nos = todos(topo, 'item');
  } else {
    throw new ErroFeed('nao_e_feed', 'O canal não respondeu com RSS nem Atom.');
  }
  return { formato, itens: nos.slice(0, ITENS_MAX).map(itemDe) };
}
