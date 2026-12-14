// Motor das Ferramentas de PDF. Tudo roda no navegador de quem usa: o arquivo não é enviado ao servidor.
// Este arquivo não toca em tela nem em canvas (o que precisa de canvas chega por função, ver leitor.ts), então
// também roda no Node para conferência. Biblioteca: @cantoo/pdf-lib (MIT), a pdf-lib com suporte a senha (AES-256).
import {
  PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, StandardFonts, degrees, rgb,
  type PDFFont, type PDFPage,
} from '@cantoo/pdf-lib';

export type CodigoErroPdf = 'senha' | 'senha_errada' | 'invalido' | 'intervalo' | 'vazio';
export class ErroPdf extends Error {
  codigo: CodigoErroPdf;
  constructor(mensagem: string, codigo: CodigoErroPdf) { super(mensagem); this.codigo = codigo; this.name = 'ErroPdf'; }
}
export type Progresso = (feito: number, total: number, etapa?: string) => void;

// ---------------------------------------------------------------- abrir e salvar ----------------------------------------------------------------

/** Abre o PDF. Sem `senha`, ainda tenta a senha vazia: é o caso do PDF que abre normalmente mas veio com restrição
 *  de impressão ou de cópia. Com senha de abertura, lança ErroPdf('senha'). */
export async function abrir(bytes: Uint8Array, senha?: string): Promise<PDFDocument> {
  const tentar = (s?: string) => PDFDocument.load(bytes, s === undefined ? {} : { password: s });
  const classificar = (e: unknown): ErroPdf => {
    const m = String((e as Error)?.message || '');
    if (/password incorrect/i.test(m)) return new ErroPdf('Senha incorreta.', 'senha_errada');
    if (/is encrypted|needs password/i.test(m)) return new ErroPdf('Este PDF tem senha.', 'senha');
    return new ErroPdf('Não consegui ler este PDF. O arquivo pode estar corrompido ou não ser um PDF.', 'invalido');
  };
  try { return await tentar(senha); } catch (e) {
    const erro = classificar(e);
    if (senha !== undefined || erro.codigo !== 'senha') throw erro;
  }
  try { return await tentar(''); } catch (e) {
    const erro = classificar(e);
    throw erro.codigo === 'invalido' ? erro : new ErroPdf('Este PDF tem senha. Tire a senha antes em "Remover senha".', 'senha');
  }
}

export const salvar = (doc: PDFDocument): Promise<Uint8Array> => doc.save({ useObjectStreams: true });

export async function contarPaginas(bytes: Uint8Array, senha?: string): Promise<number> {
  return (await abrir(bytes, senha)).getPageCount();
}

// ---------------------------------------------------------------- juntar e dividir ----------------------------------------------------------------

export async function juntar(arquivos: Uint8Array[], progresso?: Progresso): Promise<Uint8Array> {
  if (!arquivos.length) throw new ErroPdf('Escolha pelo menos um PDF.', 'vazio');
  const saida = await PDFDocument.create();
  for (const [i, bytes] of arquivos.entries()) {
    progresso?.(i, arquivos.length);
    const origem = await abrir(bytes);
    for (const p of await saida.copyPages(origem, origem.getPageIndices())) saida.addPage(p);
  }
  progresso?.(arquivos.length, arquivos.length);
  return salvar(saida);
}

