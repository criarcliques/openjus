// O que as Ferramentas de PDF precisam do navegador: desenhar páginas (PDF.js), recodificar imagens (canvas),
// ler o texto de cada página e, em PDF escaneado, passar o OCR (tesseract.js, com os arquivos em /ocr, os mesmos
// do leitor de CNIS). Nada daqui fala com a rede: o arquivo fica na aba de quem está usando.
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ErroPdf, type FonteImagem, type ImagemEntrada, type NivelCompressao, type PaginaImagem, type Progresso, type Recodificar } from './motor';
import type { ArquivoZip } from './zip';

const MAX_PIXELS = 24_000_000; // acima disso alguns navegadores devolvem canvas em branco

let carregando: Promise<typeof import('pdfjs-dist')> | null = null;
function pdfjs() {
  carregando ??= (async () => {
    const lib = await import('pdfjs-dist');
    const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    lib.GlobalWorkerOptions.workerSrc = workerUrl;
    return lib;
  })();
  return carregando;
}

/** Abre o PDF para desenhar e ler texto. Quem chama fecha com `doc.loadingTask.destroy()`. */
export async function abrirLeitura(bytes: Uint8Array, senha?: string): Promise<PDFDocumentProxy> {
  const lib = await pdfjs();
  try {
    return await lib.getDocument({ data: bytes.slice(), password: senha }).promise; // o PDF.js toma o buffer para si: vai uma cópia
  } catch (e) {
    const nome = (e as Error)?.name;
    if (nome === 'PasswordException') throw new ErroPdf(senha ? 'Senha incorreta.' : 'Este PDF tem senha. Tire a senha antes em "Remover senha".', senha ? 'senha_errada' : 'senha');
    throw new ErroPdf('Não consegui ler este PDF. O arquivo pode estar corrompido ou não ser um PDF.', 'invalido');
  }
}

/** Desenha a página `n` (a partir de 1). `larguraMax` em pixels ou `dpi`; `recorte` desenha só a parte de cima (0 a 1). */
export async function desenhar(doc: PDFDocumentProxy, n: number, o: { larguraMax?: number; dpi?: number; recorte?: number }): Promise<{ canvas: HTMLCanvasElement; larguraPt: number; alturaPt: number }> {
  const pagina = await doc.getPage(n);
  const base = pagina.getViewport({ scale: 1 });
  let escala = o.dpi ? o.dpi / 72 : (o.larguraMax || 160) / base.width;
  escala = Math.min(escala, Math.sqrt(MAX_PIXELS / (base.width * base.height)));
  const vp = pagina.getViewport({ scale: escala });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(vp.width));
  canvas.height = Math.max(1, Math.ceil(vp.height * (o.recorte ?? 1)));
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await pagina.render({ canvasContext: ctx, viewport: vp, canvas } as Parameters<typeof pagina.render>[0]).promise;
  pagina.cleanup();
  return { canvas, larguraPt: base.width, alturaPt: base.height };
}

const soltar = (canvas: HTMLCanvasElement) => { canvas.width = 0; canvas.height = 0; };
function canvasParaBytes(canvas: HTMLCanvasElement, tipo: 'image/jpeg' | 'image/png', qualidade?: number): Promise<Uint8Array> {
  return new Promise((ok, falha) => canvas.toBlob(async (b) => (b ? ok(new Uint8Array(await b.arrayBuffer())) : falha(new Error('O navegador não conseguiu gerar a imagem.'))), tipo, qualidade));
}

/** miniatura da página como data URL (para listas e grades) */
export async function miniatura(doc: PDFDocumentProxy, n: number, largura = 150): Promise<string> {
  const { canvas } = await desenhar(doc, n, { larguraMax: largura * Math.min(2, window.devicePixelRatio || 1) });
  const url = canvas.toDataURL('image/jpeg', 0.72);
  soltar(canvas);
  return url;
}

