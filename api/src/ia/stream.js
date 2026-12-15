// Leitores de resposta em fluxo dos provedores de IA: SSE (Claude, OpenAI, Gemini) e NDJSON (Ollama).
export class ErroIa extends Error {
  constructor(codigo, mensagem) { super(mensagem || codigo); this.codigo = codigo; }
}
const LIMITE_BLOCO = 1024 * 1024;

/** Eventos SSE da resposta: { evento, dados } (dados ainda em texto). */
export async function* lerSse(resposta, sinal) {
  const dec = new TextDecoder('utf-8');
  let resto = '';
  for await (const pedaco of resposta.body) {
    if (sinal?.aborted) return;
    resto += dec.decode(pedaco, { stream: true });
    if (resto.length > LIMITE_BLOCO) throw new ErroIa('resposta_grande', 'A IA devolveu um bloco grande demais.');
    let i;
    while ((i = resto.search(/\r?\n\r?\n/)) >= 0) {
      const bloco = resto.slice(0, i);
      resto = resto.slice(i).replace(/^\r?\n\r?\n/, '');
      const dados = bloco.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
      const evento = (bloco.match(/^event:\s*(.+)$/m) || [])[1] || null;
      if (dados && dados !== '[DONE]') yield { evento, dados };
    }
  }
}

/** Uma linha JSON por pedaço (Ollama). Linha vazia ou quebrada é ignorada. */
export async function* lerNdjson(resposta, sinal) {
  const dec = new TextDecoder('utf-8');
  let resto = '';
  const ler = (linha) => { try { return JSON.parse(linha); } catch { return null; } };
  for await (const pedaco of resposta.body) {
    if (sinal?.aborted) return;
    resto += dec.decode(pedaco, { stream: true });
    if (resto.length > LIMITE_BLOCO) throw new ErroIa('resposta_grande', 'A IA devolveu um bloco grande demais.');
    let i;
    while ((i = resto.indexOf('\n')) >= 0) {
      const linha = resto.slice(0, i).trim();
      resto = resto.slice(i + 1);
      const j = linha ? ler(linha) : null;
      if (j) yield j;
    }
  }
  const j = resto.trim() ? ler(resto.trim()) : null;
  if (j) yield j;
}
