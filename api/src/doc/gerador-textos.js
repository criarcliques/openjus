// Textos-padrão do gerador de documentos (kit do cliente). São modelos ORIGINAIS do OpenJus, em português jurídico
// corrente. Cada texto é uma marcação simples com variáveis {{ assim }}: as do catálogo (src/doc/variaveis.js) vêm do
// cadastro, e as que começam por kit_ são montadas em src/doc/gerador.js conforme as opções do escritório.
//
// Fundamentos citados (conferidos em 15/12/2026; rever se a lei mudar):
//   Procuração ......... CPC, art. 105 (poderes gerais e os especiais que precisam constar de cláusula específica)
//   Contrato ........... Lei 8.906/1994, arts. 22, § 4º (destaque), e 23 (sucumbência); Código de Ética e Disciplina
//                        da OAB (Res. 02/2015), arts. 48, § 2º (compensação), e 50 (limite da cláusula quota litis)
//   Hipossuficiência ... CPC, arts. 98, 99, § 3º, e 100, parágrafo único; Lei 7.115/1983; Código Penal, art. 299
//   Renúncia (JEF) ..... Lei 10.259/2001, arts. 3º, caput e § 2º, e 17, § 4º; STJ, Tema Repetitivo 1.030; TNU, Súmula 17
//   Outro regime ....... EC 103/2019, art. 24; Portaria 450/PRES/INSS de 2020, Anexo I (redação da Portaria 528/2020)
//
// Marcação: "# " título do documento, "## " nome de cláusula, "::centro " e "::direita " alinham o parágrafo, **negrito**, *itálico*,
// linha em branco separa parágrafos.

// Fecho: local e data, espaço para assinar, traço e nome. Linhas "::centro" seguidas formam UM parágrafo, que o PDF não
// divide entre páginas: a assinatura nunca fica sozinha numa folha, longe da data.
const FECHO = `::centro {{ kit_local_data }}.
::centro
::centro
::centro ______________________________________
::centro {{ cliente_nome }}`;

