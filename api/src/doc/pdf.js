// PDF do documento do editor, gerado no servidor a partir do mesmo JSON que gera o .docx (uma fonte de verdade só),
// com as mesmas preferências de formatação do escritório (ABNT: fonte, entrelinha, recuo, margens, citação recuada,
// numeração no alto à direita, logotipo, cabeçalho e rodapé).
//
// Layout próprio sobre a pdf-lib (dependência opcional, a mesma da assinatura eletrônica): quebra de linha gulosa,
// justificação, viúva e órfã evitadas, título nunca sozinho no fim da página. Sem navegador e sem binário externo.
// Fontes padrão do PDF (Times e Helvetica): cobrem o português; caractere que elas não têm sai "?" e vira aviso.
import { numerarTitulos } from '../pecas-doc.js';

export const A4 = { l: 595.28, a: 841.89 };
const CM = 28.3465;
const DATA_URL = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/;
const TOPO_CABECALHO = 1.25 * CM; // onde o cabeçalho começa, a partir da borda (igual ao .docx)
const BASE_RODAPE = 1 * CM;
const ALTURA_LINHA = 1.15; // linha "simples" de um processador de texto, em relação ao tamanho da fonte

export class ErroPdf extends Error {
  constructor(mensagem, status) { super(mensagem); this.status = status; }
}

async function carregar() {
  try { return await import('pdf-lib'); } catch {
    throw new ErroPdf('Falta o componente de PDF no servidor (pdf-lib). Rode npm install na pasta api. Enquanto isso, use a impressão do navegador.', 503);
  }
}