/** "1-3, 5, 8-" → [[0,1,2],[4],[7..fim]]. Cada trecho separado por vírgula é um grupo. Lança ErroPdf('intervalo'). */
export function lerIntervalos(texto: string, total: number): number[][] {
  const grupos: number[][] = [];
  for (const parte of texto.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = parte.match(/^(\d+)\s*(?:(?:-|–|a|até)\s*(\d+)?)?$/i);
    if (!m) throw new ErroPdf(`Não entendi "${parte}". Use o formato 1-3, 5, 8-10.`, 'intervalo');
    const ini = Number(m[1]);
    const temTraco = /[-–a]/i.test(parte.slice(m[1].length));
    const fim = m[2] ? Number(m[2]) : temTraco ? total : ini;
    if (ini < 1 || fim < ini) throw new ErroPdf(`Intervalo inválido: "${parte}".`, 'intervalo');
    if (fim > total) throw new ErroPdf(`O PDF tem ${total} ${total === 1 ? 'página' : 'páginas'}; "${parte}" passa disso.`, 'intervalo');
    grupos.push(Array.from({ length: fim - ini + 1 }, (_, k) => ini - 1 + k));
  }
  if (!grupos.length) throw new ErroPdf('Informe as páginas. Exemplo: 1-3, 5, 8-10.', 'intervalo');
  return grupos;
}

export const gruposACada = (total: number, n: number): number[][] => {
  const passo = Math.max(1, Math.floor(n));
  return Array.from({ length: Math.ceil(total / passo) }, (_, g) => Array.from({ length: Math.min(passo, total - g * passo) }, (_, k) => g * passo + k));
};

export async function extrair(origem: PDFDocument, indices: number[]): Promise<Uint8Array> {
  const saida = await PDFDocument.create();
  for (const p of await saida.copyPages(origem, indices)) saida.addPage(p);
  return salvar(saida);
}

export async function dividir(bytes: Uint8Array, grupos: number[][], progresso?: Progresso): Promise<Uint8Array[]> {
  const origem = await abrir(bytes);
  const partes: Uint8Array[] = [];
  for (const [i, g] of grupos.entries()) { progresso?.(i, grupos.length); partes.push(await extrair(origem, g)); }
  progresso?.(grupos.length, grupos.length);
  return partes;
}

export interface ParteTamanho { bytes: Uint8Array; de: number; ate: number; /** uma página sozinha já passa do limite */ acima: boolean }

/** Divide em partes de até `maxBytes`, na ordem das páginas (para protocolar em sistema com limite por arquivo). */
export async function dividirPorTamanho(bytes: Uint8Array, maxBytes: number, progresso?: Progresso): Promise<ParteTamanho[]> {
  const origem = await abrir(bytes);
  const total = origem.getPageCount();
  const partes: ParteTamanho[] = [];
  let inicio = 0;
  let palpite = Math.max(1, Math.min(total, Math.floor(total * (maxBytes / Math.max(bytes.length, 1)) * 0.9)));
  const faixa = (de: number, n: number) => Array.from({ length: n }, (_, k) => de + k);
  while (inicio < total) {
    progresso?.(inicio, total);
    let n = Math.min(palpite, total - inicio);
    let feito = await extrair(origem, faixa(inicio, n));
    // passou: encolhe na proporção até caber (ou até sobrar uma página)
    while (feito.length > maxBytes && n > 1) {
      n = Math.max(1, Math.min(n - 1, Math.floor(n * (maxBytes / feito.length) * 0.95)));
      feito = await extrair(origem, faixa(inicio, n));
    }
    // sobrou espaço: tenta crescer (as páginas não pesam igual), no máximo 4 tentativas
    for (let t = 0; t < 4 && feito.length <= maxBytes && inicio + n < total; t += 1) {
      const media = feito.length / n;
      const mais = Math.min(total - inicio - n, Math.floor(((maxBytes - feito.length) / media) * 0.9));
      if (mais < 1) break;
      const maior = await extrair(origem, faixa(inicio, n + mais));
      if (maior.length > maxBytes) break;
      n += mais; feito = maior;
    }
    partes.push({ bytes: feito, de: inicio + 1, ate: inicio + n, acima: feito.length > maxBytes });
    inicio += n;
    palpite = n;
  }
  progresso?.(total, total);
  return partes;
}

// ---------------------------------------------------------------- senha ----------------------------------------------------------------

