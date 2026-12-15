// POST /api/ia/chat: a conversa com o OpenJus IA, em fluxo (Server-Sent Events). Fica FORA do comConta global do
// server.js: a resposta pode levar minutos e não pode segurar uma conexão do banco esse tempo todo (src/ia/chat.js
// abre blocos curtos). Eventos: inicio, titulo, ferramenta_inicio, ferramenta_fim, habilidade, texto, uso, fim, erro.
import { cabecalhosSeguranca, enviar } from '../http.js';
import { excedeu } from '../auth.js';
import { executarTurno, MAX_PERGUNTA } from './chat.js';

const emAndamento = new Set(); // uma resposta por pessoa de cada vez
let fetchDaIa; // os testes trocam a rede por uma IA de mentira
export function _definirFetchDaIa(fn) { fetchDaIa = fn; }

/** → true se a rota era esta (e a resposta já foi enviada). */
export async function rotasStream(req, res, caminho, corpo, u, ctxProcessos) {
  if (caminho !== '/api/ia/chat' || req.method !== 'POST') return false;
  const texto = typeof corpo?.texto === 'string' ? corpo.texto.trim() : '';
  if (!texto) { enviar(res, 400, { erro: 'Escreva a pergunta.' }); return true; }
  if (texto.length > MAX_PERGUNTA) { enviar(res, 400, { erro: `A pergunta passou de ${MAX_PERGUNTA} caracteres. Encurte ou divida em partes.` }); return true; }
  const conversaId = corpo.conversa_id === undefined || corpo.conversa_id === null ? null : Number(corpo.conversa_id);
  if (conversaId !== null && (!Number.isInteger(conversaId) || conversaId <= 0)) { enviar(res, 400, { erro: 'Conversa inválida.' }); return true; }
  if (excedeu(`ia:${u.id}`, 20, 1)) { enviar(res, 429, { erro: 'Muitas perguntas em pouco tempo. Espere um minuto.' }); return true; }
  const chave = `${u.conta_id}:${u.id}`;
  if (emAndamento.has(chave)) { enviar(res, 409, { erro: 'Ainda estou respondendo a pergunta anterior. Espere terminar ou clique em parar.' }); return true; }
  emAndamento.add(chave);

  res.writeHead(200, { ...cabecalhosSeguranca(), 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  const parada = new AbortController();
  const aoFechar = () => { if (!res.writableEnded) parada.abort(); }; // a pessoa clicou em parar ou fechou a tela
  res.on('close', aoFechar);
  const emitir = (evento, dados) => { if (!res.writableEnded && !res.destroyed) res.write(`event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`); };
  const ping = setInterval(() => { if (!res.writableEnded && !res.destroyed) res.write(': ping\n\n'); }, 15000);
  try {
    await executarTurno({ u, ctxProcessos, conversaId, texto, emitir, sinal: parada.signal, fetchFn: fetchDaIa });
  } finally {
    clearInterval(ping);
    emAndamento.delete(chave);
    res.off('close', aoFechar);
    if (!res.writableEnded) res.end();
  }
  return true;
}
