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

/**
 * Teto do RGPS (limite máximo do salário de contribuição e do salário de benefício), em centavos, por data de início
 * de vigência, com a norma de cada linha. Conferido em 14/12/2026 contra tabela que cita a norma de cada reajuste;
 * falta a conferência linha a linha com o texto de cada portaria (ver docs/previdenciario.md, "O que falta validar").
 */
export const TETO_RGPS = [
  ['1994-03-01', 58286, 'Portaria 929/1994'], ['1995-05-01', 83266, 'Portaria 2.005/1995'], ['1996-05-01', 95756, 'Portaria 3.251/1996'],
  ['1997-06-01', 103187, 'Ordem de Serviço 573/1997'], ['1998-06-01', 108150, 'Portaria 4.478/1998'], ['1998-12-01', 120000, 'EC 20/1998'],
  ['1999-06-01', 125532, 'Portaria 5.188/1999'], ['2000-06-01', 132825, 'Portaria 6.211/2000'], ['2001-06-01', 143000, 'Portaria 1.987/2001'],
  ['2002-06-01', 156156, 'Portaria 525/2002'], ['2003-06-01', 186934, 'Portaria 727/2003'], ['2004-01-01', 240000, 'EC 41/2003'],
  ['2004-05-01', 250872, 'Portaria 479/2004'], ['2005-05-01', 266815, 'Portaria 822/2005'], ['2006-04-01', 280156, 'Portaria 119/2006'],
  ['2007-04-01', 289428, 'Portaria 142/2007'], ['2008-03-01', 303899, 'Portaria Interministerial 77/2008'], ['2009-02-01', 321890, 'Portaria Interministerial 48/2009'],
  ['2010-01-01', 346740, 'Portaria 333/2010'], ['2011-01-01', 369174, 'Portaria Interministerial 407/2011'], ['2012-01-01', 391620, 'Portaria Interministerial 2/2012'],
  ['2013-01-01', 415900, 'Portaria Interministerial 15/2013'], ['2014-01-01', 439024, 'Portaria Interministerial 19/2014'], ['2015-01-01', 466375, 'Portaria Interministerial 13/2015'],
  ['2016-01-01', 518982, 'Portaria Interministerial 1/2016'], ['2017-01-01', 553131, 'Portaria 8/2017'], ['2018-01-01', 564580, 'Portaria 15/2018'],
  ['2019-01-01', 583945, 'Portaria 9/2019'], ['2020-01-01', 610106, 'Portaria 914/2020'], ['2021-01-01', 643357, 'Portaria SEPRT/ME 477/2021'],
  ['2022-01-01', 708722, 'Portaria Interministerial MPS/MF 12/2022'], ['2023-01-01', 750749, 'Portaria Interministerial MPS/MF 26/2023'],
  ['2024-01-01', 778602, 'Portaria Interministerial MPS/MF 2/2024'], ['2025-01-01', 815741, 'Portaria Interministerial MPS/MF 6/2025'],
  ['2026-01-01', 847555, 'Portaria Interministerial MPS/MF 13/2026'],
];
export const TETO_RGPS_ULTIMO_ANO = Number(TETO_RGPS[TETO_RGPS.length - 1][0].slice(0, 4));
/** teto do RGPS vigente na data (centavos), ou null antes da primeira linha */
export function tetoRgpsEm(iso) {
  let v = null;
  for (const [desde, centavos] of TETO_RGPS) if (desde <= iso) v = centavos;
  return v;
}

/**
 * IPC-r (IBGE), variação mensal em %, de 07/1994 a 06/1995: índice de correção dos salários de contribuição nesse
 * período (Lei 8.880/1994, art. 21, § 2º). O IBGE publicou os números-índice de 07 a 10/1994 (106,08; 111,87; 113,56;
 * 115,67, base jun/94 = 100), as variações de 01 a 06/1995 e o acumulado de 35,30% nos doze meses. Novembro e dezembro
 * de 1994 fecham com esse acumulado, mas ainda não foram conferidos mês a mês no boletim do IBGE: [a validar].
 */
export const IPC_R = {
  '1994-07': '6.08', '1994-08': '5.46', '1994-09': '1.51', '1994-10': '1.86', '1994-11': '3.27', '1994-12': '2.19',
  '1995-01': '1.67', '1995-02': '0.99', '1995-03': '1.41', '1995-04': '1.92', '1995-05': '2.57', '1995-06': '1.82',
};

/** Piso e teto dos benefícios do RGPS (Portaria Interministerial MPS/MF 13/2026). */
export const RGPS = { ano: 2026, piso_centavos: 162100, teto_centavos: 847555 };