export const TEXTOS = {
  procuracao: `# PROCURAÇÃO

**OUTORGANTE:** {{ cliente_qualificacao }}.

**{{ kit_outorgados_rotulo }}:** {{ outorgados_qualificacao }}{{ kit_escritorio_frase }}.

**PODERES:** Pelo presente instrumento particular de mandato, {{ kit_o_a }} outorgante nomeia e constitui {{ kit_outorgados_como }}, a quem confere os poderes da cláusula *ad judicia et extra*, para o foro em geral, em qualquer juízo, instância ou tribunal, e perante repartições públicas, autarquias e demais órgãos e entidades da administração pública direta e indireta, podendo propor as ações cabíveis, defender {{ kit_o_a }} outorgante nas contrárias e acompanhar umas e outras até decisão final, inclusive na fase de cumprimento de sentença, praticando todos os atos necessários ao fiel desempenho do mandato{{ kit_poderes_especiais }}, nos termos do art. 105 do Código de Processo Civil.

**FINALIDADE:** {{ kit_finalidade }}.

**SUBSTABELECIMENTO:** {{ kit_substabelecimento }}.

${FECHO}`,

  contrato_honorarios: `# CONTRATO DE PRESTAÇÃO DE SERVIÇOS ADVOCATÍCIOS

**CONTRATANTE:** {{ cliente_qualificacao }}.

**{{ kit_contratados_rotulo }}:** {{ outorgados_qualificacao }}{{ kit_escritorio_frase }}.

As partes acima identificadas ajustam o presente contrato, que se rege pelas cláusulas seguintes e, no que for omisso, pela Lei nº 8.906/1994 (Estatuto da Advocacia e da OAB), pelo Código de Ética e Disciplina da OAB e pelo Código Civil.

## CLÁUSULA 1ª – DO OBJETO

A parte CONTRATADA prestará serviços advocatícios à parte CONTRATANTE para {{ kit_contrato_objeto }}, compreendendo o acompanhamento do caso até a decisão final na instância ordinária.

Parágrafo único. Recursos aos tribunais superiores, ações rescisórias e demandas diversas do objeto acima dependem de ajuste próprio entre as partes.

## CLÁUSULA 2ª – DOS HONORÁRIOS

Pelos serviços, a parte CONTRATANTE pagará honorários advocatícios contratuais assim definidos: {{ kit_honorarios_forma }}.

§ 1º. Os honorários contratuais não se confundem com os honorários de sucumbência, que pertencem à parte CONTRATADA, nos termos do art. 23 da Lei nº 8.906/1994, e não reduzem o valor aqui ajustado.

§ 2º. A parte CONTRATANTE autoriza o destaque dos honorários contratuais do valor que tiver a receber no processo, para pagamento direto à parte CONTRATADA, mediante a juntada deste contrato aos autos antes da expedição do mandado de levantamento, da requisição de pequeno valor ou do precatório, na forma do art. 22, § 4º, da Lei nº 8.906/1994.

§ 3º. A parte CONTRATANTE autoriza, ainda, a compensação dos honorários aqui ajustados com valores que a parte CONTRATADA venha a receber em seu nome, mediante prestação de contas, conforme o art. 48, § 2º, do Código de Ética e Disciplina da OAB.

§ 4º. Os honorários são devidos também quando o resultado for obtido por acordo, por reconhecimento do pedido ou por decisão administrativa proferida no curso do serviço.

§ 5º. Somados aos honorários de sucumbência, os honorários contratuais não excederão as vantagens obtidas pela parte CONTRATANTE (art. 50 do Código de Ética e Disciplina da OAB).

## CLÁUSULA 3ª – DAS DESPESAS

As despesas necessárias ao serviço, como custas, emolumentos, certidões, cópias, perícias e deslocamentos para fora da comarca, {{ kit_contrato_despesas }}, sempre com comprovação à parte CONTRATANTE.

## CLÁUSULA 4ª – DAS OBRIGAÇÕES DAS PARTES

A parte CONTRATANTE se obriga a fornecer informações e documentos verdadeiros e completos, a comparecer a perícias e audiências quando chamada e a manter atualizados os seus dados de contato. A parte CONTRATADA se obriga a atuar com zelo e diligência, a informar o andamento do caso e a guardar sigilo profissional.

## CLÁUSULA 5ª – DA NATUREZA DA OBRIGAÇÃO

A obrigação da parte CONTRATADA é de meio, e não de resultado: o êxito depende de decisão de órgão administrativo ou judicial e não é garantido.

## CLÁUSULA 6ª – DA REVOGAÇÃO E DA RENÚNCIA

Qualquer das partes pode pôr fim a este contrato mediante comunicação por escrito. Revogado o mandato pela parte CONTRATANTE sem culpa da parte CONTRATADA, ou firmado acordo sem a participação desta, são devidos os honorários proporcionais ao trabalho realizado, sem prejuízo do disposto no art. 22 da Lei nº 8.906/1994.

## CLÁUSULA 7ª – DA PROTEÇÃO DE DADOS

Os dados pessoais da parte CONTRATANTE serão tratados exclusivamente para a execução deste contrato e para o cumprimento de obrigações legais e regulatórias, nos termos da Lei nº 13.709/2018 (LGPD).

## CLÁUSULA 8ª – DO FORO

Fica eleito o foro {{ kit_contrato_foro }} para dirimir as questões oriundas deste contrato.

E, por estarem de acordo, as partes firmam o presente instrumento, em duas vias de igual teor ou por assinatura eletrônica.

${FECHO}
::centro CONTRATANTE

::centro
::centro ______________________________________
::centro {{ outorgados_nomes }}
::centro {{ kit_contratados_rotulo }}`,

  declaracao_hipossuficiencia: `# DECLARAÇÃO DE HIPOSSUFICIÊNCIA ECONÔMICA

Eu, {{ cliente_qualificacao }}, **declaro**, para os fins de direito e sob as penas da lei, que não tenho condições de pagar as custas, as despesas processuais e os honorários advocatícios sem prejuízo do meu sustento e do sustento de minha família, razão pela qual requeiro a **gratuidade da justiça**, nos termos dos arts. 98 e 99, § 3º, do Código de Processo Civil e da Lei nº 7.115/1983.

Estou ciente de que a declaração falsa me sujeita às sanções civis, administrativas e criminais previstas em lei (art. 299 do Código Penal) e de que, revogado o benefício por má-fé, responderei pelas despesas que tiver deixado de adiantar e por multa de até dez vezes o seu valor (art. 100, parágrafo único, do Código de Processo Civil).

Comprometo-me a comunicar ao juízo qualquer mudança em minha situação econômica.

${FECHO}
::centro CPF {{ cliente_cpf }}`,

  termo_renuncia: `# TERMO DE RENÚNCIA AO VALOR EXCEDENTE A 60 (SESSENTA) SALÁRIOS MÍNIMOS

{{ cliente_qualificacao }}, parte autora da ação {{ kit_renuncia_processo }}, vem, de forma **expressa**, declarar o que segue.

1. Opta por demandar perante o **Juizado Especial Federal**, cuja competência é limitada a causas de até 60 (sessenta) salários mínimos (art. 3º, *caput*, da Lei nº 10.259/2001), considerada, para esse fim, a soma das parcelas vencidas com 12 (doze) parcelas vincendas (art. 3º, § 2º, da mesma lei).

2. **Renuncia expressamente** ao valor que, na data do ajuizamento, exceder o limite de 60 (sessenta) salários mínimos, aí incluídas, sendo o caso, as prestações vincendas, como admite a tese fixada pelo Superior Tribunal de Justiça no Tema Repetitivo nº 1.030{{ kit_renuncia_valor }}.

3. Está ciente de que não se admite renúncia tácita para fins de competência no Juizado Especial Federal (Súmula nº 17 da Turma Nacional de Uniformização), de que esta renúncia é irretratável neste processo e de que ela limita o valor que poderá receber a título de parcelas vencidas até o ajuizamento.

4. Está ciente, ainda, de que, na fase de cumprimento da sentença, o valor que ultrapassar o limite para requisição de pequeno valor é pago por precatório, sendo-lhe facultado renunciar ao excedente para receber sem precatório (art. 17, § 4º, da Lei nº 10.259/2001).

5. Declara que recebeu {{ kit_do_da_advogado }} os esclarecimentos sobre as consequências desta renúncia e que a faz por livre vontade.

${FECHO}

::centro
::centro ______________________________________
::centro {{ kit_advogado_assinatura }}`,

  declaracao_outro_regime_nao: `# DECLARAÇÃO DE RECEBIMENTO DE PENSÃO OU APOSENTADORIA EM OUTRO REGIME DE PREVIDÊNCIA

Eu, {{ cliente_qualificacao }}{{ kit_nit_frase }}, **declaro**, sob as penas da lei, para fins de requerimento de benefício perante o Instituto Nacional do Seguro Social (INSS) e para o cumprimento do art. 24 da Emenda Constitucional nº 103/2019, que **NÃO RECEBO** aposentadoria nem pensão de outro regime de previdência.

Estou ciente de que devo comunicar ao INSS qualquer alteração desta situação e de que a declaração falsa me sujeita às sanções previstas em lei, inclusive à devolução dos valores recebidos indevidamente.

${FECHO}`,

  declaracao_outro_regime_sim: `# DECLARAÇÃO DE RECEBIMENTO DE PENSÃO OU APOSENTADORIA EM OUTRO REGIME DE PREVIDÊNCIA

Eu, {{ cliente_qualificacao }}{{ kit_nit_frase }}, **declaro**, sob as penas da lei, para fins de requerimento de benefício perante o Instituto Nacional do Seguro Social (INSS) e para o cumprimento do art. 24 da Emenda Constitucional nº 103/2019, que **RECEBO** {{ kit_beneficio_recebido }} de outro regime de previdência, com os seguintes dados:

Ente de origem: {{ kit_beneficio_ente }}.

Tipo de servidor: {{ kit_beneficio_servidor }}.

Data de início do benefício no outro regime: {{ kit_beneficio_inicio }}.

Órgão responsável pelo pagamento: {{ kit_beneficio_orgao }}.

Estou ciente de que a acumulação deste benefício com o que ora requeiro está sujeita às regras e às reduções do art. 24 da Emenda Constitucional nº 103/2019, de que devo comunicar ao INSS qualquer alteração desta situação e de que a declaração falsa me sujeita às sanções previstas em lei, inclusive à devolução dos valores recebidos indevidamente.

${FECHO}`,
};

