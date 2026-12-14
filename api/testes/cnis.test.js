// Testes do leitor do extrato do CNIS. Os textos imitam o que sai da camada de texto do PDF do Meu INSS e o que um OCR
// devolve (linhas quebradas, acento perdido). São extratos inventados: o leitor ainda não foi conferido com
// extratos reais.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerCnis, periodosDoCnis } from '../src/calculo/cnis.js';
import { ErroCalculo } from '../src/calculo/numeros.js';

const EXTRATO = `
CNIS - Cadastro Nacional de Informações Sociais
Extrato Previdenciário
Página 1 de 2
Identificação do Filiado
NIT: 123.45678.90-1 CPF: 111.222.333-44 Nome: MARIA DA SILVA SOUZA Data de nascimento: 20/05/1968
Nome da mãe: ANA DA SILVA
Relações Previdenciárias
Seq. NIT Código Emp. Origem do Vínculo Matrícula do Trabalhador Tipo Filiado no Vínculo Data Início Data Fim Últ. Remun. Indicadores
1 123.45678.90-1 12.345.678/0001-90 TECELAGEM BOA VISTA LTDA Empregado ou Agente Público 01/03/1990 28/02/2005 02/2005
Remunerações
Competência Remuneração Indicadores Competência Remuneração Indicadores Competência Remuneração Indicadores
07/1994 350,00 08/1994 350,00 09/1994 355,10
01/2005 1.250,00 02/2005 1.250,00
2 123.45678.90-1 98.765.432/0001-10 METALURGICA SAO JORGE
INDUSTRIA E COMERCIO S.A. Empregado ou Agente Público
02/01/2006 03/2019 IEAN PEXT
Remunerações
Competência Remuneração Indicadores
01/2019 3.100,00 IEAN 02/2019 3.100,00 IEAN 03/2019 3.200,50 IEAN
Página 2 de 2
3 123.45678.90-1 RECOLHIMENTO Contribuinte Individual 01/06/2019 31/12/2020
Remunerações
Competência Data Pgto. Contribuição Salário Contribuição Indicadores
06/2019 15/07/2019 199,60 998,00
07/2019 15/08/2019 199,60 998,00
08/2019 15/09/2019 100,00 500,00 PREC-MENOR-MIN
10/2019 15/11/2019 199,60 998,00 IREC-LC123
11/2019 16/12/2019 199,60 998,00 IREC-LC123
4 123.45678.90-1 6123456789 Benefício 31 - AUXILIO DOENCA PREVIDENCIARIO 10/01/2021 30/06/2021 CESSADO
5 123.45678.90-1 11.222.333/0001-44 PADARIA DO BAIRRO ME Empregado ou Agente Público 01/08/2021
Legenda de indicadores
PEXT Pendência de vínculo extemporâneo não tratado 01/01/1900 99,99
`;

test('CNIS: identifica o segurado, os vínculos, as remunerações e o benefício', () => {
  const c = lerCnis(EXTRATO);
  assert.deepEqual(c.segurado, { nome: 'MARIA DA SILVA SOUZA', cpf: '111.222.333-44', nit: '123.45678.90-1', data_nascimento: '1968-05-20', nome_mae: 'ANA DA SILVA' });
  assert.equal(c.vinculos.length, 4);
  const [v1, v2, v3, v5] = c.vinculos;
  assert.deepEqual([v1.seq, v1.tipo, v1.cnpj, v1.origem, v1.inicio, v1.fim, v1.ultima_remuneracao], [1, 'empregado', '12.345.678/0001-90', 'TECELAGEM BOA VISTA LTDA', '1990-03-01', '2005-02-28', '2005-02']);
  assert.equal(v1.remuneracoes.length, 5);
  assert.deepEqual(v1.remuneracoes[2], { competencia: '1994-09', valor_centavos: 35510, indicadores: [] });
  assert.equal(v1.remuneracoes[4].valor_centavos, 125000);
  // nome do empregador em duas linhas e datas na linha de baixo; vínculo sem data de fim
  assert.deepEqual([v2.origem, v2.inicio, v2.fim, v2.ultima_remuneracao], ['METALURGICA SAO JORGE INDUSTRIA E COMERCIO S.A.', '2006-01-02', null, '2019-03']);
  assert.deepEqual(v2.indicadores.sort(), ['IEAN', 'PEXT']);
  assert.deepEqual(v2.remuneracoes[2], { competencia: '2019-03', valor_centavos: 320050, indicadores: ['IEAN'] });
  // contribuinte individual: o valor é o salário de contribuição (o segundo), não a contribuição paga
  assert.equal(v3.tipo, 'contribuinte_individual');
  assert.deepEqual(v3.remuneracoes.map((r) => [r.competencia, r.valor_centavos]), [['2019-06', 99800], ['2019-07', 99800], ['2019-08', 50000], ['2019-10', 99800], ['2019-11', 99800]]);
  assert.deepEqual(v3.remuneracoes[2].indicadores, ['PREC-MENOR-MIN']);
  assert.deepEqual([v5.seq, v5.origem, v5.inicio, v5.fim], [5, 'PADARIA DO BAIRRO ME', '2021-08-01', null]);
  assert.deepEqual(c.beneficios, [{ seq: 4, nb: '6123456789', especie: '31', descricao: 'AUXILIO DOENCA PREVIDENCIARIO', inicio: '2021-01-10', fim: '2021-06-30', situacao: 'CESSADO' }]);
});

