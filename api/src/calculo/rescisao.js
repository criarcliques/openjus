// Motor de cálculo do OpenJus: verbas rescisórias (valores brutos).
//
// O que entra: saldo de salário, aviso prévio (Lei 12.506/2011), 13º proporcional, férias vencidas e proporcionais com
// o terço, FGTS da rescisão, multa do FGTS e as multas dos arts. 467 e 477 da CLT, conforme o motivo do desligamento.
// O que NÃO entra nesta versão: descontos de INSS e IRRF (os valores são brutos), horas extras e reflexos, e
// seguro-desemprego.
//
// Convenções:
//   - mês comercial de 30 dias: salário/30 por dia; mês trabalhado até o último dia conta 30;
//   - fração de 15 dias ou mais no mês vale 1/12 de 13º (Lei 4.090/1962) e de férias (CLT, art. 146, par. único);
//   - o aviso prévio indenizado projeta o fim do contrato para 13º e férias (CLT, art. 487, § 1º).
import { ErroCalculo, mesDe, diasNoMes, diaDe, proximoMes } from './numeros.js';
import { VERSAO_QUADRO, brData, proporcao, c, exigirData, exigirCentavos, exigirInteiro, exigirOpcao, diaN, somarDias, somarMeses } from './quadro.js';

export const MOTIVOS = {
  sem_justa_causa: 'Dispensa sem justa causa',
  pedido_demissao: 'Pedido de demissão',
  justa_causa: 'Dispensa por justa causa',
  acordo: 'Acordo (CLT, art. 484-A)',
  indireta: 'Rescisão indireta',
};

function normalizar(e) {
  if (!e || typeof e !== 'object') throw new ErroCalculo('Entrada do cálculo inválida.');
  const motivo = exigirOpcao(e.motivo, Object.keys(MOTIVOS), 'Motivo do desligamento', 'sem_justa_causa');
  const adm = exigirData(e.data_admissao, 'a data de admissão');
  const fim = exigirData(e.data_desligamento, 'a data do desligamento');
  if (!(adm <= fim)) throw new ErroCalculo('O desligamento precisa ser posterior à admissão.');
  const vencidas = exigirInteiro(e.ferias_vencidas ?? 0, 'Férias vencidas', 0, 2);
  const dobro = exigirInteiro(e.ferias_dobro ?? 0, 'Férias em dobro', 0, 2);
  if (dobro > vencidas) throw new ErroCalculo('As férias em dobro não podem passar das férias vencidas.');
  const aviso = motivo === 'justa_causa' ? 'nenhum'
    : motivo === 'pedido_demissao' ? exigirOpcao(e.aviso, ['cumprido', 'nao_cumprido', 'dispensado'], 'Aviso prévio', 'cumprido')
      : exigirOpcao(e.aviso, ['indenizado', 'trabalhado'], 'Aviso prévio', 'indenizado');
  return {
    motivo, aviso, data_admissao: adm, data_desligamento: fim,
    salario_centavos: exigirCentavos(e.salario_centavos, 'o salário mensal'),
    media_variaveis_centavos: e.media_variaveis_centavos ? exigirCentavos(e.media_variaveis_centavos, 'a média de variáveis', { zero: true }) : 0,
    ferias_vencidas: vencidas, ferias_dobro: dobro,
    saldo_fgts_centavos: e.saldo_fgts_centavos === undefined || e.saldo_fgts_centavos === null || e.saldo_fgts_centavos === '' ? null
      : exigirCentavos(e.saldo_fgts_centavos, 'o saldo do FGTS', { zero: true }),
    multa_477: e.multa_477 === true, multa_467: e.multa_467 === true,
  };
}

/** anos completos entre duas datas */
function anosCompletos(de, ate) {
  let n = Number(ate.slice(0, 4)) - Number(de.slice(0, 4));
  if (ate.slice(5) < de.slice(5)) n -= 1;
  return Math.max(0, n);
}
/** avos de 13º no ano de `ate`: meses com 15 dias ou mais de contrato */
export function avosDecimo(admissao, ate) {
  const ano = ate.slice(0, 4);
  let avos = 0;
  for (let m = `${ano}-01`; m <= mesDe(ate); m = proximoMes(m)) {
    const ini = admissao > `${m}-01` ? admissao : `${m}-01`;
    const ultimo = `${m}-${String(diasNoMes(m)).padStart(2, '0')}`;
    const fim = ate < ultimo ? ate : ultimo;
    if (fim >= ini && diaN(fim) - diaN(ini) + 1 >= 15) avos += 1;
  }
  return avos;
}
/** avos de férias proporcionais: meses do período aquisitivo em curso, com fração de 15 dias ou mais */
export function avosFerias(admissao, ate) {
  let inicio = admissao;
  while (somarMeses(inicio, 12) <= ate) inicio = somarMeses(inicio, 12);
  let avos = 0;
  for (let k = 0; k < 12; k += 1) {
    const ini = somarMeses(inicio, k);
    if (ini > ate) break;
    const fimMes = somarDias(somarMeses(inicio, k + 1), -1);
    if (ate >= fimMes) avos += 1;
    else if (diaN(ate) - diaN(ini) + 1 >= 15) avos += 1;
  }
  return { avos, inicio };
}

