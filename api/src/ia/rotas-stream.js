// POST /api/ia/chat: a conversa com o OpenJus IA, em fluxo (Server-Sent Events). Fica FORA do comConta global do
// server.js: a resposta pode levar minutos e não pode segurar uma conexão do banco esse tempo todo (src/ia/chat.js
// abre blocos curtos). Eventos: inicio, titulo, ferramenta_inicio, ferramenta_fim, habilidade, proposta, texto, uso,
// fim, erro.
import { cabecalhosSeguranca, enviar } from '../http.js';
import { excedeu } from '../auth.js';
import { executarTurno, MAX_PERGUNTA } from './chat.js';

const ID_MAX = 2147483647; // integer do Postgres
const PING_MS = 15000;
const maxPorEscritorio = () => Number(process.env.IA_SIMULTANEAS_POR_ESCRITORIO) || 6;

// Respostas em andamento NESTE processo: uma por pessoa e um teto por escritório (cada resposta ocupa a IA por até
// minutos). Com mais de uma réplica da API, cada réplica conta as suas.
const porPessoa = new Set();
const porEscritorio = new Map();
const ocupar = (u) => { porPessoa.add(`${u.conta_id}:${u.id}`); porEscritorio.set(u.conta_id, (porEscritorio.get(u.conta_id) || 0) + 1); };
const liberar = (u) => {
  porPessoa.delete(`${u.conta_id}:${u.id}`);
  const n = (porEscritorio.get(u.conta_id) || 1) - 1;
  if (n > 0) porEscritorio.set(u.conta_id, n); else porEscritorio.delete(u.conta_id);
};
export const _respostasEmAndamento = () => ({ pessoas: porPessoa.size, escritorios: porEscritorio.size });

let fetchDaIa; // os testes trocam a rede por uma IA de mentira
export function _definirFetchDaIa(fn) { fetchDaIa = fn; }

/** Confere o pedido. → { texto, conversaId } ou { status, erro } */
function lerPedido(corpo) {
  const texto = typeof corpo?.texto === 'string' ? corpo.texto.trim() : '';
  if (!texto) return { status: 400, erro: 'Escreva a pergunta.' };
  if (texto.length > MAX_PERGUNTA) return { status: 400, erro: `A pergunta passou de ${MAX_PERGUNTA} caracteres. Encurte ou divida em partes.` };
  const bruto = corpo.conversa_id;
  if (bruto === undefined || bruto === null) return { texto, conversaId: null };
  if (!Number.isInteger(bruto) || bruto <= 0 || bruto > ID_MAX) return { status: 400, erro: 'Conversa inválida.' };
  return { texto, conversaId: bruto };
}

/** → true se a rota era esta (e a resposta já foi enviada). */
export async function rotasStream(req, res, caminho, corpo, u, ctxProcessos) {
  if (caminho !== '/api/ia/chat' || req.method !== 'POST') return false;
  const recusar = (status, erro) => { enviar(res, status, { erro }); return true; };
  const pedido = lerPedido(corpo);
  if (pedido.erro) return recusar(pedido.status, pedido.erro);
  if (excedeu(`ia:${u.conta_id}:${u.id}`, 20, 1)) return recusar(429, 'Muitas perguntas em pouco tempo. Espere um minuto.');
  if (porPessoa.has(`${u.conta_id}:${u.id}`)) return recusar(409, 'Ainda estou respondendo a pergunta anterior. Espere terminar ou clique em parar.');
  if ((porEscritorio.get(u.conta_id) || 0) >= maxPorEscritorio()) return recusar(429, 'Muita gente do escritório está usando a IA agora. Tente de novo em instantes.');

  ocupar(u);
  const parada = new AbortController();
  const aberta = () => !res.writableEnded && !res.destroyed;
  const aoFechar = () => { if (!res.writableEnded) parada.abort(); }; // a pessoa clicou em parar ou fechou a tela
  let ping = null;
  try {
    res.writeHead(200, { ...cabecalhosSeguranca(), 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.on('close', aoFechar);
    ping = setInterval(() => { if (aberta()) res.write(': ping\n\n'); }, PING_MS);
    const emitir = (evento, dados) => { if (aberta()) res.write(`event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`); };
    await executarTurno({ u, ctxProcessos, conversaId: pedido.conversaId, texto: pedido.texto, emitir, sinal: parada.signal, fetchFn: fetchDaIa });
  } finally {
    // aconteça o que acontecer, a vaga é devolvida: sem isto, um erro aqui deixaria a pessoa travada até reiniciar o servidor
    if (ping) clearInterval(ping);
    liberar(u);
    res.off('close', aoFechar);
    if (!res.writableEnded) res.end();
  }
  return true;
}
