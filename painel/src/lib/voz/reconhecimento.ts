// Reconhecimento de voz DO NAVEGADOR (Web Speech API). O áudio é processado pelo serviço de voz do navegador (Google
// no Chrome, Apple no Safari), não pelo OpenJus: por isso a bolinha avisa antes do primeiro uso. Firefox não tem; lá a
// pessoa digita o comando.
interface Alternativa { transcript: string }
interface Resultado { isFinal: boolean; 0: Alternativa }
interface EventoResultado { resultIndex: number; results: { length: number; [i: number]: Resultado } }
interface Reconhecedor {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  onresult: ((e: EventoResultado) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type Construtor = new () => Reconhecedor;
const construtor = (): Construtor | null => {
  const w = window as unknown as { SpeechRecognition?: Construtor; webkitSpeechRecognition?: Construtor };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
};
export const vozDisponivel = () => typeof window !== 'undefined' && !!construtor();

const ERROS: Record<string, string> = {
  'not-allowed': 'O microfone está bloqueado para este site. Libere nas permissões do navegador (o cadeado ao lado do endereço).',
  'service-not-allowed': 'O reconhecimento de voz está desligado neste navegador.',
  'audio-capture': 'Não encontrei um microfone neste aparelho.',
  network: 'O reconhecimento de voz do navegador está sem conexão. Tente de novo ou digite.',
  'no-speech': 'Não ouvi nada. Aperte e fale de novo.',
  'language-not-supported': 'Este navegador não reconhece português.',
};

export interface Escuta { parar(): void; cancelar(): void }
/**
 * Ouve UMA frase. parcial(texto) a cada pedaço reconhecido; final(texto) quando a pessoa para de falar (ou parar());
 * erro(mensagem) se não deu. Depois de cancelar(), nenhum retorno é chamado.
 */
export function ouvir(aoParcial: (t: string) => void, aoFinal: (t: string) => void, aoErro: (m: string) => void): Escuta {
  const C = construtor();
  if (!C) { aoErro('Este navegador não tem reconhecimento de voz.'); return { parar() {}, cancelar() {} }; }
  const r = new C();
  r.lang = 'pt-BR'; r.continuous = false; r.interimResults = true; r.maxAlternatives = 1;
  let firme = '';
  let ultimo = '';
  let encerrado = false;
  let falhou = false;
  r.onresult = (e) => {
    if (encerrado) return;
    let provisorio = '';
    for (let i = e.resultIndex; i < e.results.length; i += 1) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) firme += t; else provisorio += t;
    }
    ultimo = `${firme}${provisorio}`.trim();
    aoParcial(ultimo);
  };
  r.onerror = (e) => {
    if (encerrado || e.error === 'aborted') return;
    falhou = true; encerrado = true;
    aoErro(ERROS[e.error] || 'O reconhecimento de voz falhou. Tente de novo ou digite.');
  };
  r.onend = () => {
    if (encerrado || falhou) return;
    encerrado = true;
    if (ultimo) aoFinal(ultimo); else aoErro(ERROS['no-speech']);
  };
  try { r.start(); } catch { encerrado = true; aoErro('Não consegui ligar o microfone. Tente de novo.'); }
  return {
    parar() { if (!encerrado) { try { r.stop(); } catch { /* já parou */ } } },
    cancelar() { encerrado = true; try { r.abort(); } catch { /* já parou */ } },
  };
}
