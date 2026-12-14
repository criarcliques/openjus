// Motor de cálculo do OpenJus: regimes de atualização. Cada regime é uma lista de fases com data de início; cada fase
// diz qual índice corrige o valor e quais juros correm, antes e depois da mora (citação ou evento).
//
// Datas de corte usadas aqui e de onde vêm:
//   11/01/2003  entrada em vigor do Código Civil de 2002 (juros de 0,5% a.m. do CC/1916 até a véspera)
//   01/07/2009  Lei 11.960/2009: juros da poupança nas condenações da Fazenda (art. 1º-F da Lei 9.494/1997)
//   01/12/2021  EC 113/2021, art. 3º: Selic, uma única vez, nas condenações da Fazenda (competência 12/2021 em diante)
//   30/08/2024  Lei 14.905/2024: IPCA (art. 389, par. único, CC) e taxa legal (art. 406, § 1º, CC)
//   10/09/2025  EC 136/2025: nova redação do art. 3º da EC 113/2021, que passou a tratar só dos requisitórios
import { ErroCalculo, dataValida } from './numeros.js';

/** séries de índices que o motor conhece (o código SGS é o do Banco Central: api/src/indices.js sincroniza) */
export const SERIES = {
  selic: { nome: 'Selic (acumulada no mês)', sgs: 4390 },
  ipca: { nome: 'IPCA', sgs: 433 },
  inpc: { nome: 'INPC', sgs: 188 },
  ipca_e: { nome: 'IPCA-E', sgs: 10764 },
  ipca_15: { nome: 'IPCA-15', sgs: 7478 },
  igpm: { nome: 'IGP-M', sgs: 189 },
  igpdi: { nome: 'IGP-DI', sgs: 190 },
  tr: { nome: 'TR', sgs: 7811 },
  taxa_legal: { nome: 'Taxa legal (art. 406 do CC)', sgs: 29543 },
  juros_poupanca: { nome: 'Juros da poupança (art. 1º-F da Lei 9.494/1997)', derivada: 'selic_meta' },
};

export const REGIMES = {
  civel: 'Cível (Código Civil)',
  fazenda: 'Fazenda Pública',
  trabalhista: 'Trabalhista (ADC 58)',
  tributario: 'Indébito tributário federal',
};

const INDICES_CORRECAO = ['inpc', 'ipca', 'ipca_e', 'igpm'];
const CC_2002 = '2003-01-11';
const LEI_14905 = '2024-08-30';
const LEI_11960 = '2009-07-01';
const EC_113 = '2021-12-01';
const EC_136 = '2025-09-10';
export const CORTES = { CC_2002, LEI_14905, LEI_11960, EC_113, EC_136 };

const mesma = (r) => ({ semMora: r, comMora: r });
const SELIC = { tipo: 'selic' };

function fasesCivel(e) {
  const criterio = e.criterio || 'selic';
  if (!['selic', 'indice_juros', 'convencionado'].includes(criterio)) throw new ErroCalculo('Critério do cível inválido.');
  const indice = e.indice === 'nenhum' ? null : (e.indice || 'ipca');
  if (indice && !INDICES_CORRECAO.includes(indice)) throw new ErroCalculo('Índice de correção inválido.');
  const jurosAm = e.juros_am ?? '1';
  if (!/^\d{1,2}([.,]\d{1,6})?$/.test(String(jurosAm))) throw new ErroCalculo('Juros ao mês inválidos (use, por exemplo, 1 ou 0,5).');
  const nomeIdx = indice ? SERIES[indice].nome : 'sem correção';

  if (criterio === 'convencionado') {
    return {
      minimo: '1994-07-01',
      fases: [{
        id: 'convencionado', desde: '0000-01-01', rotulo: `Convencionado: ${nomeIdx} + ${jurosAm}% a.m.`,
        fundamento: 'Índice e juros convencionados pelas partes ou fixados no título (CC, arts. 389 e 406, ressalva da convenção).',
        semMora: { correcao: indice, juros: null }, comMora: { correcao: indice, juros: { tipo: 'fixa', am: String(jurosAm) } },
      }],
      avisos: [],
    };
  }
  const fases = [{
    id: 'cc1916', desde: '0000-01-01', rotulo: `${nomeIdx} + juros de 0,5% a.m.`,
    fundamento: 'Juros legais de 6% ao ano (CC/1916, art. 1.062), até a véspera do Código Civil de 2002.',
    semMora: { correcao: indice, juros: null }, comMora: { correcao: indice, juros: { tipo: 'fixa', am: '0.5' } },
  }];
  if (criterio === 'selic') {
    fases.push({
      id: 'selic_406', desde: CC_2002, rotulo: `Selic a partir da mora (antes dela, ${nomeIdx})`,
      fundamento: 'CC, art. 406 (redação original), lido pelo STJ no Tema 1.368: a Selic é a taxa de juros de mora das dívidas civis antes da Lei 14.905/2024, sem cumular com correção monetária.',
      semMora: { correcao: indice, juros: null }, comMora: { correcao: null, juros: SELIC },
    });
  } else {
    fases.push({
      id: 'indice_juros', desde: CC_2002, rotulo: `${nomeIdx} + juros de ${jurosAm}% a.m.`,
      fundamento: 'Critério fixado no título: correção pelo índice indicado e juros de mora simples (CC, art. 406, c/c CTN, art. 161, § 1º).',
      semMora: { correcao: indice, juros: null }, comMora: { correcao: indice, juros: { tipo: 'fixa', am: String(jurosAm) } },
    });
  }
  fases.push({
    id: 'lei_14905', desde: LEI_14905, rotulo: 'IPCA + taxa legal',
    fundamento: 'Lei 14.905/2024: correção pelo IPCA (CC, art. 389, par. único) e juros pela taxa legal (CC, art. 406, § 1º; Resolução CMN 5.171/2024: juros simples, pro rata por dias corridos).',
    semMora: { correcao: 'ipca', juros: null }, comMora: { correcao: 'ipca', juros: { tipo: 'serie', serie: 'taxa_legal' } },
  });
  const avisos = [];
  if (criterio === 'indice_juros') avisos.push('Até 29/08/2024 o cálculo usou o índice e os juros que você indicou. Se o título não fixou critério, o STJ (Tema 1.368) manda aplicar a Selic nesse período.');
  return { minimo: '1994-07-01', fases, avisos };
}

