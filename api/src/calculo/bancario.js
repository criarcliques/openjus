// Motor de cálculo do OpenJus: revisional de contrato bancário de parcelas fixas ou decrescentes.
// Compara o contrato como foi assinado com a versão revisada: taxa média do Banco Central (ou a que a pessoa
// informar), método de amortização escolhido (Price, SAC ou Gauss) e tarifas expurgadas do valor financiado.
// Tudo em ponto fixo (BigInt); as potências são feitas por multiplicação sucessiva.
import { ErroCalculo, UM, dividir, vezes, percentual, mesDe } from './numeros.js';
import { VERSAO_QUADRO, brData, brMes, c, exigirData, exigirCentavos, exigirInteiro, exigirOpcao, exigirPercentual } from './quadro.js';

/** taxas médias de mercado (% ao mês, operações com recursos livres), séries do SGS do Banco Central desde 03/2011 */
export const SERIES_TAXAS = {
  tm_veiculos_pf: { nome: 'Taxa média: aquisição de veículos, pessoa física', sgs: 25471, desde: '2011-03' },
  tm_pessoal_pf: { nome: 'Taxa média: crédito pessoal não consignado', sgs: 25464, desde: '2011-03' },
  tm_consignado_inss: { nome: 'Taxa média: consignado para aposentados e pensionistas do INSS', sgs: 25468, desde: '2011-03' },
  tm_veiculos_pj: { nome: 'Taxa média: aquisição de veículos, pessoa jurídica', sgs: 25447, desde: '2011-03' },
};
const MODALIDADES = Object.keys(SERIES_TAXAS);
const METODOS = { price: 'Tabela Price', sac: 'SAC', gauss: 'Método de Gauss (juros simples)' };

function normalizar(e) {
  if (!e || typeof e !== 'object') throw new ErroCalculo('Entrada do cálculo inválida.');
  const n = exigirInteiro(e.parcelas, 'Número de parcelas', 1, 600);
  const origem = exigirOpcao(e.taxa_revisada, ['media', 'informada'], 'Taxa revisada', 'media');
  const tarifas = (Array.isArray(e.tarifas) ? e.tarifas : []).filter((t) => t && (t.descricao || t.valor_centavos))
    .map((t, i) => ({ descricao: String(t.descricao || `Tarifa ${i + 1}`).slice(0, 80), valor_centavos: exigirCentavos(t.valor_centavos, `o valor da tarifa ${i + 1}`) }));
  const pv = exigirCentavos(e.valor_financiado_centavos, 'o valor financiado');
  if (tarifas.reduce((s, t) => s + t.valor_centavos, 0) >= pv) throw new ErroCalculo('As tarifas a excluir não podem chegar ao valor financiado.');
  return {
    valor_financiado_centavos: pv, parcelas: n,
    taxa_am: exigirPercentual(e.taxa_am, 'a taxa contratada ao mês', { max: 100 }),
    sistema: exigirOpcao(e.sistema, ['price', 'sac'], 'Sistema do contrato', 'price'),
    data_contrato: exigirData(e.data_contrato, 'a data do contrato'),
    parcelas_pagas: exigirInteiro(e.parcelas_pagas ?? 0, 'Parcelas pagas', 0, n),
    tarifas, taxa_revisada: origem,
    modalidade: origem === 'media' ? exigirOpcao(e.modalidade, MODALIDADES, 'Modalidade', 'tm_veiculos_pf') : null,
    taxa_revisada_am: origem === 'informada' ? exigirPercentual(e.taxa_revisada_am, 'a taxa revisada ao mês', { max: 100 }) : null,
    metodo: exigirOpcao(e.metodo, ['mesmo', 'price', 'sac', 'gauss'], 'Método da revisão', 'mesmo'),
    restituicao: exigirOpcao(e.restituicao, ['simples', 'dobro'], 'Restituição', 'simples'),
  };
}

const cent = (micro) => Number(dividir(micro, 1_000_000n));
/** (1 + i)^n em ponto fixo */
function potencia(i, n) { let f = UM; for (let k = 0; k < n; k += 1) f = vezes(f, UM + i); return f; }