test('CNIS: vira períodos de contagem, com um alerta para cada coisa que pede conferência', () => {
  const { periodos, alertas, resumo, salarios } = periodosDoCnis(lerCnis(EXTRATO));
  // salários por competência, em ordem, para a média (uma linha por mês)
  assert.ok(salarios.length > 0 && salarios.every((x, i) => /^\d{4}-\d{2}$/.test(x.competencia) && x.valor_centavos > 0 && (i === 0 || salarios[i - 1].competencia < x.competencia)));
  assert.deepEqual(periodos.map((p) => [p.seq, p.inicio, p.fim]), [
    [1, '1990-03-01', '2005-02-28'],
    [2, '2006-01-02', '2019-03-31'],      // sem data de fim: última remuneração
    [3, '2019-06-01', '2019-07-31'],      // recolhimentos em sequência
    [3, '2019-10-01', '2019-11-30'],      // agosto ficou de fora (abaixo do mínimo); setembro não foi recolhido
    [5, '2021-08-01', null],              // sem fim e sem remuneração: até a data de referência
  ]);
  assert.deepEqual(resumo, { vinculos: 4, beneficios: 1, periodos: 5, competencias: 13 });
  const tem = (trecho) => alertas.some((a) => a.texto.includes(trecho));
  assert.ok(tem('Seq. 2') && tem('sem data de fim. Usei a última remuneração (03/2019)'));
  assert.ok(tem('IEAN') && tem('PEXT'));
  assert.ok(tem('1 competência(s) com recolhimento abaixo do mínimo'));
  assert.ok(tem('IREC-LC123'));
  assert.ok(tem('Benefício 31') && tem('Tema 1.125'));
  assert.ok(tem('Seq. 5') && tem('sem data de fim e sem remuneração'));
  assert.equal(alertas.find((a) => a.texto.includes('IEAN')).nivel, 'info');
});

test('CNIS: texto de OCR (sem acento, NIT com vírgula, colunas coladas) e arquivos que não são extrato', () => {
  const ocr = `CNIS - Cadastro Nacional de Informacoes Sociais
Extrato Previdenciario
NIT: 123.45678.90-1 CPF: 111.222.333-44 Nome: JOSE PEREIRA Data de nascimento: 03/11/1975
Relacoes Previdenciarias
1 123,45678,90-1 12.345.678/0001-90 CONSTRUTORA ALFA LTDA Empregado ou Agente Publico 05/02/2001 17/09/2008 09/2008
Remuneracoes
02/2001 400,00 03/2001 400,00 04/2001 412,36
2 123 45678 90 - 1 RECOLHIMENTO Facultatívo 01/01/2010 31/03/2010
01/2010 11/02/2010 56,10 510,00 02/2010 12/03/2010 56,10 510,00 03/2010 12/04/2010 56,10 510,00`;
  const c = lerCnis(ocr);
  assert.equal(c.segurado.data_nascimento, '1975-11-03');
  assert.deepEqual(c.vinculos.map((v) => [v.seq, v.tipo, v.inicio, v.fim, v.remuneracoes.length]), [[1, 'empregado', '2001-02-05', '2008-09-17', 3], [2, 'facultativo', '2010-01-01', '2010-03-31', 3]]);
  assert.equal(c.vinculos[1].remuneracoes[0].valor_centavos, 51000);
  assert.deepEqual(periodosDoCnis(c).periodos.map((p) => [p.inicio, p.fim]), [['2001-02-05', '2008-09-17'], ['2010-01-01', '2010-03-31']]);
  // "Indivídual" com acento inventado pelo OCR continua sendo contribuinte individual (conta pelos recolhimentos)
  const ci = lerCnis('Extrato Previdenciario CNIS\n1 123.45678.90-1 RECOLHIMENTO Contribuinte Indivídual 01/06/2019 31/12/2019\n06/2019 15/07/2019 199,60 998,00\n07/2019 15/08/2019 199,60 998,00');
  assert.deepEqual([ci.vinculos[0].tipo, ci.vinculos[0].origem], ['contribuinte_individual', 'RECOLHIMENTO']);
  assert.deepEqual(periodosDoCnis(ci).periodos.map((p) => [p.inicio, p.fim]), [['2019-06-01', '2019-07-31']]);
  // data impossível lida pelo OCR não vira data; vínculo com fim antes do início não entra e avisa
  const ruim = lerCnis(`Extrato Previdenciario CNIS\nRelacoes Previdenciarias\n1 123.45678.90-1 EMPRESA X Empregado 31/02/2001 10/01/2000\n2 123.45678.90-1 EMPRESA Y Empregado 10/05/2010 01/05/2010`);
  const pr = periodosDoCnis(ruim);
  assert.deepEqual(pr.periodos.map((p) => [p.seq, p.inicio, p.fim]), [[1, '2000-01-10', null]]);
  assert.ok(pr.alertas.some((a) => a.nivel === 'bloqueia' && a.texto.includes('Seq. 2')));
  assert.throws(() => lerCnis(''), ErroCalculo);
  assert.throws(() => lerCnis('Contrato de prestação de serviços entre as partes abaixo qualificadas, com prazo de doze meses.'), /não parece um extrato do CNIS/);
  assert.throws(() => lerCnis('CNIS - Cadastro Nacional de Informações Sociais\nExtrato Previdenciário\nNenhuma relação previdenciária encontrada para o filiado.'), /nenhum vínculo/);
});
