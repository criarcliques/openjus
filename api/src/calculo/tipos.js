// Motor de cálculo do OpenJus: catálogo das calculadoras "em quadro". Cada uma traz o formulário (o painel monta a
// tela a partir dele), as séries de índices de que precisa e a função que calcula.
//
// Tipos de campo: data, mes (AAAA-MM), dinheiro (o painel manda centavos), numero, percentual (texto), opcao,
// sim_nao e lista (linhas com subcampos). `se` mostra o campo só quando outro campo tem um dos valores.
import { calcularRescisao, MOTIVOS } from './rescisao.js';
import { calcularAlimentos } from './alimentos.js';
import { calcularBancario, SERIES_TAXAS } from './bancario.js';
import { calcularPrevidenciario } from './previdenciario.js';
import { SERIES_PREV } from './prev-media.js';

const INDICES = [{ id: 'inpc', nome: 'INPC' }, { id: 'ipca', nome: 'IPCA' }, { id: 'ipca_e', nome: 'IPCA-E' }, { id: 'igpm', nome: 'IGP-M' }];

export const TIPOS = {
  previdenciario: {
    nome: 'Aposentadoria: tempo e regras',
    resumo: 'Conta tempo, carência e pontos, verifica cada regra da reforma e diz quando cada uma será cumprida.',
    series: SERIES_PREV,
    calcular: (e, indices) => calcularPrevidenciario(e, indices),
    campos: [
      { grupo: 'Segurado', id: 'sexo', rotulo: 'Sexo', tipo: 'opcao', padrao: 'F', opcoes: [{ id: 'F', nome: 'Mulher' }, { id: 'M', nome: 'Homem' }] },
      { grupo: 'Segurado', id: 'data_nascimento', rotulo: 'Nascimento', tipo: 'data', obrigatorio: true },
      { grupo: 'Segurado', id: 'der', rotulo: 'Data de referência (DER)', tipo: 'data', padrao: 'hoje', obrigatorio: true },
      { grupo: 'Segurado', id: 'professor', rotulo: 'Professor(a) da educação infantil, fundamental ou médio', tipo: 'sim_nao', padrao: false },
      { grupo: 'Segurado', id: 'projetar', rotulo: 'Projetar com contribuição contínua daqui para a frente', tipo: 'sim_nao', padrao: true },
      { grupo: 'Segurado', id: 'salario_beneficio_centavos', rotulo: 'Média dos salários de contribuição (opcional)', tipo: 'dinheiro', ajuda: 'Só se você já tem a média. Com os salários preenchidos abaixo, a média é calculada e este campo é ignorado.' },
      { grupo: 'Segurado', id: 'expectativa_sobrevida', rotulo: 'Expectativa de sobrevida, em anos (opcional)', tipo: 'percentual', ajuda: 'Só para o pedágio de 50%: é a da tábua do IBGE em vigor na data de referência, para a idade do segurado (por exemplo, 22,5).' },
      { grupo: 'Vínculos e períodos de contribuição', id: 'vinculos', tipo: 'lista', rotulo: 'Vínculo', minimo: 1, ajuda: 'Vêm do extrato do CNIS importado acima, ou digite como está na carteira. Sem data de fim, conta até a data de referência. Períodos sobrepostos contam uma vez só.',
        colunas: [
          { id: 'inicio', rotulo: 'Início', tipo: 'data' }, { id: 'fim', rotulo: 'Fim', tipo: 'data' },
          { id: 'tipo', rotulo: 'Tipo', tipo: 'opcao', padrao: 'comum', opcoes: [{ id: 'comum', nome: 'Comum' }, { id: 'especial_25', nome: 'Especial 25 anos' }, { id: 'especial_20', nome: 'Especial 20 anos' }, { id: 'especial_15', nome: 'Especial 15 anos' }] },
          { id: 'descricao', rotulo: 'Empregador ou descrição', tipo: 'texto' },
        ] },
      { grupo: 'Salários de contribuição', id: 'salarios', tipo: 'lista', rotulo: 'Salário', minimo: 0, ajuda: 'Vêm do extrato do CNIS importado acima, ou digite mês a mês. Entram os de 07/1994 em diante. Dois salários no mesmo mês são somados, até o teto.',
        colunas: [{ id: 'competencia', rotulo: 'Competência', tipo: 'mes' }, { id: 'valor_centavos', rotulo: 'Salário de contribuição (R$)', tipo: 'dinheiro' }] },
    ],
  },
  rescisao: {
    nome: 'Rescisão trabalhista',
    resumo: 'Saldo, aviso prévio proporcional, 13º, férias com o terço, FGTS e multa, conforme o motivo do desligamento.',
    series: [],
    calcular: (e) => calcularRescisao(e),
    campos: [
      { grupo: 'Contrato', id: 'motivo', rotulo: 'Motivo do desligamento', tipo: 'opcao', padrao: 'sem_justa_causa', opcoes: Object.entries(MOTIVOS).map(([id, nome]) => ({ id, nome })) },
      { grupo: 'Contrato', id: 'data_admissao', rotulo: 'Admissão', tipo: 'data', obrigatorio: true },
      { grupo: 'Contrato', id: 'data_desligamento', rotulo: 'Desligamento (último dia trabalhado)', tipo: 'data', obrigatorio: true },
      { grupo: 'Contrato', id: 'aviso', rotulo: 'Aviso prévio', tipo: 'opcao', padrao: 'indenizado', se: { campo: 'motivo', em: ['sem_justa_causa', 'indireta', 'acordo'] }, opcoes: [{ id: 'indenizado', nome: 'Indenizado' }, { id: 'trabalhado', nome: 'Trabalhado' }] },
      { grupo: 'Contrato', id: 'aviso', rotulo: 'Aviso prévio do empregado', tipo: 'opcao', padrao: 'cumprido', se: { campo: 'motivo', em: ['pedido_demissao'] }, opcoes: [{ id: 'cumprido', nome: 'Cumprido' }, { id: 'nao_cumprido', nome: 'Não cumprido (desconta)' }, { id: 'dispensado', nome: 'Dispensado pelo empregador' }] },
      { grupo: 'Remuneração', id: 'salario_centavos', rotulo: 'Salário mensal (R$)', tipo: 'dinheiro', obrigatorio: true },
      { grupo: 'Remuneração', id: 'media_variaveis_centavos', rotulo: 'Média de variáveis (R$)', tipo: 'dinheiro', ajuda: 'Média mensal de horas extras, comissões e adicionais habituais.' },
      { grupo: 'Férias e FGTS', id: 'ferias_vencidas', rotulo: 'Períodos de férias vencidas', tipo: 'opcao', padrao: '0', numero: true, opcoes: [{ id: '0', nome: 'Nenhum' }, { id: '1', nome: '1' }, { id: '2', nome: '2' }] },
      { grupo: 'Férias e FGTS', id: 'ferias_dobro', rotulo: 'Desses, em dobro (art. 137)', tipo: 'opcao', padrao: '0', numero: true, opcoes: [{ id: '0', nome: 'Nenhum' }, { id: '1', nome: '1' }, { id: '2', nome: '2' }] },
      { grupo: 'Férias e FGTS', id: 'saldo_fgts_centavos', rotulo: 'Saldo do FGTS no extrato (R$)', tipo: 'dinheiro', ajuda: 'Sem o saldo, a multa usa uma estimativa.' },
      { grupo: 'Multas', id: 'multa_477', rotulo: 'Multa do art. 477, § 8º (rescisão paga fora do prazo)', tipo: 'sim_nao', padrao: false },
      { grupo: 'Multas', id: 'multa_467', rotulo: 'Multa do art. 467 (verbas incontroversas não pagas na audiência)', tipo: 'sim_nao', padrao: false },
    ],
  },
  alimentos: {
    nome: 'Pensão alimentícia em atraso',
    resumo: 'Parcelas vencidas atualizadas, pagamentos abatidos e a separação entre rito da prisão e rito da penhora.',
    series: ['selic', 'ipca', 'inpc', 'ipca_e', 'igpm', 'taxa_legal'],
    calcular: (e, indices) => calcularAlimentos(e, indices),
    campos: [
      { grupo: 'Pensão', id: 'base', rotulo: 'Como a pensão foi fixada', tipo: 'opcao', padrao: 'salario_minimo', opcoes: [{ id: 'salario_minimo', nome: 'Percentual do salário mínimo' }, { id: 'fixo', nome: 'Valor fixo' }] },
      { grupo: 'Pensão', id: 'percentual_sm', rotulo: 'Percentual do salário mínimo (%)', tipo: 'percentual', padrao: '30', se: { campo: 'base', em: ['salario_minimo'] } },
      { grupo: 'Pensão', id: 'valor_centavos', rotulo: 'Valor mensal (R$)', tipo: 'dinheiro', se: { campo: 'base', em: ['fixo'] } },
      { grupo: 'Pensão', id: 'dia_vencimento', rotulo: 'Dia do vencimento', tipo: 'numero', padrao: '10', numero: true },
      { grupo: 'Período em atraso', id: 'mes_inicial', rotulo: 'Primeiro mês não pago', tipo: 'mes', obrigatorio: true },
      { grupo: 'Período em atraso', id: 'mes_final', rotulo: 'Último mês não pago', tipo: 'mes', obrigatorio: true },
      { grupo: 'Período em atraso', id: 'data_ajuizamento', rotulo: 'Ajuizamento da execução', tipo: 'data', ajuda: 'Separa as três últimas parcelas (prisão) das anteriores (penhora).' },
      { grupo: 'Período em atraso', id: 'data_final', rotulo: 'Atualizar até', tipo: 'data', padrao: 'hoje', obrigatorio: true },
      { grupo: 'Atualização', id: 'criterio', rotulo: 'Critério', tipo: 'opcao', padrao: 'legal', opcoes: [{ id: 'legal', nome: 'Legal: Selic até 29/08/2024, depois IPCA + taxa legal' }, { id: 'indice_juros', nome: 'Índice + juros fixados no título' }] },
      { grupo: 'Atualização', id: 'indice', rotulo: 'Índice', tipo: 'opcao', padrao: 'inpc', opcoes: INDICES, se: { campo: 'criterio', em: ['indice_juros'] } },
      { grupo: 'Atualização', id: 'juros_am', rotulo: 'Juros (% ao mês)', tipo: 'percentual', padrao: '1', se: { campo: 'criterio', em: ['indice_juros'] } },
      { grupo: 'Atualização', id: 'prescricao', rotulo: 'Excluir parcelas com mais de 2 anos (prescrição)', tipo: 'sim_nao', padrao: false, ajuda: 'Não marque se o credor é absolutamente incapaz: contra ele a prescrição não corre.' },
      { grupo: 'Atualização', id: 'multa_523', rotulo: 'Multa de 10% sobre o rito da penhora (art. 523, § 1º)', tipo: 'sim_nao', padrao: false },
      { grupo: 'Atualização', id: 'honorarios_523', rotulo: 'Honorários de 10% sobre o rito da penhora (art. 523, § 1º)', tipo: 'sim_nao', padrao: false },
      { grupo: 'Pagamentos feitos no período', id: 'pagamentos', tipo: 'lista', rotulo: 'Pagamento', minimo: 0,
        colunas: [{ id: 'data', rotulo: 'Data', tipo: 'data' }, { id: 'valor_centavos', rotulo: 'Valor pago (R$)', tipo: 'dinheiro' }] },
    ],
  },
  bancario: {
    nome: 'Revisional bancária',
    resumo: 'Contrato e revisão lado a lado: taxa média do Banco Central, Price, SAC ou Gauss, e expurgo de tarifas.',
    series: Object.keys(SERIES_TAXAS),
    calcular: (e, indices) => calcularBancario(e, indices),
    campos: [
      { grupo: 'Contrato', id: 'valor_financiado_centavos', rotulo: 'Valor financiado (R$)', tipo: 'dinheiro', obrigatorio: true },
      { grupo: 'Contrato', id: 'taxa_am', rotulo: 'Taxa do contrato (% ao mês)', tipo: 'percentual', obrigatorio: true },
      { grupo: 'Contrato', id: 'parcelas', rotulo: 'Número de parcelas', tipo: 'numero', numero: true, obrigatorio: true },
      { grupo: 'Contrato', id: 'parcelas_pagas', rotulo: 'Parcelas já pagas', tipo: 'numero', numero: true, padrao: '0' },
      { grupo: 'Contrato', id: 'data_contrato', rotulo: 'Data do contrato', tipo: 'data', obrigatorio: true },
      { grupo: 'Contrato', id: 'sistema', rotulo: 'Sistema de amortização', tipo: 'opcao', padrao: 'price', opcoes: [{ id: 'price', nome: 'Tabela Price (parcelas iguais)' }, { id: 'sac', nome: 'SAC (parcelas decrescentes)' }] },
      { grupo: 'Revisão', id: 'taxa_revisada', rotulo: 'Taxa revisada', tipo: 'opcao', padrao: 'media', opcoes: [{ id: 'media', nome: 'Taxa média do Banco Central no mês do contrato' }, { id: 'informada', nome: 'Informar a taxa' }] },
      { grupo: 'Revisão', id: 'modalidade', rotulo: 'Modalidade', tipo: 'opcao', padrao: 'tm_veiculos_pf', se: { campo: 'taxa_revisada', em: ['media'] }, opcoes: Object.entries(SERIES_TAXAS).map(([id, s]) => ({ id, nome: s.nome.replace('Taxa média: ', '') })) },
      { grupo: 'Revisão', id: 'taxa_revisada_am', rotulo: 'Taxa revisada (% ao mês)', tipo: 'percentual', se: { campo: 'taxa_revisada', em: ['informada'] } },
      { grupo: 'Revisão', id: 'metodo', rotulo: 'Método da revisão', tipo: 'opcao', padrao: 'mesmo', opcoes: [{ id: 'mesmo', nome: 'O mesmo do contrato' }, { id: 'price', nome: 'Tabela Price' }, { id: 'sac', nome: 'SAC' }, { id: 'gauss', nome: 'Gauss (juros simples)' }] },
      { grupo: 'Revisão', id: 'restituicao', rotulo: 'Devolução do que foi pago a maior', tipo: 'opcao', padrao: 'simples', opcoes: [{ id: 'simples', nome: 'Simples' }, { id: 'dobro', nome: 'Em dobro (CDC, art. 42)' }] },
      { grupo: 'Tarifas a excluir do valor financiado', id: 'tarifas', tipo: 'lista', rotulo: 'Tarifa', minimo: 0, ajuda: 'Seguro prestamista sem opção, tarifa de avaliação sem laudo, serviços de terceiros, registro.',
        colunas: [{ id: 'descricao', rotulo: 'Tarifa', tipo: 'texto' }, { id: 'valor_centavos', rotulo: 'Valor (R$)', tipo: 'dinheiro' }] },
    ],
  },
};

/** o que o painel precisa para montar as telas (sem as funções) */
export function catalogo() {
  return Object.entries(TIPOS).map(([id, t]) => ({ id, nome: t.nome, resumo: t.resumo, campos: t.campos }));
}
