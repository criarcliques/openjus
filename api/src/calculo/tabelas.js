// Motor de cálculo do OpenJus: tabelas legais que mudam por ato do governo (não vêm da API do Banco Central).
// Quando sair valor novo, acrescente a linha aqui com a norma. Conferido em 12/12/2026.

/** Salário mínimo nacional, em centavos, por data de início de vigência. */
export const SALARIO_MINIMO = [
  ['2010-01-01', 51000], ['2011-01-01', 54000], ['2011-03-01', 54500], ['2012-01-01', 62200], ['2013-01-01', 67800],
  ['2014-01-01', 72400], ['2015-01-01', 78800], ['2016-01-01', 88000], ['2017-01-01', 93700], ['2018-01-01', 95400],
  ['2019-01-01', 99800], ['2020-01-01', 103900], ['2020-02-01', 104500], ['2021-01-01', 110000], ['2022-01-01', 121200],
  ['2023-01-01', 130200], ['2023-05-01', 132000], ['2024-01-01', 141200], ['2025-01-01', 151800], ['2026-01-01', 162100],
];
export const SALARIO_MINIMO_DESDE = SALARIO_MINIMO[0][0];
export const SALARIO_MINIMO_ULTIMO_ANO = Number(SALARIO_MINIMO[SALARIO_MINIMO.length - 1][0].slice(0, 4));

/** salário mínimo vigente na data (centavos), ou null antes da primeira linha da tabela */
export function salarioMinimoEm(iso) {
  let v = null;
  for (const [desde, centavos] of SALARIO_MINIMO) if (desde <= iso) v = centavos;
  return v;
}

/** Piso e teto dos benefícios do RGPS (Portaria Interministerial MPS/MF 13/2026). */
export const RGPS = { ano: 2026, piso_centavos: 162100, teto_centavos: 847555 };
