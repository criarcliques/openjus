// Transcrição local com Whisper (sem enviar o áudio para fora do servidor).
//
// Motor: sherpa-onnx (Apache-2.0), dependência opcional: npm install sherpa-onnx-node ogg-opus-decoder mpg123-decoder
// Modelo: baixado uma vez com "npm run whisper" (scripts/baixar-whisper.js) para WHISPER_PASTA (padrão api/.whisper-modelos).
//   WHISPER_MODELO=small (padrão): ~375 MB em disco, ~1,2 GB de memória enquanto transcreve, 2 núcleos levam perto de
//     2/3 da duração do áudio. É o menor que acertou valores em reais e datas no nosso teste em português.
//   base e tiny são mais rápidos e leves, mas erraram números (R$ 3.400 virou R$ 1.400): não use para atendimento.
//   medium acerta mais e pede o triplo de memória e de tempo.
// Uma transcrição por vez (fila); o processo do modelo é encerrado depois de WHISPER_OCIOSO_MS sem uso.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const PASTA_API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

export const MODELOS = ['tiny', 'base', 'small', 'medium'];
export const modeloLocal = () => (MODELOS.includes(process.env.WHISPER_MODELO) ? process.env.WHISPER_MODELO : 'small');
export const pastaModelos = () => path.resolve(PASTA_API, process.env.WHISPER_PASTA || '.whisper-modelos');
export const pastaDoModelo = (modelo = modeloLocal()) => path.join(pastaModelos(), `sherpa-onnx-whisper-${modelo}`);
const maxSegundos = () => Math.max(30, Number(process.env.WHISPER_MAX_SEGUNDOS) || 15 * 60);
const ociosoMs = () => Math.max(1000, Number(process.env.WHISPER_OCIOSO_MS) || 5 * 60 * 1000);
const threads = () => Math.max(1, Math.min(Number(process.env.WHISPER_THREADS) || 4, os.availableParallelism?.() || os.cpus().length));

function temBiblioteca() {
  try { require.resolve('sherpa-onnx-node'); return true; } catch { return false; }
}
function temModelo(modelo = modeloLocal()) {
  const p = pastaDoModelo(modelo);
  const tem = (n) => fs.existsSync(path.join(p, `${modelo}-${n}.int8.onnx`)) || fs.existsSync(path.join(p, `${modelo}-${n}.onnx`));
  return tem('encoder') && tem('decoder') && fs.existsSync(path.join(p, `${modelo}-tokens.txt`));
}

/** { pronto, modelo, falta: null | 'biblioteca' | 'modelo', instrucao } */
export function situacaoLocal() {
  const modelo = modeloLocal();
  if (!temBiblioteca()) return { pronto: false, modelo, falta: 'biblioteca', instrucao: 'No servidor, na pasta api: npm install sherpa-onnx-node ogg-opus-decoder mpg123-decoder && npm run whisper' };
  if (!temModelo(modelo)) return { pronto: false, modelo, falta: 'modelo', instrucao: 'No servidor, na pasta api: npm run whisper (baixa o modelo de transcrição uma vez)' };
  return { pronto: true, modelo, falta: null, instrucao: null };
}

let filho = null;
let seq = 0;
let fila = Promise.resolve();
let relogioOcioso = null;
const espera = new Map();

function encerrar() {
  if (relogioOcioso) clearTimeout(relogioOcioso);
  relogioOcioso = null;
  if (filho) { try { filho.kill(); } catch { /* já saiu */ } }
  filho = null;
}
export const _encerrarWhisper = encerrar;

function processo() {
  if (filho?.connected) return filho;
  filho = fork(path.join(PASTA_API, 'src', 'whisper-trabalhador.js'), [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  const este = filho;
  este.on('message', (m) => { const e = espera.get(m.id); if (e) { espera.delete(m.id); e(m); } });
  este.on('exit', () => {
    if (filho === este) filho = null;
    // o processo caiu no meio (falta de memória é o caso comum): quem esperava recebe o erro em vez de ficar pendurado
    for (const [id, e] of espera) { espera.delete(id); e({ id, erro: 'O motor de transcrição parou (falta de memória no servidor?). Tente de novo ou use um modelo menor.' }); }
  });
  return este;
}

/** Transcreve um arquivo de áudio do disco. Devolve { texto, segundos, motor } ou lança Error com mensagem para a tela. */
export function transcreverLocal(arquivo, { idioma = 'pt', prazoMs = 20 * 60 * 1000 } = {}) {
  const s = situacaoLocal();
  if (!s.pronto) return Promise.reject(Object.assign(new Error(`A transcrição local ainda não está instalada neste servidor. ${s.instrucao}`), { status: 503 }));
  const tarefa = fila.then(() => new Promise((ok, erro) => {
    if (relogioOcioso) clearTimeout(relogioOcioso);
    const id = ++seq;
    const p = processo();
    const prazo = setTimeout(() => { espera.delete(id); encerrar(); erro(new Error('A transcrição demorou demais e foi interrompida.')); }, prazoMs);
    espera.set(id, (m) => {
      clearTimeout(prazo);
      relogioOcioso = setTimeout(encerrar, ociosoMs());
      relogioOcioso.unref();
      if (m.erro) erro(new Error(m.erro)); else ok({ texto: m.texto, segundos: m.segundos, motor: `local:${s.modelo}` });
    });
    p.send({ id, arquivo, modelo: s.modelo, pasta: pastaDoModelo(s.modelo), idioma, threads: threads(), maxSegundos: maxSegundos() });
  }));
  fila = tarefa.catch(() => {});
  return tarefa;
}
