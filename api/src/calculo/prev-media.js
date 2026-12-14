// Motor de cálculo do OpenJus: salário de benefício do RGPS (média dos salários de contribuição) e fator previdenciário.
// Puro: sem banco nem rede. Os índices entram como { serie: { 'AAAA-MM': 'percentual' } }, do jeito que indices.js entrega.
//
// Regras:
//   - período básico de cálculo desde 07/1994 (Lei 9.876/1999, art. 3º; EC 103/2019, art. 26), até o mês anterior ao
//     do início do benefício;
//   - cada salário é limitado ao teto da competência; salários concomitantes do mesmo mês somam antes do teto
//     (Lei 8.213/1991, art. 32, redação da Lei 13.846/2019; STJ, Tema 1.070);
//   - correção mês a mês até o mês anterior ao início do benefício (Lei 8.213/1991, art. 29-B): o salário da
//     competência M leva os índices de M até o mês anterior ao do benefício, como nas portarias mensais de fatores;
//   - índice de cada mês: IPC-r de 07/1994 a 06/1995; INPC de 07/1995 a 04/1996; IGP-DI de 05/1996 a 01/2004; INPC de
//     02/2004 em diante (Lei 10.887/2004). A sequência de 1994 a 2004 está marcada [a validar] na documentação;
//   - média de 100% dos salários (EC 103/2019, art. 26) ou dos 80% maiores (direito adquirido);
//   - divisor mínimo de 108 meses para quem se filiou até 07/1994 (Lei 8.213/1991, art. 135-A, incluído pela
//     Lei 14.331/2022), nos benefícios com início a partir de 05/05/2022.
import { ErroCalculo, UM, MICRO, dividir, vezes, percentual, textoDeFracao, mesDe, proximoMes, microDeCentavos, centavosDeMicro } from './numeros.js';
import { IPC_R, tetoRgpsEm } from './tabelas.js';

export const INICIO_PBC = '1994-07';
export const SERIES_PREV = ['inpc', 'igpdi'];
const LEI_14331 = '2022-05-05';

/** qual índice corrige o mês (e o nome dele, para a memória) */
export function indiceDoMes(mes) {
  if (mes < INICIO_PBC) return null;
  if (mes <= '1995-06') return { serie: 'ipc_r', nome: 'IPC-r' };
  if (mes <= '1996-04') return { serie: 'inpc', nome: 'INPC' };
  if (mes <= '2004-01') return { serie: 'igpdi', nome: 'IGP-DI' };
  return { serie: 'inpc', nome: 'INPC' };
}

function mesAnterior(mes) {
  const a = Number(mes.slice(0, 4));
  const m = Number(mes.slice(5, 7));
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
}

/**
 * Fator acumulado de cada competência até o mês anterior ao do benefício.
 * Devolve { fatores: Map(mes → fração 10^18), semIndice: [meses finais ainda não divulgados] }.
 * Mês final sem índice vira aviso (fator 1 naquele mês); buraco no meio da série é erro.
 */
export function fatoresDeCorrecao(primeiroMes, mesDoBeneficio, indices) {
  const fatores = new Map();
  const semIndice = [];
  let acumulado = UM;
  let jaTeveIndice = false;
  for (let m = mesAnterior(mesDoBeneficio); m >= primeiroMes && m >= INICIO_PBC; m = mesAnterior(m)) {
    const idx = indiceDoMes(m);
    const txt = idx.serie === 'ipc_r' ? IPC_R[m] : indices?.[idx.serie]?.[m];
    if (txt === undefined || txt === null || txt === '') {
      if (jaTeveIndice) throw new ErroCalculo(`Falta o ${idx.nome} de ${m.slice(5)}/${m.slice(0, 4)} para corrigir os salários. Atualize os índices em Cálculos › Índices.`);
      semIndice.push(m);
    } else {
      jaTeveIndice = true;
      acumulado = vezes(acumulado, UM + percentual(txt));
    }
    fatores.set(m, acumulado);
  }
  return { fatores, semIndice: semIndice.reverse() };
}

/**
 * Corrige os salários de contribuição até a data do benefício.
 * `salarios`: [{ competencia: 'AAAA-MM', valor_centavos }]. Devolve as linhas da memória, em ordem de competência.
 */
export function corrigirSalarios(salarios, dataBeneficio, indices) {
  const mesBen = mesDe(dataBeneficio);
  const porMes = new Map();
  let antesDoReal = 0;
  let depois = 0;
  for (const s of salarios) {
    if (s.competencia < INICIO_PBC) { antesDoReal += 1; continue; }
    if (s.competencia >= mesBen) { depois += 1; continue; }
    const a = porMes.get(s.competencia) || { bruto: 0, parcelas: 0 };
    a.bruto += s.valor_centavos; a.parcelas += 1;
    porMes.set(s.competencia, a);
  }
  const meses = [...porMes.keys()].sort();
  if (!meses.length) return { linhas: [], semIndice: [], antesDoReal, depois };
  const { fatores, semIndice } = fatoresDeCorrecao(meses[0], mesBen, indices);
  const linhas = meses.map((mes) => {
    const { bruto, parcelas } = porMes.get(mes);
    const teto = tetoRgpsEm(`${mes}-01`);
    const considerado = Math.min(bruto, teto);
    const fator = fatores.get(mes);
    const micro = vezes(microDeCentavos(considerado), fator);
    return { competencia: mes, bruto_centavos: bruto, considerado_centavos: considerado, limitado: bruto > teto, concomitante: parcelas > 1,
      indice: indiceDoMes(mes).nome, fator: textoDeFracao(fator, 6), corrigido_micro: micro, corrigido_centavos: centavosDeMicro(micro) };
  });
  return { linhas, semIndice, antesDoReal, depois };
}