// o que as fontes padrão não têm, mas tem equivalente óbvio
const TROCAS = { ' ': ' ', '‑': '-', '‐': '-', '−': '-', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', '​': '', '﻿': '', '\t': ' ' };

/** Monta o PDF. → { bytes, paginas, avisos } */
export async function gerarPdf(doc, { config, titulo = 'Documento', autor = 'OpenJus', agora = new Date() } = {}) {
  const { PDFDocument, StandardFonts, rgb } = await carregar();
  const cfg = config;
  const pdf = await PDFDocument.create();
  const times = cfg.fonte !== 'Arial';
  const F = {
    r: await pdf.embedFont(times ? StandardFonts.TimesRoman : StandardFonts.Helvetica),
    n: await pdf.embedFont(times ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold),
    i: await pdf.embedFont(times ? StandardFonts.TimesRomanItalic : StandardFonts.HelveticaOblique),
    ni: await pdf.embedFont(times ? StandardFonts.TimesRomanBoldItalic : StandardFonts.HelveticaBoldOblique),
  };
  const tem = new Set(F.r.getCharacterSet());
  const fora = new Set();
  const limpar = (texto) => {
    let s = '';
    for (const ch of String(texto ?? '').normalize('NFC')) {
      const t = TROCAS[ch] ?? ch;
      if (t === '\n' || t === '') { s += t; continue; }
      const cp = t.codePointAt(0);
      if (cp < 32 || cp === 127) continue;
      if (tem.has(cp)) s += t; else { s += '?'; fora.add(ch); }
    }
    return s;
  };
  const fonteDe = (t) => F[(t.n ? 'n' : '') + (t.i ? 'i' : '') || 'r'];
  const tinta = rgb(0, 0, 0);
  const cinza = rgb(0.25, 0.25, 0.25);

  // ---------- medidas da página ----------
  const m = cfg.margens;
  const esq = m.esq * CM;
  const largura = A4.l - (m.esq + m.dir) * CM;
  const corpo = cfg.tamanho;
  const linhaCorpo = corpo * ALTURA_LINHA * cfg.entrelinha;

  // ---------- texto → linhas ----------
  // palavra = fragmentos colados (uma palavra pode ter um pedaço em negrito); `quebra` = fim de linha forçado depois dela
  function palavrasDe(trechos, tamanho, extra = {}) {
    const palavras = [];
    let atual = null;
    const fechar = () => { if (atual?.frag.length) palavras.push(atual); atual = null; };
    for (const t of trechos) {
      const fonte = fonteDe({ n: t.n || extra.n, i: t.i || extra.i });
      let texto = limpar(t.x);
      if (extra.caixaAlta) texto = texto.toUpperCase();
      for (const pedaco of texto.split(/( +|\n)/)) {
        if (!pedaco) continue;
        // quebra de linha manual. Duas seguidas deixam uma linha em branco (antes se fundiam numa só, e o .docx já deixava)
        if (pedaco === '\n') { fechar(); if (palavras.length && !palavras.at(-1).quebra) palavras.at(-1).quebra = true; else palavras.push({ frag: [], w: 0, quebra: true }); continue; }
        if (/^ +$/.test(pedaco)) { fechar(); continue; }
        atual ??= { frag: [], w: 0 };
        const w = fonte.widthOfTextAtSize(pedaco, tamanho);
        atual.frag.push({ texto: pedaco, fonte, w, s: !!t.s });
        atual.w += w;
      }
    }
    fechar();
    return palavras;
  }
  // palavra mais larga que a linha (URL, número de 300 dígitos): parte por caractere
  function partir(palavra, max, tamanho) {
    const partes = [];
    let atual = { frag: [], w: 0 };
    for (const f of palavra.frag) {
      let texto = '';
      let w = 0;
      for (const ch of f.texto) {
        const wc = f.fonte.widthOfTextAtSize(ch, tamanho);
        if (atual.w + w + wc > max && (atual.frag.length || texto)) {
          if (texto) atual.frag.push({ ...f, texto, w });
          atual.w += w; partes.push(atual); atual = { frag: [], w: 0 }; texto = ''; w = 0;
        }
        texto += ch; w += wc;
      }
      if (texto) { atual.frag.push({ ...f, texto, w }); atual.w += w; }
    }
    if (atual.frag.length) partes.push(atual);
    if (palavra.quebra && partes.length) partes.at(-1).quebra = true;
    return partes;
  }
  /** linhas de um parágrafo: [{ palavras, w, ultima }]; `recuo` vale só para a primeira */
  function quebrar(palavras, max, tamanho, recuo = 0) {
    const espaco = F.r.widthOfTextAtSize(' ', tamanho);
    const linhas = [];
    let linha = { palavras: [], w: 0 };
    const limite = () => max - (linhas.length === 0 ? recuo : 0);
    const fechar = (ultima) => { linhas.push({ ...linha, ultima }); linha = { palavras: [], w: 0 }; };
    for (const bruta of palavras) {
      for (const p of bruta.w > limite() ? partir(bruta, Math.max(limite(), 20), tamanho) : [bruta]) {
        const add = linha.palavras.length ? espaco + p.w : p.w;
        if (linha.palavras.length && linha.w + add > limite() + 0.01) fechar(false);
        linha.w += linha.palavras.length ? espaco + p.w : p.w;
        linha.palavras.push(p);
        if (p.quebra) fechar(true);
      }
    }
    if (linha.palavras.length || !linhas.length) fechar(true);
    else linhas.at(-1).ultima = true;
    return { linhas, espaco };
  }

  // ---------- blocos → parágrafos medidos ----------
  const numeros = numerarTitulos(doc.blocos, cfg.numeracao_titulos);
  const itens = []; // { tipo: 'texto'|'imagem'|'quebra', ... }
  const texto = (trechos, o) => {
    const tamanho = o.tamanho ?? corpo;
    const max = largura - (o.margemEsq || 0);
    const { linhas, espaco } = quebrar(palavrasDe(trechos, tamanho, o), max, tamanho, o.recuo || 0);
    itens.push({ tipo: 'texto', linhas, espaco, tamanho, max, alturaLinha: o.alturaLinha ?? linhaCorpo, alinhar: o.alinhar || 'justificado', recuo: o.recuo || 0,
      margemEsq: o.margemEsq || 0, antes: o.antes || 0, depois: o.depois || 0, comProximo: !!o.comProximo, cor: o.cor || tinta,
      // parágrafo curto com quebras de linha manuais (data, traço e nome de quem assina): não se divide entre páginas
      inteiro: linhas.length <= 8 && trechos.some((t) => t.x.includes('\n')) });
  };
  const imagens = [];
  for (const [idx, b] of doc.blocos.entries()) {
    if (b.t === 'p') {
      const semRecuo = b.semRecuo || (b.alinhar && b.alinhar !== 'justificado');
      texto(b.c, { alinhar: b.alinhar, recuo: semRecuo ? 0 : cfg.recuo_cm * CM, depois: 6 });
    } else if (b.t === 'titulo') {
      texto([...(numeros[idx] ? [{ x: numeros[idx] }] : []), ...b.c], { n: true, caixaAlta: b.nivel === 1, alinhar: 'esquerda', antes: 18, depois: 6, comProximo: true });
    } else if (b.t === 'citacao') {
      texto(b.c, { tamanho: cfg.citacao.tamanho, alturaLinha: cfg.citacao.tamanho * ALTURA_LINHA, margemEsq: cfg.citacao.recuo_cm * CM, antes: 6, depois: 12 });
    } else if (b.t === 'lista') {
      b.itens.forEach((it, k) => texto([{ x: b.ordenada ? `${String.fromCharCode(97 + (k % 26))}) ` : '• ' }, ...it], { margemEsq: cfg.recuo_cm * CM, depois: 4 }));
    } else if (b.t === 'quebra') {
      itens.push({ tipo: 'quebra' });
    } else if (b.t === 'imagem') {
      const mm = DATA_URL.exec(b.src || '');
      if (!mm) continue;
      const img = mm[1] === 'png' ? await pdf.embedPng(Buffer.from(mm[2], 'base64')) : await pdf.embedJpg(Buffer.from(mm[2], 'base64'));
      const w = largura * (b.largura / 100);
      itens.push({ tipo: 'imagem', img, w, h: w * (img.height / img.width), alinhar: b.alinhar || 'centro', antes: 6, depois: b.legenda ? 4 : 10 });
      imagens.push(img);
      if (b.legenda) texto([{ x: b.legenda }], { tamanho: 10, alturaLinha: 10 * ALTURA_LINHA, alinhar: 'centro', depois: 10, cor: cinza });
    }
  }

  // ---------- cabeçalho e rodapé (iguais em todas as páginas) ----------
  let logo = null;
  const ml = cfg.logo ? DATA_URL.exec(cfg.logo) : null;
  if (ml) {
    try {
      const img = ml[1] === 'png' ? await pdf.embedPng(Buffer.from(ml[2], 'base64')) : await pdf.embedJpg(Buffer.from(ml[2], 'base64'));
      const w = Math.min(Number(cfg.logo_largura_cm || 4) * CM, largura);
      logo = { img, w, h: w * (img.height / img.width) };
    } catch { /* logotipo ilegível não derruba o documento */ }
  }
  const TAM_CAB = 10;
  const TAM_ROD = 9;
  const cabLinhas = cfg.cabecalho ? quebrar(palavrasDe([{ x: cfg.cabecalho }], TAM_CAB), largura, TAM_CAB).linhas : [];
  const rodLinhas = cfg.rodape ? quebrar(palavrasDe([{ x: cfg.rodape }], TAM_ROD), largura, TAM_ROD).linhas : [];
  const alturaCab = (logo ? logo.h + 4 : 0) + (cfg.numerar_paginas ? TAM_CAB * ALTURA_LINHA : 0) + cabLinhas.length * TAM_CAB * ALTURA_LINHA;
  const alturaRod = rodLinhas.length * TAM_ROD * ALTURA_LINHA;
  // o corpo nunca invade o cabeçalho nem o rodapé: se o timbrado for alto, a margem cresce
  const topo = A4.a - Math.max(m.sup * CM, TOPO_CABECALHO + alturaCab + (alturaCab ? 8 : 0));
  const base = Math.max(m.inf * CM, BASE_RODAPE + alturaRod + (alturaRod ? 8 : 0));

  const desenharLinha = (pg, linha, x0, y, { tamanho, max, alinhar, espaco, cor }) => {
    const vaos = linha.palavras.length - 1;
    let x = x0;
    let vao = espaco;
    if (alinhar === 'centro') x += (max - linha.w) / 2;
    else if (alinhar === 'direita') x += max - linha.w;
    else if (alinhar === 'justificado' && !linha.ultima && vaos > 0) {
      // linha curta demais (a seguinte começa com uma palavra enorme) fica à esquerda: esticar abriria buracos
      const justo = espaco + (max - linha.w) / vaos;
      if (justo <= espaco * 4) vao = justo;
    }
    for (const p of linha.palavras) {
      for (const f of p.frag) {
        pg.drawText(f.texto, { x, y, size: tamanho, font: f.fonte, color: cor });
        if (f.s) pg.drawLine({ start: { x, y: y - tamanho * 0.12 }, end: { x: x + f.w, y: y - tamanho * 0.12 }, thickness: Math.max(0.5, tamanho * 0.05), color: cor });
        x += f.w;
      }
      x += vao;
    }
  };

  let pg = null;
  let y = 0;
  let n = 0;
  const novaPagina = () => {
    pg = pdf.addPage([A4.l, A4.a]);
    n += 1;
    let yc = A4.a - TOPO_CABECALHO;
    if (logo) { pg.drawImage(logo.img, { x: esq + (largura - logo.w) / 2, y: yc - logo.h, width: logo.w, height: logo.h }); yc -= logo.h + 4; }
    if (cfg.numerar_paginas) {
      const num = String(n);
      yc -= TAM_CAB * ALTURA_LINHA;
      pg.drawText(num, { x: esq + largura - F.r.widthOfTextAtSize(num, TAM_CAB), y: yc + TAM_CAB * 0.25, size: TAM_CAB, font: F.r, color: tinta });
    }
    for (const l of cabLinhas) { yc -= TAM_CAB * ALTURA_LINHA; desenharLinha(pg, l, esq, yc + TAM_CAB * 0.25, { tamanho: TAM_CAB, max: largura, alinhar: 'centro', espaco: F.r.widthOfTextAtSize(' ', TAM_CAB), cor: tinta }); }
    let yr = BASE_RODAPE + alturaRod;
    for (const l of rodLinhas) { yr -= TAM_ROD * ALTURA_LINHA; desenharLinha(pg, l, esq, yr + TAM_ROD * 0.25, { tamanho: TAM_ROD, max: largura, alinhar: 'centro', espaco: F.r.widthOfTextAtSize(' ', TAM_ROD), cor: cinza }); }
    y = topo;
  };
  novaPagina();
  const noTopo = () => y >= topo - 0.01;
  const cabem = (altura) => Math.floor((y - base + 0.01) / altura);

  for (const [k, it] of itens.entries()) {
    if (it.tipo === 'quebra') { if (!noTopo() || k === 0) novaPagina(); continue; }
    if (!noTopo()) y -= it.antes; // espaço antes não vale no alto da página
    if (it.tipo === 'imagem') {
      const h = Math.min(it.h, topo - base); // imagem mais alta que a página é reduzida para caber
      const w = it.w * (h / it.h);
      if (y - h < base && !noTopo()) novaPagina();
      const x = it.alinhar === 'esquerda' ? esq : it.alinhar === 'direita' ? esq + largura - w : esq + (largura - w) / 2;
      pg.drawImage(it.img, { x, y: y - h, width: w, height: h });
      y -= h + it.depois;
      continue;
    }
    const total = it.linhas.length;
    // título não fica sozinho no fim da página: precisa caber ele e duas linhas do que vem depois
    if (it.comProximo && !noTopo() && y - total * it.alturaLinha - it.depois - 2 * linhaCorpo < base) novaPagina();
    if (it.inteiro && !noTopo() && y - total * it.alturaLinha < base) novaPagina();
    let feitas = 0;
    while (feitas < total) {
      const restam = total - feitas;
      let cabe = cabem(it.alturaLinha);
      if (cabe < restam && !noTopo()) {
        // viúva e órfã: nada de uma linha só no pé desta página nem no alto da próxima
        if (cabe === restam - 1 && restam > 2) cabe -= 1;
        if (cabe < 2 && restam > 1) cabe = 0;
        if (feitas === 0 && cabe < 2) cabe = 0;
      }
      if (cabe <= 0) { if (noTopo()) cabe = 1; else { novaPagina(); continue; } } // linha mais alta que a página: sai assim mesmo, sem laço infinito
      for (const linha of it.linhas.slice(feitas, feitas + Math.min(cabe, restam))) {
        y -= it.alturaLinha;
        const primeira = linha === it.linhas[0];
        const recuo = primeira ? it.recuo : 0;
        desenharLinha(pg, linha, esq + it.margemEsq + recuo, y + (it.alturaLinha - it.tamanho) / 2 + it.tamanho * 0.22, { ...it, max: it.max - recuo });
      }
      feitas += Math.min(cabe, restam);
      if (feitas < total) novaPagina();
    }
    y -= it.depois;
  }

  // metadados: título e escritório, mais nada (nenhum dado pessoal além do que a pessoa pôs no título)
  pdf.setTitle(limpar(titulo).replace(/\?/g, ''));
  pdf.setAuthor(limpar(autor).replace(/\?/g, ''));
  pdf.setCreator('OpenJus');
  pdf.setProducer('OpenJus');
  pdf.setCreationDate(agora);
  pdf.setModificationDate(agora);
  const bytes = await pdf.save();
  const avisos = fora.size ? [`${fora.size === 1 ? 'Um caractere não existe' : `${fora.size} caracteres não existem`} na fonte do PDF e ${fora.size === 1 ? 'saiu' : 'saíram'} como "?": ${[...fora].slice(0, 12).join(' ')}`] : [];
  return { bytes, paginas: n, avisos };
}
