// Leitura do extrato do CNIS. PDF do Meu INSS tem camada de texto: vai para a API, que lê e devolve os vínculos.
// PDF escaneado ou foto do extrato não tem texto: o OCR roda aqui no navegador (tesseract.js, com os arquivos em
// /ocr) e só o texto lido vai para a API. Em nenhum caso o arquivo é guardado.
import { api } from './api';

export interface AlertaCnis { seq: number | null; nivel: 'info' | 'atencao' | 'bloqueia'; texto: string }
export interface LeituraCnis {
  origem: 'pdf' | 'ocr';
  segurado: { nome: string | null; cpf: string | null; nit: string | null; data_nascimento: string | null; nome_mae: string | null };
  periodos: Array<{ inicio: string; fim: string | null; tipo: string; descricao: string; seq: number }>;
  alertas: AlertaCnis[];
  /** salários de contribuição por competência (AAAA-MM), já somados os vínculos do mesmo mês */
  salarios?: Array<{ competencia: string; valor_centavos: number }>;
  resumo: { vinculos: number; beneficios: number; periodos: number; competencias: number };
  aviso: string;
}
type Resposta = LeituraCnis | { sem_texto: true };

const MAX = 5 * 1024 * 1024;
const MAX_PAGINAS_OCR = 30;

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** páginas do PDF desenhadas em canvas, para o OCR */
async function paginasComoImagem(bytes: Uint8Array, etapa: (t: string) => void): Promise<HTMLCanvasElement[]> {
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const out: HTMLCanvasElement[] = [];
  const total = Math.min(doc.numPages, MAX_PAGINAS_OCR);
  for (let i = 1; i <= total; i += 1) {
    etapa(`Preparando a página ${i} de ${total}…`);
    const pagina = await doc.getPage(i);
    const vp = pagina.getViewport({ scale: 2.2 }); // letra pequena de extrato precisa de resolução para o OCR
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
    await pagina.render({ canvasContext: canvas.getContext('2d') as CanvasRenderingContext2D, viewport: vp, canvas } as Parameters<typeof pagina.render>[0]).promise;
    out.push(canvas);
  }
  return out;
}

async function ocr(imagens: Array<HTMLCanvasElement | File>, etapa: (t: string) => void): Promise<string> {
  etapa('Carregando o leitor de imagens…');
  const { createWorker } = await import('tesseract.js');
  const base = `${import.meta.env.BASE_URL}ocr`;
  const worker = await createWorker('por', 1, { workerPath: `${base}/worker.min.js`, corePath: base, langPath: base });
  try {
    const textos: string[] = [];
    for (const [i, img] of imagens.entries()) {
      etapa(`Lendo a página ${i + 1} de ${imagens.length}…`);
      const r = await worker.recognize(img);
      textos.push(r.data.text);
    }
    return textos.join('\n');
  } finally { await worker.terminate(); }
}

/** Lê um PDF ou uma imagem do extrato. `etapa` recebe o que está acontecendo, para a tela mostrar. */
export async function lerArquivoCnis(arquivo: File, etapa: (t: string) => void): Promise<LeituraCnis> {
  if (arquivo.size > MAX) throw new Error('O arquivo passa de 5 MB.');
  const ehPdf = arquivo.type === 'application/pdf' || /\.pdf$/i.test(arquivo.name);
  const ehImagem = /^image\/(png|jpe?g|webp)$/.test(arquivo.type) || /\.(png|jpe?g|webp)$/i.test(arquivo.name);
  if (!ehPdf && !ehImagem) throw new Error('Envie o extrato em PDF ou uma imagem (JPG ou PNG).');
  const ler = (body: { pdf_base64: string } | { texto: string }) => api<Resposta>('/api/calculos/cnis/ler', { method: 'POST', body });
  if (ehPdf) {
    etapa('Lendo o PDF…');
    const bytes = new Uint8Array(await arquivo.arrayBuffer());
    const r = await ler({ pdf_base64: base64(bytes) });
    if (!('sem_texto' in r)) return r;
    // escaneado: OCR no navegador
    const texto = await ocr(await paginasComoImagem(bytes, etapa), etapa);
    etapa('Organizando os vínculos…');
    const r2 = await ler({ texto });
    if ('sem_texto' in r2) throw new Error('Não consegui ler o texto do arquivo.');
    return r2;
  }
  const texto = await ocr([arquivo], etapa);
  etapa('Organizando os vínculos…');
  const r = await ler({ texto });
  if ('sem_texto' in r) throw new Error('Não consegui ler o texto da imagem.');
  return r;
}
