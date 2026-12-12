// Motor de cálculo do OpenJus: números e datas.
//
// Dinheiro nunca passa por ponto flutuante. Aqui dentro tudo é BigInt:
//   - valores em "microcentavos" (centavo × 1.000.000): as contas intermediárias guardam seis casas além do centavo e
//     o arredondamento para o centavo só acontece na saída;
//   - fatores e taxas em fração com 18 casas (1 = 10^18).
// Os índices entram como texto, do jeito que a fonte oficial publica ("0.97", "0.605306"), e são lidos sem float.

export const MICRO = 1_000_000n;          // microcentavos por centavo
export const UM = 10n ** 18n;             // 1,000000000000000000

export class ErroCalculo extends Error {}

/** Divide arredondando para o mais próximo (meio para longe do zero). Divisor sempre positivo. */
export function dividir(a, b) {
  if (b <= 0n) throw new ErroCalculo('Divisão por zero no cálculo.');
  const q = a / b;
  const r = a % b;
  const dobro = (r < 0n ? -r : r) * 2n;
  if (dobro >= b) return a < 0n ? q - 1n : q + 1n;
  return q;
}

/** a × fração (escala 10^18) */
export const vezes = (a, fracao) => dividir(a * fracao, UM);

/** "12.3456" → BigInt com `casas` casas decimais, sem float. Aceita vírgula e sinal. */
export function lerDecimal(txt, casas) {
  const s = String(txt ?? '').trim().replace(',', '.');
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new ErroCalculo(`Número inválido: "${String(txt).slice(0, 30)}".`);
  let frac = (m[3] || '');
  let extra = 0n;
  if (frac.length > casas) { // mais casas do que guardamos: arredonda na última
    extra = frac[casas] >= '5' ? 1n : 0n;
    frac = frac.slice(0, casas);
  }
  const v = BigInt(m[2] + frac.padEnd(casas, '0')) + extra;
  return m[1] ? -v : v;
}

/** percentual em texto ("0.97" = 0,97%) → fração com 18 casas */
export const percentual = (txt) => lerDecimal(txt, 16);

/** fração (10^18) → texto com `casas` casas ("1.004200") */
export function textoDeFracao(f, casas = 6) {
  const neg = f < 0n;
  const v = dividir(neg ? -f : f, 10n ** BigInt(18 - casas));
  const s = v.toString().padStart(casas + 1, '0');
  return `${neg ? '-' : ''}${s.slice(0, -casas)}.${s.slice(-casas)}`;
}
/** fração (10^18) → percentual em texto ("0.605306") */
export const textoDePercentual = (f, casas = 6) => textoDeFracao(f * 100n, casas);

export const microDeCentavos = (c) => BigInt(c) * MICRO;
/** microcentavos → centavos (Number), arredondado ao centavo */
export function centavosDeMicro(m) {
  const c = dividir(m, MICRO);
  if (c > 9_000_000_000_000_000n || c < -9_000_000_000_000_000n) throw new ErroCalculo('Valor grande demais para o cálculo.');
  return Number(c);
}

// ---------- datas (texto AAAA-MM-DD; comparar texto com texto já ordena) ----------
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
export function dataValida(iso) {
  if (typeof iso !== 'string' || !RE_DATA.test(iso)) return false;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}
export const mesDe = (iso) => iso.slice(0, 7);
export const diaDe = (iso) => Number(iso.slice(8, 10));
export const primeiroDia = (mes) => `${mes}-01`;
export function proximoMes(mes) {
  const a = Number(mes.slice(0, 4));
  const m = Number(mes.slice(5, 7));
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
}
export function diasNoMes(mes) {
  return new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
}
/** meses de `de` (incluído) até `ate` (excluído), no formato AAAA-MM */
export function mesesEntre(de, ate) {
  const out = [];
  for (let m = de; m < ate; m = proximoMes(m)) {
    out.push(m);
    if (out.length > 1200) throw new ErroCalculo('Período longo demais (mais de 100 anos).');
  }
  return out;
}
/**
 * Dias de cada mês cobertos pelo intervalo [de, ate) (o dia inicial conta, o final não).
 * Devolve [{ mes, dias, noMes }]: base do pro rata por dias corridos.
 */
export function diasPorMes(de, ate) {
  const out = [];
  if (!(de < ate)) return out;
  for (let m = mesDe(de); m <= mesDe(ate); m = proximoMes(m)) {
    const noMes = diasNoMes(m);
    const ini = m === mesDe(de) ? diaDe(de) : 1;
    const fim = m === mesDe(ate) ? diaDe(ate) - 1 : noMes; // último dia coberto
    const dias = fim - ini + 1;
    if (dias > 0) out.push({ mes: m, dias, noMes });
    if (out.length > 1200) throw new ErroCalculo('Período longo demais (mais de 100 anos).');
  }
  return out;
}