export interface OpcoesProtecao {
  senha: string;
  /** o que quem abre com a senha pode fazer */
  imprimir: boolean; copiar: boolean; editar: boolean;
}

/** Põe senha de abertura (AES-256). A senha de dono é sorteada: as restrições só saem refazendo o arquivo. */
export async function proteger(bytes: Uint8Array, o: OpcoesProtecao): Promise<Uint8Array> {
  if (!o.senha) throw new ErroPdf('Informe a senha.', 'vazio');
  const doc = await abrir(bytes);
  const sorteio = new Uint8Array(24);
  globalThis.crypto.getRandomValues(sorteio);
  doc.encrypt({
    userPassword: o.senha,
    ownerPassword: Array.from(sorteio, (b) => b.toString(16).padStart(2, '0')).join(''),
    permissions: {
      printing: o.imprimir ? 'highResolution' : undefined,
      copying: o.copiar, contentAccessibility: true,
      modifying: o.editar, annotating: o.editar, fillingForms: o.editar, documentAssembly: o.editar,
    },
  });
  return salvar(doc);
}

/** Devolve o mesmo PDF sem senha e sem restrições. `senha` undefined: só funciona se o PDF abrir sem senha. */
export async function removerSenha(bytes: Uint8Array, senha?: string): Promise<Uint8Array> {
  let doc: PDFDocument;
  try { doc = await PDFDocument.load(bytes, { password: senha ?? '' }); } catch (e) {
    const m = String((e as Error)?.message || '');
    if (/password incorrect|needs password/i.test(m)) throw new ErroPdf(senha ? 'Senha incorreta.' : 'Este PDF pede a senha para abrir.', senha ? 'senha_errada' : 'senha');
    throw new ErroPdf('Não consegui ler este PDF. O arquivo pode estar corrompido ou não ser um PDF.', 'invalido');
  }
  return salvar(doc);
}

/** true se o arquivo tem senha ou restrição (olha só o trailer; não precisa da senha) */
export async function temProtecao(bytes: Uint8Array): Promise<boolean> {
  try { await PDFDocument.load(bytes); return false; } catch (e) { return /is encrypted/i.test(String((e as Error)?.message || '')); }
}

// ---------------------------------------------------------------- comprimir ----------------------------------------------------------------

export interface NivelCompressao { /** qualidade do JPEG, 0 a 1 */ qualidade: number; /** maior lado da imagem, em pixels */ ladoMax: number }
export type FonteImagem = { jpeg: Uint8Array } | { rgba: Uint8ClampedArray; largura: number; altura: number };
/** Recebe a imagem de dentro do PDF e devolve um JPEG menor (ou null se não conseguir ler). Implementada com canvas em leitor.ts. */
export type Recodificar = (fonte: FonteImagem, nivel: NivelCompressao) => Promise<{ bytes: Uint8Array; largura: number; altura: number } | null>;

const N = (s: string) => PDFName.of(s);
const nomeDe = (o: unknown): string | null => (o instanceof PDFName ? o.decodeText() : null);
const numDe = (o: unknown): number | null => (o instanceof PDFNumber ? o.asNumber() : null);

function canaisDe(dict: PDFDict): number | null {
  const cs = dict.lookup(N('ColorSpace'));
  const direto = nomeDe(cs);
  if (direto) return direto === 'DeviceGray' ? 1 : direto === 'DeviceRGB' ? 3 : null;
  if (cs instanceof PDFArray && cs.size() >= 1) {
    const tipo = nomeDe(cs.lookup(0));
    if (tipo === 'CalGray') return 1;
    if (tipo === 'CalRGB') return 3;
    if (tipo === 'ICCBased' && cs.size() >= 2) {
      const perfil = cs.lookup(1);
      const n = perfil instanceof PDFRawStream ? numDe(perfil.dict.lookup(N('N'))) : null;
      return n === 1 || n === 3 ? n : null;
    }
  }
  return null;
}
function filtroDe(dict: PDFDict): string | null {
  const f = dict.lookup(N('Filter'));
  if (f instanceof PDFArray) return f.size() === 1 ? nomeDe(f.lookup(0)) : null;
  return nomeDe(f);
}

