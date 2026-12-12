// Baixa o modelo do Whisper para a transcrição local (src/whisper-local.js). Roda uma vez: npm run whisper [modelo]
// Origem: pacotes publicados pelo projeto sherpa-onnx no GitHub (modelos da OpenAI convertidos para ONNX, licença MIT).
// Só ficam os arquivos quantizados (int8), que são os usados: o "small" ocupa ~375 MB.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { MODELOS, modeloLocal, pastaModelos, pastaDoModelo } from '../src/whisper-local.js';

const modelo = process.argv[2] || modeloLocal();
if (!MODELOS.includes(modelo)) { console.error(`Modelo desconhecido: ${modelo}. Use um de: ${MODELOS.join(', ')}.`); process.exit(1); }
const destino = pastaDoModelo(modelo);
if (fs.existsSync(path.join(destino, `${modelo}-tokens.txt`)) && fs.existsSync(path.join(destino, `${modelo}-encoder.int8.onnx`))) {
  console.log(`O modelo "${modelo}" já está em ${destino}.`);
  process.exit(0);
}
fs.mkdirSync(pastaModelos(), { recursive: true });
const url = process.env.WHISPER_URL || `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-${modelo}.tar.bz2`;
const pacote = path.join(pastaModelos(), `whisper-${modelo}.tar.bz2`);

console.log(`Baixando o modelo "${modelo}" de ${url} ...`);
const r = await fetch(url, { redirect: 'follow' });
if (!r.ok || !r.body) { console.error(`Não foi possível baixar (HTTP ${r.status}).`); process.exit(1); }
const total = Number(r.headers.get('content-length')) || 0;
const saida = fs.createWriteStream(pacote);
let recebido = 0;
let ultimo = 0;
for await (const parte of r.body) {
  recebido += parte.length;
  if (!saida.write(parte)) await new Promise((ok) => saida.once('drain', ok));
  if (recebido - ultimo > 50 * 1024 * 1024) { ultimo = recebido; console.log(`  ${Math.round(recebido / 1048576)} MB${total ? ` de ${Math.round(total / 1048576)} MB` : ''}`); }
}
await new Promise((ok) => saida.end(ok));

console.log('Extraindo...');
const tar = spawnSync('tar', ['-xjf', pacote, '-C', pastaModelos()], { stdio: 'inherit' });
fs.rmSync(pacote, { force: true });
if (tar.status !== 0) { console.error('Não foi possível extrair: o comando "tar" (com bzip2) precisa estar instalado.'); process.exit(1); }
// fica só o que é usado
fs.rmSync(path.join(destino, 'test_wavs'), { recursive: true, force: true });
for (const n of ['encoder', 'decoder']) {
  if (fs.existsSync(path.join(destino, `${modelo}-${n}.int8.onnx`))) fs.rmSync(path.join(destino, `${modelo}-${n}.onnx`), { force: true });
}
for (const f of fs.readdirSync(destino)) if (/\.weights$/.test(f) && fs.existsSync(path.join(destino, `${modelo}-encoder.int8.onnx`))) fs.rmSync(path.join(destino, f), { force: true });
console.log(`Pronto: modelo "${modelo}" em ${destino}.`);
