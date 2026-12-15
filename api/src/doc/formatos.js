// Formatos dos documentos: dinheiro e número por extenso, datas, idade, telefone, CEP. Tudo puro (sem banco, sem
// relógio escondido: quem chama passa a data de hoje), para os testes de ouro valerem.
const UNIDADES = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const DEZENAS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CENTENAS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
const CLASSES = [null, ['mil', 'mil'], ['milhão', 'milhões'], ['bilhão', 'bilhões'], ['trilhão', 'trilhões']];
export const MAX_EXTENSO = 999_999_999_999_999;

function ate999(n) {
  if (n === 100) return 'cem';
  const partes = [];
  if (n >= 100) partes.push(CENTENAS[Math.floor(n / 100)]);
  const r = n % 100;
  if (r >= 20) { partes.push(DEZENAS[Math.floor(r / 10)]); if (r % 10) partes.push(UNIDADES[r % 10]); } else if (r > 0) partes.push(UNIDADES[r]);
  return partes.join(' e ');
}

/** Inteiro de 0 a 999 trilhões por extenso: 1234 → "mil, duzentos e trinta e quatro"; 1200 → "mil e duzentos". */
export function numeroPorExtenso(n) {
  if (!Number.isSafeInteger(n) || n < 0 || n > MAX_EXTENSO) throw new RangeError('Número fora do que dá para escrever por extenso.');
  if (n === 0) return 'zero';
  const grupos = [];
  for (let classe = 0, resto = n; resto > 0; classe += 1, resto = Math.floor(resto / 1000)) {
    const g = resto % 1000;
    if (!g) continue;
    const nome = CLASSES[classe];
    // "mil", nunca "um mil"; "um milhão", "dois milhões"
    grupos.unshift({ g, texto: !nome ? ate999(g) : classe === 1 && g === 1 ? 'mil' : `${ate999(g)} ${nome[g === 1 ? 0 : 1]}` });
  }
  // entre as classes vai vírgula; antes da última vai "e" quando ela é menor que 100 ou centena cheia
  return grupos.reduce((s, atual, i) => {
    if (i === 0) return atual.texto;
    const ultima = i === grupos.length - 1;
    return s + (ultima && (atual.g < 100 || atual.g % 100 === 0) ? ' e ' : ', ') + atual.texto;
  }, '');
}

const milhar = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** centavos → "R$ 1.234,56" (espaço comum, não o inseparável do Intl, que quebra busca e comparação de texto) */
export function moeda(centavos) {
  const c = Math.round(Number(centavos));
  if (!Number.isFinite(c)) return '';
  const abs = Math.abs(c);
  return `${c < 0 ? '-' : ''}R$ ${milhar(Math.floor(abs / 100))},${String(abs % 100).padStart(2, '0')}`;
}
/** centavos → "mil, duzentos e trinta e quatro reais e cinquenta e seis centavos" */
export function valorPorExtenso(centavos) {
  const c = Math.abs(Math.round(Number(centavos)));
  const reais = Math.floor(c / 100);
  const cents = c % 100;
  const partes = [];
  // "um milhão de reais", mas "um milhão e duzentos mil reais": o "de" só entra depois de milhão/bilhão/trilhão cheios
  if (reais > 0) partes.push(`${numeroPorExtenso(reais)}${reais % 1_000_000 === 0 ? ' de' : ''} ${reais === 1 ? 'real' : 'reais'}`);
  if (cents > 0) partes.push(`${numeroPorExtenso(cents)} ${cents === 1 ? 'centavo' : 'centavos'}`);
  return partes.length ? partes.join(' e ') : 'zero real';
}
export const moedaExtenso = (centavos) => `${moeda(centavos)} (${valorPorExtenso(centavos)})`;
/** 3 → "3 (três)" */
export const inteiroExtenso = (n) => `${n} (${numeroPorExtenso(n)})`;
/** 30 → "30% (trinta por cento)"; 12.5 → "12,5% (doze vírgula cinco por cento)" */
export function percentualExtenso(x) {
  const n = Number(x);
  if (!Number.isFinite(n) || n < 0) return '';
  const [int, dec = ''] = String(Math.round(n * 100) / 100).split('.');
  const extenso = numeroPorExtenso(Number(int)) + (dec ? ` vírgula ${dec.startsWith('0') ? `zero ${numeroPorExtenso(Number(dec))}` : numeroPorExtenso(Number(dec))}` : '');
  return `${int}${dec ? `,${dec}` : ''}% (${extenso} por cento)`;
}

// ---------- datas (sempre 'AAAA-MM-DD', como o banco devolve) ----------
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const partes = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null; };
export const dataBR = (iso) => { const p = partes(iso); return p ? `${String(p[2]).padStart(2, '0')}/${String(p[1]).padStart(2, '0')}/${p[0]}` : ''; };
export const dataPorExtenso = (iso) => { const p = partes(iso); return p ? `${p[2] === 1 ? '1º' : p[2]} de ${MESES[p[1] - 1]} de ${p[0]}` : ''; };
export const mesPorExtenso = (iso) => { const p = partes(iso); return p ? MESES[p[1] - 1] : ''; };
export const hojeIso = (fuso = 'America/Sao_Paulo', agora = new Date()) => agora.toLocaleDateString('en-CA', { timeZone: fuso });
/** anos completos em `hoje`; no dia do aniversário já conta o ano novo */
export function idade(nascimento, hoje) {
  const n = partes(nascimento); const h = partes(hoje);
  if (!n || !h) return null;
  const anos = h[0] - n[0] - (h[1] < n[1] || (h[1] === n[1] && h[2] < n[2]) ? 1 : 0);
  return anos >= 0 ? anos : null;
}

// ---------- contato e endereço ----------
export function telefoneBR(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return String(t || '').trim();
}
export const cepBR = (c) => { const d = String(c || '').replace(/\D/g, ''); return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : ''; };
/** "Rua Exemplo, nº 100, apto 2, Bairro, Recife/PE, CEP 50000-000", omitindo o que faltar; null sem logradouro */
export function enderecoEmLinha(e) {
  if (!e?.logradouro) return null;
  const cidadeUf = [e.cidade, e.uf].filter(Boolean).join('/');
  return [e.logradouro, e.numero ? `nº ${e.numero}` : null, e.complemento, e.bairro, cidadeUf || null, cepBR(e.cep) ? `CEP ${cepBR(e.cep)}` : null].filter(Boolean).join(', ');
}
/** "A", "A e B", "A, B e C" */
export const listaComE = (itens, sep = ', ') => (itens.length <= 1 ? itens.join('') : `${itens.slice(0, -1).join(sep)} e ${itens.at(-1)}`);