/**
 * Média dos salários corrigidos.
 *   modo '100': todos os salários (EC 103/2019, art. 26);
 *   modo '80': os 80% maiores (Lei 8.213/1991, art. 29, na redação anterior à reforma). O número de salários é 80% do
 *     total, desprezada a fração [a validar: critério de arredondamento do INSS].
 *   descartar: quantos dos menores salários ficam de fora (EC 103/2019, art. 26, § 6º), só no modo '100'.
 *   divisorMinimo: 108 quando se aplica o art. 135-A da Lei 8.213/1991.
 */
export function media(linhas, { modo = '100', descartar = 0, divisorMinimo = 0 } = {}) {
  const ordenados = [...linhas].sort((a, b) => (a.corrigido_micro < b.corrigido_micro ? 1 : a.corrigido_micro > b.corrigido_micro ? -1 : 0));
  let usados = ordenados;
  if (modo === '80') usados = ordenados.slice(0, Math.max(1, Math.floor(ordenados.length * 0.8)));
  else if (descartar > 0) usados = ordenados.slice(0, Math.max(1, ordenados.length - descartar));
  if (!usados.length) return { media_centavos: 0, quantidade: 0, divisor: 0, soma_centavos: 0, fora: [] };
  const soma = usados.reduce((s, l) => s + l.corrigido_micro, 0n);
  const divisor = Math.max(usados.length, divisorMinimo);
  const usadosSet = new Set(usados.map((l) => l.competencia));
  return {
    media_centavos: centavosDeMicro(dividir(soma, BigInt(divisor))), quantidade: usados.length, divisor,
    soma_centavos: centavosDeMicro(soma), fora: linhas.filter((l) => !usadosSet.has(l.competencia)).map((l) => l.competencia),
  };
}

/** divisor mínimo do art. 135-A: filiado até 07/1994 e benefício com início a partir de 05/05/2022 */
export const divisorMinimoDe = (primeiraFiliacao, dataBeneficio) => (primeiraFiliacao <= '1994-07-31' && dataBeneficio >= LEI_14331 ? 108 : 0);

/**
 * Fator previdenciário (Lei 8.213/1991, art. 29, § 7º, e anexo da Lei 9.876/1999):
 *   f = (Tc × a / Es) × [1 + (Id + Tc × a) / 100], com a = 0,31.
 * tcDias e idadeDias em dias (ano de 365); es em texto ("22.5"), a expectativa de sobrevida da tábua do IBGE vigente
 * na data do requerimento, para a idade do segurado. Soma ao Tc: 5 anos para a mulher; 5 (homem) ou 10 (mulher) para
 * professor(a) (art. 29, § 9º). Devolve o fator em fração 10^18 e em texto com 4 casas.
 */
export function fatorPrevidenciario({ tcDias, idadeDias, es, sexo, professor = false }) {
  const t = String(es ?? '').trim().replace(',', '.');
  if (!/^\d{1,2}(\.\d{1,4})?$/.test(t) || Number(t) <= 0) throw new ErroCalculo('Expectativa de sobrevida inválida. Informe como na tábua do IBGE (por exemplo, 22,5).');
  const bonusAnos = (sexo === 'F' ? 5 : 0) + (professor ? 5 : 0);
  const E = 10n ** 18n;
  const tc = (BigInt(tcDias) * E) / 365n + BigInt(bonusAnos) * E;       // anos
  const id = (BigInt(idadeDias) * E) / 365n;
  const tcA = (tc * 31n) / 100n;                                         // Tc × 0,31
  const [int, frac = ''] = t.split('.');
  const esF = BigInt(int + frac.padEnd(4, '0')) * 10n ** 14n;
  const primeiro = dividir(tcA * E, esF);                                // Tc × a / Es
  const segundo = E + (id + tcA) / 100n;                                 // 1 + (Id + Tc × a) / 100
  const f = dividir(primeiro * segundo, E);
  return { fator: f, texto: textoDeFracao(f, 4), tc_anos: textoDeFracao(tc, 4), idade_anos: textoDeFracao(id, 4), es: t, bonus_anos: bonusAnos };
}

/** valor × fração (10^18), ao centavo */
export const aplicarFracao = (centavos, fracao) => centavosDeMicro(vezes(microDeCentavos(centavos), fracao));
export { MICRO };