/** Parcelas do financiamento, em centavos: [{ n, parcela, juros, amortizacao, saldo }]. PV em centavos, i em fração. */
export function tabela(metodo, pvCentavos, i, n) {
  const pv = BigInt(pvCentavos) * 1_000_000n; // microcentavos
  const out = [];
  let saldo = pv;
  if (metodo === 'gauss') {
    // PMT = PV (1 + i n) / (n + i n (n − 1) / 2): parcela fixa com juros simples
    const N = BigInt(n);
    const num = pv * (UM + i * N);
    const den = N * UM + dividir(i * N * (N - 1n), 2n);
    const pmt = dividir(num, den);
    const total = pmt * N;
    const jurosTotal = total - pv;
    const pesoTotal = N * (N + 1n) / 2n; // juros distribuídos de forma linear decrescente
    for (let k = 1; k <= n; k += 1) {
      const juros = dividir(jurosTotal * BigInt(n - k + 1), pesoTotal);
      const amort = k === n ? saldo : pmt - juros;
      saldo -= amort;
      out.push({ n: k, parcela: cent(pmt), juros: cent(juros), amortizacao: cent(amort), saldo: cent(saldo < 0n ? 0n : saldo) });
    }
    return out;
  }
  const fator = potencia(i, n);
  const pmtPrice = i === 0n ? dividir(pv, BigInt(n)) : dividir(pv * vezes(i, fator), fator - UM);
  const amortSac = dividir(pv, BigInt(n));
  for (let k = 1; k <= n; k += 1) {
    const juros = vezes(saldo, i);
    let amort = metodo === 'sac' ? amortSac : pmtPrice - juros;
    if (k === n) amort = saldo; // a última zera o saldo
    const parcela = juros + amort;
    saldo -= amort;
    out.push({ n: k, parcela: cent(parcela), juros: cent(juros), amortizacao: cent(amort), saldo: cent(saldo < 0n ? 0n : saldo) });
  }
  return out;
}