async function inflar(dados: Uint8Array): Promise<Uint8Array> {
  const fluxo = new Blob([dados as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}

/** desfaz os filtros de linha do PNG (predictor 10 a 15 do PDF): cada linha vem com 1 byte de filtro na frente */
export function desfiltrarPng(dados: Uint8Array, largura: number, altura: number, canais: number): Uint8Array | null {
  const passo = largura * canais;
  if (dados.length < altura * (passo + 1)) return null;
  const saida = new Uint8Array(altura * passo);
  for (let y = 0; y < altura; y += 1) {
    const filtro = dados[y * (passo + 1)];
    const ent = y * (passo + 1) + 1;
    const sai = y * passo;
    for (let x = 0; x < passo; x += 1) {
      const a = x >= canais ? saida[sai + x - canais] : 0;
      const b = y > 0 ? saida[sai - passo + x] : 0;
      const c = x >= canais && y > 0 ? saida[sai - passo + x - canais] : 0;
      let previsto = 0;
      if (filtro === 1) previsto = a;
      else if (filtro === 2) previsto = b;
      else if (filtro === 3) previsto = (a + b) >> 1;
      else if (filtro === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); previsto = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      else if (filtro !== 0) return null;
      saida[sai + x] = (dados[ent + x] + previsto) & 0xff;
    }
  }
  return saida;
}

function paraRgba(bruto: Uint8Array, largura: number, altura: number, canais: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(largura * altura * 4);
  for (let i = 0, j = 0; i < largura * altura; i += 1, j += 4) {
    if (canais === 1) { rgba[j] = rgba[j + 1] = rgba[j + 2] = bruto[i]; } else { rgba[j] = bruto[i * 3]; rgba[j + 1] = bruto[i * 3 + 1]; rgba[j + 2] = bruto[i * 3 + 2]; }
    rgba[j + 3] = 255;
  }
  return rgba;
}

const MIN_BYTES_IMAGEM = 24 * 1024; // imagem pequena (logo, carimbo) não compensa e perde nitidez
const MIN_LADO_SEM_PERDA = 500; // imagem sem perda menor que isso costuma ser desenho ou texto, não foto: fica como está

/** Reduz as imagens de dentro do PDF (fotos e páginas escaneadas), sem mexer no texto. Troca a imagem só quando
 *  a nova fica pelo menos 10% menor. Ficam de fora: máscaras, imagens de 1 bit, paleta, CMYK e com transparência por cor. */
export async function comprimirImagens(doc: PDFDocument, nivel: NivelCompressao, recodificar: Recodificar, progresso?: Progresso): Promise<{ imagens: number; trocadas: number }> {
  const alvos: Array<{ ref: Parameters<typeof doc.context.assign>[0]; stream: PDFRawStream; filtro: 'DCTDecode' | 'FlateDecode'; canais: number; largura: number; altura: number }> = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    if (nomeDe(d.lookup(N('Subtype'))) !== 'Image' || obj.contents.length < MIN_BYTES_IMAGEM) continue;
    if (d.has(N('ImageMask')) || d.has(N('Mask')) || d.has(N('Decode'))) continue;
    if (numDe(d.lookup(N('BitsPerComponent'))) !== 8) continue;
    const filtro = filtroDe(d);
    const canais = canaisDe(d);
    const largura = numDe(d.lookup(N('Width')));
    const altura = numDe(d.lookup(N('Height')));
    if (!canais || !largura || !altura || (filtro !== 'DCTDecode' && filtro !== 'FlateDecode')) continue;
    if (filtro === 'FlateDecode' && Math.min(largura, altura) < MIN_LADO_SEM_PERDA) continue;
    alvos.push({ ref, stream: obj, filtro, canais, largura, altura });
  }
  let trocadas = 0;
  for (const [i, alvo] of alvos.entries()) {
    progresso?.(i, alvos.length);
    try {
      let fonte: FonteImagem;
      if (alvo.filtro === 'DCTDecode') fonte = { jpeg: alvo.stream.contents };
      else {
        const parms = alvo.stream.dict.lookup(N('DecodeParms'));
        const preditor = parms instanceof PDFDict ? numDe(parms.lookup(N('Predictor'))) ?? 1 : 1;
        if (preditor !== 1 && preditor < 10) continue; // preditor TIFF: raro, fica como está
        const inflado = await inflar(alvo.stream.contents);
        const bruto = preditor >= 10 ? desfiltrarPng(inflado, alvo.largura, alvo.altura, alvo.canais) : inflado;
        if (!bruto || bruto.length < alvo.largura * alvo.altura * alvo.canais) continue;
        fonte = { rgba: paraRgba(bruto, alvo.largura, alvo.altura, alvo.canais), largura: alvo.largura, altura: alvo.altura };
      }
      const nova = await recodificar(fonte, nivel);
      if (!nova || nova.bytes.length > alvo.stream.contents.length * 0.9) continue;
      const dict = alvo.stream.dict.clone(doc.context);
      dict.set(N('Width'), PDFNumber.of(nova.largura));
      dict.set(N('Height'), PDFNumber.of(nova.altura));
      dict.set(N('ColorSpace'), N('DeviceRGB'));
      dict.set(N('BitsPerComponent'), PDFNumber.of(8));
      dict.set(N('Filter'), N('DCTDecode'));
      dict.delete(N('DecodeParms'));
      doc.context.assign(alvo.ref, PDFRawStream.of(dict, nova.bytes));
      trocadas += 1;
    } catch { /* imagem que não deu para ler fica como está */ }
  }
  progresso?.(alvos.length, alvos.length);
  return { imagens: alvos.length, trocadas };
}

export interface PaginaImagem { jpeg: Uint8Array; larguraPt: number; alturaPt: number }
/** PDF em que cada página é uma imagem (compressão máxima e "imagens para PDF") */
export async function montarDeImagens(paginas: PaginaImagem[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const p of paginas) {
    const img = await doc.embedJpg(p.jpeg);
    doc.addPage([p.larguraPt, p.alturaPt]).drawImage(img, { x: 0, y: 0, width: p.larguraPt, height: p.alturaPt });
  }
  return salvar(doc);
}

export const A4 = { largura: 595.28, altura: 841.89 };
export interface ImagemEntrada { jpeg: Uint8Array; largura: number; altura: number }
export async function imagensParaPdf(imagens: ImagemEntrada[], o: { pagina: 'a4' | 'ajustada'; margem: number }): Promise<Uint8Array> {
  if (!imagens.length) throw new ErroPdf('Escolha pelo menos uma imagem.', 'vazio');
  const doc = await PDFDocument.create();
  for (const im of imagens) {
    const img = await doc.embedJpg(im.jpeg);
    const deitada = im.largura > im.altura;
    if (o.pagina === 'ajustada') {
      const k = A4.altura / Math.max(im.largura, im.altura);
      doc.addPage([im.largura * k, im.altura * k]).drawImage(img, { x: 0, y: 0, width: im.largura * k, height: im.altura * k });
      continue;
    }
    const [pw, ph] = deitada ? [A4.altura, A4.largura] : [A4.largura, A4.altura];
    const k = Math.min((pw - 2 * o.margem) / im.largura, (ph - 2 * o.margem) / im.altura);
    const [w, h] = [im.largura * k, im.altura * k];
    doc.addPage([pw, ph]).drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  return salvar(doc);
}

// ---------------------------------------------------------------- capa e dossiê ----------------------------------------------------------------

export interface DadosCapa {
  escritorio?: string;
  /** linha pequena acima do título: "Dossiê do cliente", "Documentos para protocolo"... */
  tipo?: string;
  titulo: string;
  campos: Array<{ rotulo: string; valor: string }>;
  observacao?: string;
  data?: string;
  logo?: { bytes: Uint8Array; tipo: 'png' | 'jpg' } | null;
  indice?: Array<{ nome: string; pagina: number; paginas: number }>;
}

const TINTA = rgb(0.09, 0.1, 0.12);
const SUAVE = rgb(0.42, 0.44, 0.48);
const LINHA = rgb(0.86, 0.86, 0.84);
const AMBAR = rgb(0.96, 0.68, 0.16);
const MARGEM = 56;

/** As fontes padrão do PDF só têm os caracteres do WinAnsi: o que não existe nelas vira "?" (em vez de erro). */
function limpar(fonte: PDFFont, texto: string): string {
  const tem = new Set(fonte.getCharacterSet());
  let s = '';
  for (const ch of String(texto ?? '').replace(/[\t\r\n ]+/g, ' ').normalize('NFC')) {
    const cp = ch.codePointAt(0) as number;
    s += tem.has(cp) ? ch : cp < 32 ? '' : '?';
  }
  return s.trim();
}
function quebrar(fonte: PDFFont, texto: string, tamanho: number, largura: number, maxLinhas = 99): string[] {
  const linhas: string[] = [];
  let atual = '';
  for (const palavra of limpar(fonte, texto).split(' ').filter(Boolean)) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (fonte.widthOfTextAtSize(tentativa, tamanho) <= largura || !atual) atual = tentativa; else { linhas.push(atual); atual = palavra; }
  }
  if (atual) linhas.push(atual);
  if (linhas.length > maxLinhas) { linhas.length = maxLinhas; linhas[maxLinhas - 1] = encurtar(fonte, `${linhas[maxLinhas - 1]}…`, tamanho, largura); }
  return linhas.map((l) => encurtar(fonte, l, tamanho, largura));
}
function encurtar(fonte: PDFFont, texto: string, tamanho: number, largura: number): string {
  if (fonte.widthOfTextAtSize(texto, tamanho) <= largura) return texto;
  let s = texto.replace(/…$/, '');
  while (s.length > 1 && fonte.widthOfTextAtSize(`${s}…`, tamanho) > largura) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

/** Capa em A4 (uma página; o índice continua em outra se não couber). */
export async function gerarCapa(d: DadosCapa): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const negrito = await doc.embedFont(StandardFonts.HelveticaBold);
  const util = A4.largura - 2 * MARGEM;
  const escritorio = limpar(negrito, d.escritorio || '');
  const data = limpar(normal, d.data || '');
  const rodape = (pagina: PDFPage) => {
    pagina.drawLine({ start: { x: MARGEM, y: 52 }, end: { x: A4.largura - MARGEM, y: 52 }, thickness: 0.6, color: LINHA });
    if (escritorio) pagina.drawText(encurtar(normal, escritorio, 8.5, util - 120), { x: MARGEM, y: 38, size: 8.5, font: normal, color: SUAVE });
    if (data) pagina.drawText(data, { x: A4.largura - MARGEM - normal.widthOfTextAtSize(data, 8.5), y: 38, size: 8.5, font: normal, color: SUAVE });
  };

  let pagina = doc.addPage([A4.largura, A4.altura]);
  let y = A4.altura - MARGEM;

  // cabeçalho: logo (ou o nome do escritório) à esquerda
  let desenhouLogo = false;
  if (d.logo) {
    try {
      const img = d.logo.tipo === 'png' ? await doc.embedPng(d.logo.bytes) : await doc.embedJpg(d.logo.bytes);
      const k = Math.min(190 / img.width, 46 / img.height, 1);
      pagina.drawImage(img, { x: MARGEM, y: y - img.height * k, width: img.width * k, height: img.height * k });
      desenhouLogo = true;
    } catch { /* logo ilegível: fica o nome */ }
  }
  if (!desenhouLogo && escritorio) pagina.drawText(encurtar(negrito, escritorio, 13, util), { x: MARGEM, y: y - 14, size: 13, font: negrito, color: TINTA });
  y -= 46 + 74;

  // título
  pagina.drawRectangle({ x: MARGEM, y, width: 44, height: 3.5, color: AMBAR });
  y -= 30;
  const tipo = limpar(normal, d.tipo || '').toUpperCase();
  if (tipo) { pagina.drawText(encurtar(normal, tipo, 9.5, util), { x: MARGEM, y, size: 9.5, font: normal, color: SUAVE }); y -= 34; } else y -= 8;
  for (const linha of quebrar(negrito, d.titulo || 'Documentos', 29, util, 3)) { pagina.drawText(linha, { x: MARGEM, y, size: 29, font: negrito, color: TINTA }); y -= 35; }
  y -= 22;

  // campos em duas colunas
  const campos = d.campos.map((c) => ({ rotulo: limpar(normal, c.rotulo).toUpperCase(), valor: limpar(normal, c.valor) })).filter((c) => c.rotulo && c.valor);
  const coluna = (util - 24) / 2;
  for (let i = 0; i < campos.length; i += 2) {
    const par = campos.slice(i, i + 2).map((c) => ({ ...c, linhas: quebrar(normal, c.valor, 12, coluna, 2) }));
    par.forEach((c, k) => {
      const x = MARGEM + k * (coluna + 24);
      pagina.drawText(encurtar(normal, c.rotulo, 8, coluna), { x, y, size: 8, font: normal, color: SUAVE });
      c.linhas.forEach((l, n) => pagina.drawText(l, { x, y: y - 16 - n * 15, size: 12, font: normal, color: TINTA }));
    });
    y -= 26 + Math.max(...par.map((c) => c.linhas.length)) * 15;
  }
  if (d.observacao?.trim()) {
    y -= 4;
    for (const l of quebrar(normal, d.observacao, 10.5, util, 5)) { pagina.drawText(l, { x: MARGEM, y, size: 10.5, font: normal, color: SUAVE }); y -= 15; }
  }

  // índice
  const itens = d.indice || [];
  if (itens.length) {
    const cabecalho = (texto: string) => {
      pagina.drawText(texto, { x: MARGEM, y, size: 11, font: negrito, color: TINTA });
      y -= 9;
      pagina.drawLine({ start: { x: MARGEM, y }, end: { x: A4.largura - MARGEM, y }, thickness: 0.8, color: TINTA });
      y -= 19;
    };
    y -= 22;
    if (y < 150) { rodape(pagina); pagina = doc.addPage([A4.largura, A4.altura]); y = A4.altura - MARGEM - 12; }
    cabecalho('Índice de documentos');
    itens.forEach((item, i) => {
      if (y < 70) { rodape(pagina); pagina = doc.addPage([A4.largura, A4.altura]); y = A4.altura - MARGEM - 12; cabecalho('Índice de documentos (continuação)'); }
      const fim = item.pagina + item.paginas - 1;
      const pag = item.paginas > 1 ? `p. ${item.pagina} a ${fim}` : `p. ${item.pagina}`;
      const larguraPag = normal.widthOfTextAtSize(pag, 10.5);
      pagina.drawText(String(i + 1).padStart(2, '0'), { x: MARGEM, y, size: 10.5, font: normal, color: SUAVE });
      pagina.drawText(encurtar(normal, limpar(normal, item.nome), 10.5, util - 30 - larguraPag - 16), { x: MARGEM + 30, y, size: 10.5, font: normal, color: TINTA });
      pagina.drawText(pag, { x: A4.largura - MARGEM - larguraPag, y, size: 10.5, font: normal, color: SUAVE });
      y -= 7;
      pagina.drawLine({ start: { x: MARGEM, y }, end: { x: A4.largura - MARGEM, y }, thickness: 0.4, color: LINHA });
      y -= 15;
    });
  }
  rodape(pagina);
  return salvar(doc);
}

/** "Pág. 3 de 40" no canto de baixo, à direita, respeitando a rotação da página. `de`: índice da primeira página a numerar. */
export async function numerarPaginas(doc: PDFDocument, de = 0): Promise<void> {
  const fonte = await doc.embedFont(StandardFonts.Helvetica);
  const total = doc.getPageCount();
  const tam = 8;
  const m = 22;
  doc.getPages().forEach((pagina, i) => {
    if (i < de) return;
    const texto = `Pág. ${i + 1} de ${total}`;
    const tw = fonte.widthOfTextAtSize(texto, tam);
    const caixa = pagina.getCropBox();
    const { x: x0, y: y0, width: w, height: h } = caixa;
    const giro = ((pagina.getRotation().angle % 360) + 360) % 360;
    // canto inferior direito COMO A PÁGINA É VISTA, convertido para as coordenadas da página sem giro
    const pos = giro === 90 ? { x: x0 + w - m, y: y0 + h - m - tw } : giro === 180 ? { x: x0 + m + tw, y: y0 + h - m }
      : giro === 270 ? { x: x0 + m, y: y0 + m + tw } : { x: x0 + w - m - tw, y: y0 + m };
    pagina.drawText(texto, { ...pos, size: tam, font: fonte, color: SUAVE, rotate: degrees(giro) });
  });
}

export interface ArquivoPdf { nome: string; bytes: Uint8Array }
/** Capa (com índice das peças) seguida dos PDFs, num arquivo só. Sem arquivos, devolve só a capa. */
export async function montarDossie(dados: DadosCapa, arquivos: ArquivoPdf[], o: { indice: boolean; numerar: boolean }, progresso?: Progresso): Promise<{ bytes: Uint8Array; paginasDaCapa: number; paginas: number }> {
  const docs: PDFDocument[] = [];
  for (const [i, a] of arquivos.entries()) { progresso?.(i, arquivos.length + 1); docs.push(await abrir(a.bytes)); }
  const titulo = (nome: string) => nome.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim() || 'Documento';
  // o índice mostra a página de cada peça no arquivo final, que depende de quantas páginas a própria capa ocupa
  let paginasDaCapa = 1;
  let capa: PDFDocument | null = null;
  for (let volta = 0; volta < 3; volta += 1) {
    let proxima = paginasDaCapa + 1;
    const indice = o.indice && docs.length ? docs.map((doc, i) => { const item = { nome: titulo(arquivos[i].nome), pagina: proxima, paginas: doc.getPageCount() }; proxima += item.paginas; return item; }) : undefined;
    capa = await PDFDocument.load(await gerarCapa({ ...dados, indice }));
    if (capa.getPageCount() === paginasDaCapa) break;
    paginasDaCapa = capa.getPageCount();
  }
  const saida = await PDFDocument.create();
  for (const origem of [capa as PDFDocument, ...docs]) for (const p of await saida.copyPages(origem, origem.getPageIndices())) saida.addPage(p);
  if (o.numerar && docs.length) await numerarPaginas(saida, paginasDaCapa);
  progresso?.(arquivos.length + 1, arquivos.length + 1);
  return { bytes: await salvar(saida), paginasDaCapa, paginas: saida.getPageCount() };
}

// ---------------------------------------------------------------- miudezas ----------------------------------------------------------------

export function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}
/** "contrato.pdf" + "comprimido" → "contrato-comprimido.pdf" */
export const comSufixo = (nome: string, sufixo: string, ext = 'pdf') => `${(nome.replace(/\.[a-z0-9]{2,5}$/i, '') || 'arquivo')}-${sufixo}.${ext}`;