// poderes que o art. 105 do CPC exige em cláusula específica, na ordem da lei
export const PODERES_ESPECIAIS = [
  'receber citação', 'confessar', 'reconhecer a procedência do pedido', 'transigir', 'desistir', 'renunciar ao direito sobre o qual se funda a ação',
  'receber e dar quitação', 'firmar compromisso', 'assinar declaração de hipossuficiência econômica',
];
// usuais na advocacia previdenciária (perante o INSS e nos Juizados Especiais Federais)
export const PODERES_PREVIDENCIARIOS = [
  'requerer, revisar e acompanhar benefícios previdenciários e assistenciais',
  'acessar os canais eletrônicos do INSS e obter extratos, o Cadastro Nacional de Informações Sociais (CNIS) e cópia de processos administrativos',
  'interpor recursos e apresentar defesas e documentos perante o INSS e o Conselho de Recursos da Previdência Social',
  'renunciar ao valor excedente a 60 (sessenta) salários mínimos para fins de competência do Juizado Especial Federal',
  'requerer a expedição e levantar requisições de pequeno valor, precatórios e alvarás',
];

/** Trechos de um parágrafo: **negrito** e *itálico* viram marcas do trecho. */
function trechos(texto) {
  const saida = [];
  for (const pedaco of texto.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g)) {
    if (!pedaco) continue;
    if (pedaco.startsWith('**') && pedaco.endsWith('**') && pedaco.length > 4) saida.push({ x: pedaco.slice(2, -2), n: true });
    else if (pedaco.startsWith('*') && pedaco.endsWith('*') && pedaco.length > 2) saida.push({ x: pedaco.slice(1, -1), i: true });
    else saida.push({ x: pedaco });
  }
  return saida;
}