export function calcularBancario(entradaBruta, indices) {
  const e = normalizar(entradaBruta);
  const avisos = [];
  const mes = mesDe(e.data_contrato);
  const iContrato = percentual(e.taxa_am);
  let taxaRev = e.taxa_revisada_am;
  let media = null;
  if (e.taxa_revisada === 'media') {
    const serie = indices?.[e.modalidade] || {};
    media = serie[mes];
    if (!media) {
      const meses = Object.keys(serie).sort();
      throw new ErroCalculo(meses.length
        ? `Não há taxa média de ${brMes(mes)} para essa modalidade (a série vai de ${brMes(meses[0])} a ${brMes(meses[meses.length - 1])}). Informe a taxa revisada à mão.`
        : 'A base ainda não tem as taxas médias do Banco Central. Sincronize os índices em Cálculos › Índices ou informe a taxa revisada à mão.');
    }
    taxaRev = media;
  }
  const iRev = percentual(taxaRev);
  const metodoRev = e.metodo === 'mesmo' ? e.sistema : e.metodo;
  const expurgo = e.tarifas.reduce((s, t) => s + t.valor_centavos, 0);
  const pvRev = e.valor_financiado_centavos - expurgo;

  const contratado = tabela(e.sistema, e.valor_financiado_centavos, iContrato, e.parcelas);
  const revisado = tabela(metodoRev, pvRev, iRev, e.parcelas);
  const soma = (t, ate = t.length) => t.slice(0, ate).reduce((s, p) => s + p.parcela, 0);
  const totalContratado = soma(contratado);
  const totalRevisado = soma(revisado);
  const k = e.parcelas_pagas;
  const pagoAMaior = Math.max(0, soma(contratado, k) - soma(revisado, k));
  const restituir = e.restituicao === 'dobro' ? pagoAMaior * 2 : pagoAMaior;
  const restantes = e.parcelas - k;
  const aPagarContrato = totalContratado - soma(contratado, k);
  const aPagarRevisado = totalRevisado - soma(revisado, k);

  // abusividade: quanto a taxa do contrato passa da média de mercado do mês da contratação
  let razao = null;
  if (media) {
    razao = Number(dividir(iContrato * 1000n, percentual(media))) / 1000;
    if (razao >= 1.5) avisos.push(`A taxa do contrato é ${razao.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} vezes a média de mercado do mês. O STJ (REsp 1.061.530, repetitivo) admite a revisão quando a taxa destoa de forma relevante da média, sem número fixo: uma vez e meia é referência usada em julgados, não regra.`);
    else avisos.push(`A taxa do contrato é ${razao.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} vezes a média de mercado do mês. Abaixo de uma vez e meia, a tese de abusividade pela taxa costuma ser fraca; o expurgo de tarifas e a capitalização podem ser discutidos à parte.`);
  }
  if (metodoRev === 'gauss') avisos.push('O Método de Gauss (juros simples) é usado em petições para afastar a capitalização, mas boa parte dos tribunais o rejeita quando a capitalização foi pactuada (Súmulas 539 e 541 do STJ). Use sabendo do risco.');
  if (e.restituicao === 'dobro') avisos.push('A restituição em dobro (CDC, art. 42, par. único) depende de cobrança contrária à boa-fé objetiva (STJ, EAREsp 676.608). Sem isso, a devolução é simples.');
  avisos.push('As diferenças estão em valores históricos, sem correção nem juros. Para atualizar o que foi pago a maior, leve o valor para "Atualizar valor".');

  const idx = [...new Set([1, 2, 3, Math.max(1, k), Math.min(e.parcelas, k + 1), e.parcelas - 1, e.parcelas].filter((x) => x >= 1 && x <= e.parcelas))].sort((a, b) => a - b);
  const pctTxt = (t) => `${String(t).replace('.', ',')}% a.m.`;
  return {
    versao_motor: VERSAO_QUADRO, tipo: 'bancario', subtipo: e.sistema, entrada: e, data_final: e.data_contrato, total_centavos: restituir + Math.max(0, aPagarContrato - aPagarRevisado),
    destaque: { rotulo: 'Economia total com a revisão', centavos: restituir + Math.max(0, aPagarContrato - aPagarRevisado) },
    resumo: [
      { rotulo: `Pago a maior nas ${k} parcelas pagas${e.restituicao === 'dobro' ? ', em dobro' : ''}`, centavos: restituir },
      { rotulo: `Redução nas ${restantes} parcelas restantes`, centavos: Math.max(0, aPagarContrato - aPagarRevisado) },
      { rotulo: 'Parcela do contrato', centavos: contratado[0].parcela },
      { rotulo: 'Parcela revisada', centavos: revisado[0].parcela },
      { rotulo: 'Taxa do contrato', texto: pctTxt(e.taxa_am) },
      { rotulo: media ? `Taxa média do Banco Central em ${brMes(mes)}` : 'Taxa revisada (informada)', texto: pctTxt(taxaRev) },
      ...(expurgo ? [{ rotulo: 'Tarifas excluídas do valor financiado', centavos: expurgo }] : []),
    ],
    tabelas: [
      { titulo: 'Contrato e revisão, lado a lado', colunas: ['', `Contrato (${METODOS[e.sistema]})`, `Revisado (${METODOS[metodoRev]})`, 'Diferença'],
        linhas: [
          ['Valor financiado', c(e.valor_financiado_centavos), c(pvRev), c(e.valor_financiado_centavos - pvRev)],
          ['Taxa ao mês', pctTxt(e.taxa_am), pctTxt(taxaRev), ''],
          ['Primeira parcela', c(contratado[0].parcela), c(revisado[0].parcela), c(contratado[0].parcela - revisado[0].parcela)],
          ['Total das parcelas', c(totalContratado), c(totalRevisado), c(totalContratado - totalRevisado)],
          [`Pago até a parcela ${k}`, c(soma(contratado, k)), c(soma(revisado, k)), c(soma(contratado, k) - soma(revisado, k))],
          ['A pagar (parcelas restantes)', c(aPagarContrato), c(aPagarRevisado), c(aPagarContrato - aPagarRevisado)],
          ...(metodoRev !== 'gauss' && k > 0 && k < e.parcelas ? [[`Saldo devedor depois da parcela ${k}`, c(contratado[k - 1].saldo), c(revisado[k - 1].saldo), c(contratado[k - 1].saldo - revisado[k - 1].saldo)]] : []),
        ] },
      { titulo: 'Parcelas (amostra)', colunas: ['Nº', 'Contrato', 'Juros', 'Revisada', 'Juros', 'Diferença'],
        linhas: idx.map((n) => [String(n), c(contratado[n - 1].parcela), c(contratado[n - 1].juros), c(revisado[n - 1].parcela), c(revisado[n - 1].juros), c(contratado[n - 1].parcela - revisado[n - 1].parcela)]) },
      ...(e.tarifas.length ? [{ titulo: 'Tarifas excluídas', colunas: ['Tarifa', 'Valor'], linhas: e.tarifas.map((t) => [t.descricao, c(t.valor_centavos)]) }] : []),
    ],
    avisos,
    fundamentos: [
      { rotulo: 'Taxa média de mercado', texto: 'STJ, REsp 1.061.530/RS (repetitivo) e Súmula 530: a taxa média divulgada pelo Banco Central é o parâmetro para aferir abusividade dos juros remuneratórios. Fonte: SGS, operações com recursos livres.' },
      { rotulo: 'Tarifas', texto: 'STJ, Temas 618, 620, 958 e 972: tarifa de cadastro só no início do relacionamento; serviços de terceiros, avaliação do bem e seguro prestamista exigem serviço efetivo e livre contratação.' },
      { rotulo: 'Fórmulas', texto: 'Price: PMT = PV·i·(1+i)^n / ((1+i)^n − 1). SAC: amortização constante PV/n. Gauss: PMT = PV·(1+i·n) / (n + i·n·(n−1)/2).' },
    ],
  };
}