/** miniatura da primeira página de um arquivo avulso (abre e fecha o PDF) */
export async function miniaturaDoArquivo(bytes: Uint8Array, largura = 96): Promise<{ url: string; paginas: number }> {
  const doc = await abrirLeitura(bytes);
  try { return { url: await miniatura(doc, 1, largura), paginas: doc.numPages }; } finally { void doc.loadingTask.destroy(); }
}

// ---------------------------------------------------------------- imagens ----------------------------------------------------------------

function comLadoMax(largura: number, altura: number, ladoMax: number): [number, number] {
  const k = Math.min(1, ladoMax / Math.max(largura, altura));
  return [Math.max(1, Math.round(largura * k)), Math.max(1, Math.round(altura * k))];
}

/** Recodificador das imagens de dentro do PDF (ver comprimirImagens no motor). */
export const recodificarNoCanvas: Recodificar = async (fonte: FonteImagem, nivel: NivelCompressao) => {
  let origem: ImageBitmap;
  try {
    origem = 'jpeg' in fonte
      ? await createImageBitmap(new Blob([fonte.jpeg as BlobPart], { type: 'image/jpeg' }))
      : await createImageBitmap(new ImageData(fonte.rgba as ImageDataArray, fonte.largura, fonte.altura));
  } catch { return null; }
  const [w, h] = comLadoMax(origem.width, origem.height, nivel.ladoMax);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(origem, 0, 0, w, h);
  origem.close();
  const bytes = await canvasParaBytes(canvas, 'image/jpeg', nivel.qualidade);
  soltar(canvas);
  return { bytes, largura: w, altura: h };
};

/** Foto ou imagem escolhida pela pessoa → JPEG já na orientação certa (a foto do celular vem "deitada" no EXIF). */
export async function prepararImagem(arquivo: Blob, ladoMax = 2600, qualidade = 0.86): Promise<ImagemEntrada & { previa: string }> {
  let origem: ImageBitmap;
  try { origem = await createImageBitmap(arquivo, { imageOrientation: 'from-image' }); } catch { throw new ErroPdf('Não consegui abrir esta imagem. Use JPG, PNG ou WEBP.', 'invalido'); }
  const [w, h] = comLadoMax(origem.width, origem.height, ladoMax);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); // PNG transparente: fundo branco, como no papel
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(origem, 0, 0, w, h);
  origem.close();
  const jpeg = await canvasParaBytes(canvas, 'image/jpeg', qualidade);
  const [pw, ph] = comLadoMax(w, h, 160);
  const pequeno = document.createElement('canvas');
  pequeno.width = pw; pequeno.height = ph;
  (pequeno.getContext('2d') as CanvasRenderingContext2D).drawImage(canvas, 0, 0, pw, ph);
  const previa = pequeno.toDataURL('image/jpeg', 0.7);
  soltar(canvas); soltar(pequeno);
  return { jpeg, largura: w, altura: h, previa };
}

/** Cada página vira uma imagem JPEG (compressão máxima: o texto deixa de ser selecionável). */
export async function paginasComoJpeg(bytes: Uint8Array, dpi: number, qualidade: number, progresso?: Progresso): Promise<PaginaImagem[]> {
  const doc = await abrirLeitura(bytes);
  try {
    const paginas: PaginaImagem[] = [];
    for (let n = 1; n <= doc.numPages; n += 1) {
      progresso?.(n - 1, doc.numPages);
      const { canvas, larguraPt, alturaPt } = await desenhar(doc, n, { dpi });
      paginas.push({ jpeg: await canvasParaBytes(canvas, 'image/jpeg', qualidade), larguraPt, alturaPt });
      soltar(canvas);
    }
    progresso?.(doc.numPages, doc.numPages);
    return paginas;
  } finally { void doc.loadingTask.destroy(); }
}

