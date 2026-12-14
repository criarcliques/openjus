// ZIP sem compressão (método "stored"), para entregar vários arquivos de uma vez. PDF e JPEG já são comprimidos por
// dentro: comprimir de novo não reduz nada e só gastaria tempo. Sem dependência; nomes em UTF-8 (bit 11).
export interface ArquivoZip { nome: string; bytes: Uint8Array }

let tabela: Uint32Array | null = null;
function crc32(b: Uint8Array): number {
  if (!tabela) {
    tabela = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tabela[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i += 1) c = tabela[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** nomes repetidos ganham " (2)", " (3)"...; barras e caracteres proibidos no Windows viram "_" */
export function nomesUnicos(nomes: string[]): string[] {
  const vistos = new Map<string, number>();
  return nomes.map((bruto) => {
    const limpo = (bruto || 'arquivo').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || 'arquivo';
    const chave = limpo.toLowerCase();
    const n = (vistos.get(chave) || 0) + 1;
    vistos.set(chave, n);
    if (n === 1) return limpo;
    const ponto = limpo.lastIndexOf('.');
    return ponto > 0 ? `${limpo.slice(0, ponto)} (${n})${limpo.slice(ponto)}` : `${limpo} (${n})`;
  });
}

export function montarZip(arquivos: ArquivoZip[], agora = new Date()): Uint8Array {
  const enc = new TextEncoder();
  const hora = (agora.getHours() << 11) | (agora.getMinutes() << 5) | (agora.getSeconds() >> 1);
  const dia = ((Math.max(agora.getFullYear(), 1980) - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate();
  const nomes = nomesUnicos(arquivos.map((a) => a.nome)).map((n) => enc.encode(n));
  const total = arquivos.reduce((s, a, i) => s + 30 + nomes[i].length + a.bytes.length + 46 + nomes[i].length, 22);
  const saida = new Uint8Array(total);
  const v = new DataView(saida.buffer);
  const central: Array<{ pos: number; crc: number }> = [];
  let p = 0;
  arquivos.forEach((a, i) => {
    const crc = crc32(a.bytes);
    central.push({ pos: p, crc });
    v.setUint32(p, 0x04034b50, true); v.setUint16(p + 4, 20, true); v.setUint16(p + 6, 0x0800, true); v.setUint16(p + 8, 0, true);
    v.setUint16(p + 10, hora, true); v.setUint16(p + 12, dia, true); v.setUint32(p + 14, crc, true);
    v.setUint32(p + 18, a.bytes.length, true); v.setUint32(p + 22, a.bytes.length, true); v.setUint16(p + 26, nomes[i].length, true); v.setUint16(p + 28, 0, true);
    saida.set(nomes[i], p + 30); saida.set(a.bytes, p + 30 + nomes[i].length);
    p += 30 + nomes[i].length + a.bytes.length;
  });
  const inicioCentral = p;
  arquivos.forEach((a, i) => {
    v.setUint32(p, 0x02014b50, true); v.setUint16(p + 4, 20, true); v.setUint16(p + 6, 20, true); v.setUint16(p + 8, 0x0800, true); v.setUint16(p + 10, 0, true);
    v.setUint16(p + 12, hora, true); v.setUint16(p + 14, dia, true); v.setUint32(p + 16, central[i].crc, true);
    v.setUint32(p + 20, a.bytes.length, true); v.setUint32(p + 24, a.bytes.length, true); v.setUint16(p + 28, nomes[i].length, true);
    v.setUint32(p + 42, central[i].pos, true); // extra, comentário, disco, atributos: zero
    saida.set(nomes[i], p + 46);
    p += 46 + nomes[i].length;
  });
  v.setUint32(p, 0x06054b50, true); v.setUint16(p + 8, arquivos.length, true); v.setUint16(p + 10, arquivos.length, true);
  v.setUint32(p + 12, p - inicioCentral, true); v.setUint32(p + 16, inicioCentral, true);
  return saida;
}
