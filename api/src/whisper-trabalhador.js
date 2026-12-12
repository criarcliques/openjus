// Processo à parte que transcreve áudio com o Whisper local (sherpa-onnx). Fica fora do processo da API porque o modelo
// ocupa memória (o "small" usa perto de 1,2 GB enquanto trabalha) e a transcrição ocupa a CPU por dezenas de segundos:
// aqui, a API continua respondendo, e o processo é encerrado quando fica ocioso (src/whisper-local.js), devolvendo a memória.
//
// Mensagens (IPC): recebe { id, arquivo, modelo, pasta, idioma, threads }; responde { id, texto, segundos } ou { id, erro }.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { decodificar, cortarEmTrechos, ErroAudio } from './audio-pcm.js';

const require = createRequire(import.meta.url);
let sherpa = null;
const reconhecedores = new Map();

function reconhecedor({ pasta, modelo, idioma, threads }) {
  const chave = `${pasta}|${modelo}|${idioma}|${threads}`;
  if (reconhecedores.has(chave)) return reconhecedores.get(chave);
  sherpa ||= require('sherpa-onnx-node');
  const arq = (nome) => {
    const leve = path.join(pasta, `${modelo}-${nome}.int8.onnx`);
    return fs.existsSync(leve) ? leve : path.join(pasta, `${modelo}-${nome}.onnx`);
  };
  const r = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { whisper: { encoder: arq('encoder'), decoder: arq('decoder'), language: idioma, task: 'transcribe' }, tokens: path.join(pasta, `${modelo}-tokens.txt`), numThreads: threads, provider: 'cpu' },
  });
  reconhecedores.set(chave, r);
  return r;
}

async function transcrever(pedido) {
  const { amostras, taxa } = await decodificar(fs.readFileSync(pedido.arquivo));
  const segundos = amostras.length / taxa;
  if (segundos > pedido.maxSegundos) throw new ErroAudio(`Áudio de ${Math.round(segundos / 60)} minutos: a transcrição local vai até ${Math.round(pedido.maxSegundos / 60)} minutos.`);
  const r = reconhecedor(pedido);
  const partes = [];
  for (const trecho of cortarEmTrechos(amostras, taxa)) {
    const fluxo = r.createStream();
    // cópia: o addon lê o ArrayBuffer inteiro da amostra, e o trecho é uma janela do áudio completo
    fluxo.acceptWaveform({ samples: Float32Array.from(trecho), sampleRate: taxa });
    r.decode(fluxo);
    const t = String(r.getResult(fluxo)?.text || '').trim();
    if (t) partes.push(t);
  }
  return { texto: partes.join(' ').replace(/\s+/g, ' ').trim(), segundos: Math.round(segundos) };
}

process.on('message', (pedido) => {
  transcrever(pedido)
    .then((r) => process.send({ id: pedido.id, ...r }))
    .catch((e) => process.send({ id: pedido.id, erro: e instanceof ErroAudio ? e.message : `Falha na transcrição local: ${String(e.message || e).slice(0, 200)}` }));
});
process.on('disconnect', () => process.exit(0));