/** Marcação → conteúdo de peça ({ versao, blocos }), no formato de src/pecas-doc.js. */
export function paraBlocos(marcacao) {
  const blocos = [];
  let colado = false; // a linha anterior não era vazia
  for (const bruto of marcacao.split('\n')) {
    const linha = bruto.trim();
    if (!linha) { colado = false; continue; }
    const anterior = colado ? blocos.at(-1) : null;
    // título e nome de cláusula são parágrafos em negrito, e não blocos de título: o escritório pode ter a numeração
    // automática de títulos ligada para as petições (I, II, 1.1), e ela não cabe numa procuração nem num contrato
    if (linha.startsWith('## ')) blocos.push({ t: 'p', semRecuo: true, c: [{ x: linha.slice(3), n: true }] });
    else if (linha.startsWith('# ')) blocos.push({ t: 'p', alinhar: 'centro', semRecuo: true, c: [{ x: linha.slice(2), n: true }] });
    else if (linha.startsWith('::centro ')) {
      // linhas centralizadas seguidas (traço da assinatura, nome, CPF) formam UM parágrafo com quebras de linha: assim
      // a quebra de página nunca separa o traço do nome de quem assina
      if (anterior?.alinhar === 'centro' && !anterior.c.some((t) => t.n)) anterior.c.push({ x: '\n' }, ...trechos(linha.slice(9)));
      else blocos.push({ t: 'p', alinhar: 'centro', semRecuo: true, c: trechos(linha.slice(9)) });
    } else if (linha === '::centro') { // linha em branco dentro do fecho (ou abrindo uma segunda assinatura)
      if (anterior?.alinhar === 'centro') anterior.c.push({ x: '\n' }); else blocos.push({ t: 'p', alinhar: 'centro', semRecuo: true, c: [{ x: '\n' }] });
    } else if (linha.startsWith('::direita ')) blocos.push({ t: 'p', alinhar: 'direita', semRecuo: true, c: trechos(linha.slice(10)) });
    else blocos.push({ t: 'p', c: trechos(linha) });
    colado = true;
  }
  return { versao: 1, blocos };
}