export function calcularRescisao(entradaBruta) {
  const e = normalizar(entradaBruta);
  const R = e.salario_centavos + e.media_variaveis_centavos; // remuneração para as verbas
  const avisos = [];
  const anos = anosCompletos(e.data_admissao, e.data_desligamento);
  const paga = { // o que cada motivo dá direito
    sem_justa_causa: { decimo: true, feriasProp: true, multaFgts: 40, avisoEmpregador: true },
    indireta: { decimo: true, feriasProp: true, multaFgts: 40, avisoEmpregador: true },
    acordo: { decimo: true, feriasProp: true, multaFgts: 20, avisoEmpregador: true },
    pedido_demissao: { decimo: true, feriasProp: true, multaFgts: 0, avisoEmpregador: false },
    justa_causa: { decimo: false, feriasProp: false, multaFgts: 0, avisoEmpregador: false },
  }[e.motivo];

  // aviso prévio: 30 dias + 3 por ano completo, até 90 (Lei 12.506/2011), quando é o empregador que dispensa
  const diasAviso = paga.avisoEmpregador ? Math.min(90, 30 + 3 * anos) : 30;
  let avisoIndenizado = 0;
  let diasProjetados = 0;
  if (paga.avisoEmpregador && e.aviso === 'indenizado') {
    const diasPagos = e.motivo === 'acordo' ? Math.ceil(diasAviso / 2) : diasAviso; // no acordo, metade (art. 484-A, I, a)
    avisoIndenizado = proporcao(R, diasPagos, 30);
    diasProjetados = diasPagos;
    if (e.motivo === 'acordo') avisos.push('No acordo do art. 484-A o aviso indenizado é pago pela metade. A projeção para 13º e férias usou os dias efetivamente indenizados; há quem projete o aviso inteiro.');
  }
  const descontoAviso = e.motivo === 'pedido_demissao' && e.aviso === 'nao_cumprido' ? e.salario_centavos : 0; // CLT, art. 487, § 2º
  const fimProjetado = somarDias(e.data_desligamento, diasProjetados);

  // saldo de salário
  const mesFim = mesDe(e.data_desligamento);
  const diasTrab = diaDe(e.data_desligamento) === diasNoMes(mesFim) ? 30 : Math.min(30, diaDe(e.data_desligamento));
  const iniNoMes = e.data_admissao > `${mesFim}-01` ? diaDe(e.data_admissao) : 1;
  const diasSaldo = Math.max(0, diasTrab - iniNoMes + 1);
  const saldo = proporcao(R, diasSaldo, 30);

  // 13º proporcional
  const avos13 = paga.decimo ? avosDecimo(e.data_admissao, fimProjetado) : 0;
  const decimo = proporcao(R, avos13, 12);
  if (paga.decimo && fimProjetado.slice(0, 4) > e.data_desligamento.slice(0, 4)) avisos.push(`A projeção do aviso passa para ${fimProjetado.slice(0, 4)}: o 13º calculado é o desse ano. O 13º de ${e.data_desligamento.slice(0, 4)} entra à parte, se ainda não foi pago.`);

  // férias
  const feriasVenc = R * (e.ferias_vencidas + e.ferias_dobro);
  const tercoVenc = proporcao(feriasVenc, 1, 3);
  const fp = paga.feriasProp ? avosFerias(e.data_admissao, fimProjetado) : { avos: 0, inicio: null };
  const feriasProp = proporcao(R, fp.avos, 12);
  const tercoProp = proporcao(feriasProp, 1, 3);

  // FGTS: 8% sobre saldo, aviso indenizado e 13º (não incide sobre férias indenizadas: OJ 195 da SDI-1)
  const fgtsRescisao = proporcao(saldo + avisoIndenizado + decimo, 8, 100);
  let saldoFgts = e.saldo_fgts_centavos;
  if (saldoFgts === null && paga.multaFgts) {
    const meses = Math.max(1, Math.round((diaN(e.data_desligamento) - diaN(e.data_admissao)) / 30.4375));
    saldoFgts = proporcao(R * meses, 8 * 13, 100 * 12); // 8% por mês, com o 13º
    avisos.push('O saldo do FGTS não foi informado: a multa usou uma estimativa (8% da remuneração atual por mês de contrato, com 13º). Informe o saldo do extrato para o valor certo.');
  }
  const multaFgts = paga.multaFgts ? proporcao((saldoFgts || 0) + fgtsRescisao, paga.multaFgts, 100) : 0;

  const verbas = saldo + avisoIndenizado + decimo + feriasVenc + tercoVenc + feriasProp + tercoProp;
  const multa477 = e.multa_477 ? e.salario_centavos : 0;
  const multa467 = e.multa_467 ? proporcao(verbas, 50, 100) : 0;
  const total = verbas - descontoAviso + multa477 + multa467 + fgtsRescisao + multaFgts;

  const linhas = [['Saldo de salário', `${diasSaldo} dia(s) de ${mesFim.slice(5)}/${mesFim.slice(0, 4)}`, c(saldo)]];
  if (avisoIndenizado) linhas.push(['Aviso prévio indenizado', `${diasProjetados} dias${e.motivo === 'acordo' ? ` (metade de ${diasAviso})` : ''}`, c(avisoIndenizado)]);
  if (paga.decimo) linhas.push(['13º salário proporcional', `${avos13}/12`, c(decimo)]);
  if (e.ferias_vencidas) linhas.push(['Férias vencidas', `${e.ferias_vencidas} período(s)${e.ferias_dobro ? `, ${e.ferias_dobro} em dobro` : ''}`, c(feriasVenc)], ['1/3 sobre férias vencidas', '', c(tercoVenc)]);
  if (paga.feriasProp) linhas.push(['Férias proporcionais', `${fp.avos}/12 (período desde ${brData(fp.inicio)})`, c(feriasProp)], ['1/3 sobre férias proporcionais', '', c(tercoProp)]);
  if (descontoAviso) linhas.push(['Desconto do aviso prévio não cumprido', 'CLT, art. 487, § 2º', c(-descontoAviso)]);
  if (multa477) linhas.push(['Multa do art. 477, § 8º, da CLT', 'um salário', c(multa477)]);
  if (multa467) linhas.push(['Multa do art. 467 da CLT', '50% das verbas rescisórias', c(multa467)]);
  linhas.push(['FGTS sobre as verbas da rescisão', '8% sobre saldo, aviso e 13º', c(fgtsRescisao)]);
  if (paga.multaFgts) linhas.push([`Multa de ${paga.multaFgts}% do FGTS`, `sobre ${e.saldo_fgts_centavos === null ? 'saldo estimado' : 'o saldo informado'} mais o FGTS da rescisão`, c(multaFgts)]);

  if (e.aviso === 'trabalhado') avisos.push('Aviso trabalhado: a data do desligamento deve ser o último dia do aviso. O salário desse período está no saldo e na folha normal.');
  if (e.motivo === 'justa_causa') avisos.push('Na justa causa não há aviso, 13º proporcional, férias proporcionais (Súmula 171 do TST), multa nem saque do FGTS.');
  if (e.motivo === 'acordo') avisos.push('No acordo o empregado saca até 80% do FGTS e não recebe seguro-desemprego (CLT, art. 484-A, § 1º e § 2º).');
  avisos.push('Valores brutos: esta versão não desconta INSS nem IRRF, e não inclui horas extras, adicionais e seus reflexos.');

  return {
    versao_motor: VERSAO_QUADRO, tipo: 'rescisao', subtipo: e.motivo, entrada: e, data_final: e.data_desligamento, total_centavos: total,
    destaque: { rotulo: 'Total bruto da rescisão, com FGTS', centavos: total },
    resumo: [
      { rotulo: 'Verbas rescisórias', centavos: verbas - descontoAviso },
      ...(multa477 + multa467 ? [{ rotulo: 'Multas dos arts. 467 e 477', centavos: multa477 + multa467 }] : []),
      { rotulo: 'FGTS da rescisão e multa', centavos: fgtsRescisao + multaFgts },
      { rotulo: 'Tempo de casa', texto: `${anos} ano(s) completos` },
      { rotulo: 'Fim do contrato com o aviso', texto: brData(fimProjetado) },
    ],
    tabelas: [{ titulo: MOTIVOS[e.motivo], colunas: ['Verba', 'Base', 'Valor'], linhas }],
    avisos,
    fundamentos: [
      { rotulo: 'Aviso prévio', texto: 'CLT, art. 487, e Lei 12.506/2011: 30 dias mais 3 por ano completo de serviço, até 90. O aviso indenizado integra o tempo de serviço (art. 487, § 1º).' },
      { rotulo: '13º e férias', texto: 'Lei 4.090/1962 (fração de 15 dias ou mais vale 1/12); CLT, arts. 130, 137, 146 e 147; Constituição, art. 7º, XVII (terço).' },
      { rotulo: 'FGTS', texto: 'Lei 8.036/1990, arts. 15 e 18: 8% sobre a remuneração e multa de 40% na dispensa sem justa causa (20% no acordo do art. 484-A da CLT).' },
    ],
  };
}