function fasesFazenda(e) {
  const natureza = e.natureza || 'previdenciaria';
  const perfil = {
    previdenciaria: { idx: 'inpc', juros: '1', minimo: '2006-09-01', nome: 'previdenciária',
      base: 'INPC (Lei 8.213/1991, art. 41-A; STJ, Tema 905) e juros de 1% a.m. até 06/2009.' },
    servidor: { idx: 'ipca_e', juros: '0.5', minimo: '2001-09-01', nome: 'servidores e empregados públicos',
      base: 'IPCA-E (STF, Tema 810; STJ, Tema 905) e juros de 0,5% a.m. (MP 2.180-35/2001) até 06/2009.' },
  }[natureza];
  if (!perfil) throw new ErroCalculo('Natureza do débito inválida (previdenciária ou servidores).');
  const consolidado = e.selic_base === 'consolidado';
  if (e.selic_base && !['principal', 'consolidado'].includes(e.selic_base)) throw new ErroCalculo('Base da Selic inválida.');
  const pos = e.pos_ec136 || 'selic';
  if (!['selic', 'ipca_2'].includes(pos)) throw new ErroCalculo('Critério posterior à EC 136/2025 inválido.');
  const idxNome = SERIES[perfil.idx].nome;
  const fases = [
    { id: 'faz_ate_2009', desde: '0000-01-01', rotulo: `${idxNome} + juros de ${perfil.juros.replace('.', ',')}% a.m.`, fundamento: perfil.base,
      semMora: { correcao: perfil.idx, juros: null }, comMora: { correcao: perfil.idx, juros: { tipo: 'fixa', am: perfil.juros } } },
    { id: 'faz_poupanca', desde: LEI_11960, rotulo: `${idxNome} + juros da poupança`,
      fundamento: 'Lei 9.494/1997, art. 1º-F (Lei 11.960/2009): juros da caderneta de poupança, simples; correção conforme STF (Tema 810) e STJ (Tema 905).',
      semMora: { correcao: perfil.idx, juros: null }, comMora: { correcao: perfil.idx, juros: { tipo: 'serie', serie: 'juros_poupanca' } } },
    { id: 'faz_selic', desde: EC_113, rotulo: `Selic (EC 113/2021)${consolidado ? ', sobre o valor consolidado' : ''}`,
      fundamento: `EC 113/2021, art. 3º (redação original): Selic, uma única vez, para correção e juros, acumulada de forma simples${consolidado ? ', sobre principal corrigido mais juros até 11/2021' : ', sobre o principal corrigido (os juros até 11/2021 ficam congelados)'}.`,
      ...mesma({ correcao: null, juros: SELIC, consolidado }) },
  ];
  const avisos = [];
  if (pos === 'ipca_2') {
    fases.push({ id: 'faz_ec136', desde: EC_136, rotulo: 'IPCA + juros de 2% a.a., limitado à Selic',
      fundamento: 'EC 113/2021, art. 3º, na redação da EC 136/2025, aplicado à fase anterior ao requisitório: IPCA e juros simples de 2% ao ano, limitados à Selic do mesmo período. A extensão a essa fase é a tese em discussão no STF (Tema 1.484).',
      ...mesma({ correcao: 'ipca', juros: { tipo: 'fixa', aa: '2' }, teto_selic: true }) });
    avisos.push('De 10/09/2025 em diante foi aplicado IPCA + 2% a.a. (limitado à Selic). A EC 136/2025 prevê esse critério para depois da expedição do requisitório; estendê-lo à fase anterior é a questão do Tema 1.484 do STF, ainda sem julgamento de mérito conhecido por este sistema.');
  } else {
    avisos.push('De 10/09/2025 em diante o cálculo manteve a Selic. A EC 136/2025 mudou o art. 3º da EC 113/2021 e o critério da fase anterior ao requisitório está em discussão no STF (Tema 1.484): confira o que o juízo do processo adota.');
  }
  avisos.push('Este cálculo vai até a data final informada, na fase anterior à expedição do precatório ou da RPV. Depois da expedição valem as regras do requisitório.');
  return { minimo: perfil.minimo, fases, avisos,
    motivoMinimo: `Para débito de natureza ${perfil.nome}, esta versão calcula a partir de ${perfil.minimo.split('-').reverse().join('/')} (antes disso o Manual da Justiça Federal usa outros índices).` };
}