/** PDF → uma imagem por página */
export async function pdfParaImagens(bytes: Uint8Array, nomeBase: string, o: { dpi: number; formato: 'jpg' | 'png' }, progresso?: Progresso): Promise<ArquivoZip[]> {
  const doc = await abrirLeitura(bytes);
  try {
    const casas = String(doc.numPages).length;
    const saida: ArquivoZip[] = [];
    for (let n = 1; n <= doc.numPages; n += 1) {
      progresso?.(n - 1, doc.numPages);
      const { canvas } = await desenhar(doc, n, { dpi: o.dpi });
      saida.push({ nome: `${nomeBase}-pagina-${String(n).padStart(casas, '0')}.${o.formato}`, bytes: await canvasParaBytes(canvas, o.formato === 'png' ? 'image/png' : 'image/jpeg', 0.9) });
      soltar(canvas);
    }
    progresso?.(doc.numPages, doc.numPages);
    return saida;
  } finally { void doc.loadingTask.destroy(); }
}

// ---------------------------------------------------------------- texto e OCR ----------------------------------------------------------------

async function textoDaPagina(doc: PDFDocumentProxy, n: number): Promise<string> {
  const pagina = await doc.getPage(n);
  const conteudo = await pagina.getTextContent();
  let s = '';
  for (const item of conteudo.items) if ('str' in item) s += item.str + (item.hasEOL ? '\n' : ' ');
  pagina.cleanup();
  return s.replace(/[ \t]+/g, ' ').trim();
}

export const MAX_PAGINAS_OCR = 120;
const TEXTO_MINIMO = 25; // menos que isso numa página: é imagem (escaneado)

export interface TextosDoPdf { textos: string[]; lidasPorOcr: number; semTexto: number }
/** Começo do texto de cada página. Página sem camada de texto passa pelo OCR (só a metade de cima, onde fica o
 *  título do documento: é o que basta para saber o tipo, e leva metade do tempo). */
export async function lerTextos(doc: PDFDocumentProxy, o: { maxPorPagina: number; ocr: boolean }, etapa: (texto: string, feito: number, total: number) => void): Promise<TextosDoPdf> {
  const total = doc.numPages;
  const textos: string[] = [];
  for (let n = 1; n <= total; n += 1) {
    etapa(`Lendo o texto da página ${n} de ${total}…`, n - 1, total);
    textos.push((await textoDaPagina(doc, n).catch(() => '')).slice(0, o.maxPorPagina));
  }
  const vazias = textos.map((t, i) => (t.length < TEXTO_MINIMO ? i : -1)).filter((i) => i >= 0);
  let lidasPorOcr = 0;
  if (o.ocr && vazias.length) {
    const alvo = vazias.slice(0, MAX_PAGINAS_OCR);
    etapa('Carregando o leitor de páginas escaneadas…', 0, alvo.length);
    const { createWorker } = await import('tesseract.js');
    const base = `${import.meta.env.BASE_URL}ocr`;
    const worker = await createWorker('por', 1, { workerPath: `${base}/worker.min.js`, corePath: base, langPath: base });
    try {
      for (const [k, i] of alvo.entries()) {
        etapa(`Lendo a página escaneada ${i + 1} (${k + 1} de ${alvo.length})…`, k, alvo.length);
        const { canvas } = await desenhar(doc, i + 1, { dpi: 130, recorte: 0.55 });
        const r = await worker.recognize(canvas);
        soltar(canvas);
        const lido = r.data.text.replace(/[ \t]+/g, ' ').trim();
        if (lido.length >= TEXTO_MINIMO) { textos[i] = lido.slice(0, o.maxPorPagina); lidasPorOcr += 1; }
      }
    } finally { await worker.terminate(); }
  }
  return { textos, lidasPorOcr, semTexto: textos.filter((t) => t.length < TEXTO_MINIMO).length };
}

// ---------------------------------------------------------------- entregar ----------------------------------------------------------------

export function baixar(nome: string, bytes: Uint8Array, tipo = 'application/pdf') {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: tipo }));
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export const lerArquivo = async (f: Blob) => new Uint8Array(await f.arrayBuffer());
export const ehPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
export const ehImagem = (f: File) => /^image\/(png|jpe?g|webp|bmp|gif)$/.test(f.type) || /\.(png|jpe?g|webp|bmp|gif)$/i.test(f.name);
