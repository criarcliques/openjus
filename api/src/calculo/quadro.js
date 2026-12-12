// Motor de cálculo do OpenJus: utilidades dos cálculos em "quadro" (rescisão, alimentos, bancário, previdenciário).
// Todos devolvem o mesmo formato, que a bancada genérica do painel sabe mostrar, imprimir e exportar:
//   { tipo, subtipo, entrada, data_final, total_centavos, destaque, resumo[], tabelas[], avisos[], fundamentos[] }
// Em tabelas, cada célula é texto ou { c: centavos }.
import { ErroCalculo, dividir, dataValida } from './numeros.js';

export const VERSAO_QUADRO = '1.0.0';
export const brData = (iso) => (iso ? iso.split('-').reverse().join('/') : '—');
export const brMes = (mes) => `${mes.slice(5, 7)}/${mes.slice(0, 4)}`;
/** valor × num / den, arredondado ao centavo, sem ponto flutuante */
export const proporcao = (centavos, num, den) => Number(dividir(BigInt(centavos) * BigInt(num), BigInt(den)));
export const c = (centavos) => ({ c: centavos });

export function exigirData(v, campo) {
  if (!dataValida(v)) throw new ErroCalculo(`Informe ${campo}.`);
  return v;
}
export function exigirCentavos(v, campo, { zero = false, max = 10_000_000_000_000 } = {}) {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  if (!Number.isInteger(n) || n < 0 || (!zero && n === 0) || n > max) throw new ErroCalculo(`Informe ${campo}.`);
  return n;
}
export function exigirInteiro(v, campo, min, max) {
  const n = typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : v;
  if (!Number.isInteger(n) || n < min || n > max) throw new ErroCalculo(`${campo}: informe um número de ${min} a ${max}.`);
  return n;
}
export function exigirOpcao(v, opcoes, campo, padrao) {
  const x = v === undefined || v === null || v === '' ? padrao : v;
  if (!opcoes.includes(x)) throw new ErroCalculo(`${campo}: opção inválida.`);
  return x;
}
/** percentual em texto ("1,5" → "1.5"), com limite */
export function exigirPercentual(v, campo, { max = 1000, obrigatorio = true } = {}) {
  if (v === undefined || v === null || String(v).trim() === '') {
    if (obrigatorio) throw new ErroCalculo(`Informe ${campo}.`);
    return null;
  }
  const t = String(v).trim().replace(',', '.');
  if (!/^\d{1,4}(\.\d{1,8})?$/.test(t) || Number(t) > max) throw new ErroCalculo(`${campo}: percentual inválido.`);
  return t;
}

// ---------- datas em número de dias (para contar tempo) ----------
export const diaN = (iso) => Math.round(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86400000);
export const isoDeDia = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
export const somarDias = (iso, n) => isoDeDia(diaN(iso) + n);
/** soma meses mantendo o dia (ou o último dia do mês, se não existir) */
export function somarMeses(iso, n) {
  const a = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7)) - 1 + n;
  const d = Number(iso.slice(8, 10));
  const ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m, Math.min(d, ultimo))).toISOString().slice(0, 10);
}
