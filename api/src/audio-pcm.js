// Áudio de arquivo → amostras PCM mono (Float32) para a transcrição local (src/whisper-trabalhador.js).
//
//   OGG/Opus (mensagem de voz do WhatsApp)  ogg-opus-decoder (WebAssembly, dependência opcional)
//   MP3                                     mpg123-decoder (WebAssembly, dependência opcional)
//   WAV PCM 16 bits / float 32 bits         lido aqui mesmo
//   M4A/AAC, AMR e o resto                  ffmpeg, se estiver instalado no servidor (opcional)
//
// Sem o decodificador do formato e sem ffmpeg, lança ErroAudio com a instrução do que instalar.
import { spawn } from 'node:child_process';

export class ErroAudio extends Error {}

const ascii = (b, i, f) => Buffer.from(b.buffer, b.byteOffset + i, f - i).toString('latin1');

function mono(canais) {
  if (canais.length === 1) return canais[0];
  const n = canais[0].length;
  const out = new Float32Array(n);
  for (const c of canais) for (let i = 0; i < n; i += 1) out[i] += c[i] / canais.length;
  return out;
}

function lerWav(buf) {
  let pos = 12;
  let fmt = null;
  while (pos + 8 <= buf.length) {
    const id = ascii(buf, pos, pos + 4);
    const tam = buf.readUInt32LE(pos + 4);
    if (id === 'fmt ') fmt = { formato: buf.readUInt16LE(pos + 8), canais: buf.readUInt16LE(pos + 10), taxa: buf.readUInt32LE(pos + 12), bits: buf.readUInt16LE(pos + 22) };
    if (id === 'data' && fmt) {
      const fim = Math.min(buf.length, pos + 8 + tam);
      const passo = (fmt.bits / 8) * fmt.canais;
      const n = Math.floor((fim - pos - 8) / passo);
      const out = new Float32Array(n);
      const float = fmt.formato === 3 && fmt.bits === 32;
      if (!float && !(fmt.formato === 1 && fmt.bits === 16)) throw new ErroAudio('WAV em formato não suportado (use PCM de 16 bits).');
      for (let i = 0; i < n; i += 1) {
        let soma = 0;
        for (let c = 0; c < fmt.canais; c += 1) {
          const o = pos + 8 + i * passo + c * (fmt.bits / 8);
          soma += float ? buf.readFloatLE(o) : buf.readInt16LE(o) / 32768;
        }
        out[i] = soma / fmt.canais;
      }
      return { amostras: out, taxa: fmt.taxa };
    }
    pos += 8 + tam + (tam % 2);
  }
  throw new ErroAudio('Arquivo WAV sem áudio.');
}

async function comWasm(pacote, classe, buf) {
  let mod;
  try { mod = await import(pacote); } catch { return null; }
  const dec = new mod[classe]();
  await dec.ready;
  try {
    const r = classe === 'OggOpusDecoder' ? await dec.decodeFile(new Uint8Array(buf)) : dec.decode(new Uint8Array(buf));
    if (!r?.samplesDecoded) throw new ErroAudio('Não foi possível ler o áudio (arquivo vazio ou corrompido).');
    return { amostras: mono(r.channelData), taxa: r.sampleRate };
  } finally { dec.free(); }
}

// ffmpeg do servidor: qualquer formato → PCM float 16 kHz mono
function comFfmpeg(buf, prazoMs = 120000) {
  return new Promise((ok, erro) => {
    let p;
    try { p = spawn(process.env.FFMPEG || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-f', 'f32le', '-ac', '1', '-ar', '16000', 'pipe:1'], { stdio: ['pipe', 'pipe', 'ignore'] }); } catch { return ok(null); }
    const partes = [];
    const prazo = setTimeout(() => p.kill('SIGKILL'), prazoMs);
    p.on('error', () => { clearTimeout(prazo); ok(null); }); // ffmpeg não instalado
    p.stdout.on('data', (d) => partes.push(d));
    p.stdin.on('error', () => {});
    p.on('close', (codigo) => {
      clearTimeout(prazo);
      const tudo = Buffer.concat(partes);
      if (codigo !== 0 || tudo.length < 4) return erro(new ErroAudio('O ffmpeg não conseguiu ler este áudio.'));
      return ok({ amostras: new Float32Array(tudo.buffer, tudo.byteOffset, Math.floor(tudo.length / 4)).slice(), taxa: 16000 });
    });
    p.stdin.end(buf);
  });
}

/** Devolve { amostras: Float32Array (mono), taxa } */
export async function decodificar(buf) {
  const ogg = ascii(buf, 0, 4) === 'OggS';
  const wav = ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 12) === 'WAVE';
  const mp3 = ascii(buf, 0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
  if (wav) return lerWav(buf);
  const r = (ogg ? await comWasm('ogg-opus-decoder', 'OggOpusDecoder', buf) : mp3 ? await comWasm('mpg123-decoder', 'MPEGDecoder', buf) : null) || await comFfmpeg(buf);
  if (r) return r;
  throw new ErroAudio(ogg || mp3
    ? 'Falta o decodificador de áudio: rode "npm install ogg-opus-decoder mpg123-decoder" na pasta api.'
    : 'Este formato de áudio (M4A, AMR...) precisa do ffmpeg instalado no servidor para ser transcrito localmente.');
}

// Corta em trechos de até maxSeg segundos, sempre no ponto mais silencioso do fim de cada trecho (o Whisper lê 30 s por
// vez; cortar no silêncio evita partir uma palavra). Trecho quase mudo é descartado (o modelo inventa texto no silêncio).
export function cortarEmTrechos(amostras, taxa, { maxSeg = 28, minSeg = 18 } = {}) {
  const trechos = [];
  const janela = Math.floor(taxa * 0.3);
  const energia = (ini, fim) => { let s = 0; for (let i = ini; i < fim; i += 1) s += amostras[i] * amostras[i]; return s / Math.max(1, fim - ini); };
  let ini = 0;
  while (ini < amostras.length) {
    let fim = Math.min(amostras.length, ini + Math.floor(maxSeg * taxa));
    if (fim < amostras.length) {
      let melhor = fim;
      let menor = Infinity;
      for (let p = ini + Math.floor(minSeg * taxa); p + janela <= fim; p += Math.floor(janela / 2)) {
        const e = energia(p, p + janela);
        if (e < menor) { menor = e; melhor = p + Math.floor(janela / 2); }
      }
      fim = melhor;
    }
    if (fim - ini > taxa * 0.3 && energia(ini, fim) > 1e-6) trechos.push(amostras.subarray(ini, fim));
    ini = fim;
  }
  return trechos;
}
