// Copia para public/ocr os arquivos que o OCR do navegador (tesseract.js) carrega em tempo de execução: o worker, o
// núcleo em WebAssembly e o modelo de português. Assim o painel não busca nada em CDN: o extrato lido por OCR não sai
// do navegador e a instalação funciona sem internet. Roda antes de "dev" e de "build". A pasta não vai para o git.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const destino = path.join(raiz, 'public', 'ocr');
const nm = path.join(raiz, 'node_modules');
const arquivos = [
  ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ...['tesseract-core-lstm', 'tesseract-core-simd-lstm', 'tesseract-core-relaxedsimd-lstm'].flatMap((n) => [[`tesseract.js-core/${n}.wasm.js`, `${n}.wasm.js`], [`tesseract.js-core/${n}.wasm`, `${n}.wasm`]]),
  ['@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz', 'por.traineddata.gz'],
];
fs.mkdirSync(destino, { recursive: true });
let copiados = 0;
for (const [de, para] of arquivos) {
  const origem = path.join(nm, de);
  if (!fs.existsSync(origem)) { console.warn(`OCR: não achei ${de} (rode npm ci na pasta painel). A leitura de CNIS escaneado fica indisponível.`); continue; }
  const alvo = path.join(destino, para);
  if (!fs.existsSync(alvo) || fs.statSync(alvo).size !== fs.statSync(origem).size) { fs.copyFileSync(origem, alvo); copiados += 1; }
}
if (copiados) console.log(`OCR: ${copiados} arquivo(s) copiados para public/ocr.`);