function fasesTrabalhista(e) {
  const aj = e.data_ajuizamento;
  if (!dataValida(aj)) throw new ErroCalculo('Informe a data do ajuizamento da reclamação (regime trabalhista).');
  const fases = [{
    id: 'trab_pre', desde: '0000-01-01', rotulo: 'Fase pré-judicial: IPCA-E + juros pela TR',
    fundamento: 'STF, ADC 58 e 59: até o ajuizamento, IPCA-E e juros legais equivalentes à TR acumulada (Lei 8.177/1991, art. 39, caput).',
    ...mesma({ correcao: 'ipca_e', juros: { tipo: 'serie', serie: 'tr', composta: true } }),
  }];
  if (aj < LEI_14905) {
    fases.push({ id: 'trab_selic', desde: aj, rotulo: 'Fase judicial: Selic',
      fundamento: 'STF, ADC 58 e 59: a partir do ajuizamento, taxa Selic (correção e juros), acumulada de forma simples.',
      ...mesma({ correcao: null, juros: SELIC }) });
  }
  fases.push({ id: 'trab_14905', desde: aj < LEI_14905 ? LEI_14905 : aj, rotulo: 'Fase judicial: IPCA + taxa legal',
    fundamento: 'Lei 14.905/2024, conforme a SDI-1 do TST: a partir de 30/08/2024, IPCA (CC, art. 389, par. único) e juros pela taxa legal (CC, art. 406, § 1º).',
    ...mesma({ correcao: 'ipca', juros: { tipo: 'serie', serie: 'taxa_legal' } }) });
  return { minimo: '1994-07-01', fases, avisos: ['Cálculo de atualização para petição e conferência. Não gera o arquivo .pjc do PJe-Calc.'] };
}

function fasesTributario() {
  return {
    minimo: '1996-01-01',
    motivoMinimo: 'A Selic só corrige o indébito tributário federal a partir de 01/01/1996 (Lei 9.250/1995, art. 39, § 4º).',
    fases: [{ id: 'trib_selic', desde: '0000-01-01', rotulo: 'Selic simples (Lei 9.250/1995)',
      fundamento: 'Lei 9.250/1995, art. 39, § 4º: Selic acumulada mensalmente a partir do mês seguinte ao do pagamento indevido até o mês anterior ao da restituição, mais 1% no mês da restituição.',
      ...mesma({ correcao: null, juros: SELIC, excluiMesInicial: true }) }],
    avisos: [],
    selicConvencao: 'receita',
  };
}

/** Fases do regime pedido, em ordem de data. */
export function montarRegime(entrada) {
  const r = { civel: fasesCivel, fazenda: fasesFazenda, trabalhista: fasesTrabalhista, tributario: fasesTributario }[entrada.regime];
  if (!r) throw new ErroCalculo('Regime inválido (cível, fazenda, trabalhista ou tributário).');
  const m = r(entrada);
  m.fases.sort((a, b) => (a.desde < b.desde ? -1 : a.desde > b.desde ? 1 : 0));
  return m;
}

/** séries que o regime pode precisar (para carregar só o necessário) */
export function seriesDoRegime(regime) {
  const usa = new Set();
  for (const f of regime.fases) {
    for (const r of [f.semMora, f.comMora]) {
      if (r.correcao) usa.add(r.correcao);
      if (r.juros?.tipo === 'serie') usa.add(r.juros.serie);
      if (r.juros?.tipo === 'selic' || r.teto_selic) usa.add('selic');
    }
  }
  return [...usa];
}
