# Cálculos do OpenJus

Atualização monetária e juros de mora (etapa 1) e quatro calculadoras (etapa 2): aposentadoria (tempo e regras),
rescisão trabalhista, pensão alimentícia em atraso e revisional bancária. Todo cálculo pode ser vinculado a um
cliente e a um processo e fica no histórico, com quem fez e a situação (a conferir ou conferido).
Fica em **Jurídico › Cálculos**. O cálculo abre em tela cheia (a barra lateral recolhe) e tem endereço próprio
(`?calculo=12`), para abrir em outra aba ou mandar o link a alguém do escritório.

## Onde está cada coisa

| Parte | Arquivo |
| --- | --- |
| Motor de atualização (puro, sem banco nem rede, só BigInt) | `api/src/calculo/numeros.js`, `regimes.js`, `atualizacao.js` |
| Leitor do extrato do CNIS | `api/src/calculo/cnis.js`, `painel/src/lib/cnis.ts`, `painel/scripts/copiar-ocr.mjs` |
| Calculadoras em quadro e seus formulários | `api/src/calculo/tipos.js`, `previdenciario.js`, `rescisao.js`, `alimentos.js`, `bancario.js`, `tabelas.js` |
| Índices: sincronização com o Banco Central e leitura | `api/src/indices.js` |
| Rotas | `api/src/calculos.js` |
| Tabelas | `api/migracoes/062_calculos.sql`, `063_calculos_tipos.sql` |
| Telas | `painel/src/pages/Calculos.tsx`, `CalculoAtualizacao.tsx`, `CalculoQuadro.tsx` (monta a tela a partir do catálogo) |
| Testes | `api/testes/calculos.test.js`, `api/testes/calculos-tipos.test.js`, `api/testes/cnis.test.js` |

## Convenções do motor

1. **Sem ponto flutuante.** Valores em centavos (BigInt, com seis casas internas); fatores e taxas com 18 casas. Os
   índices são guardados e lidos como texto, do jeito que a fonte publica.
2. **Correção por competência cheia**, como nas tabelas práticas dos tribunais: de uma data no mês A até uma data no
   mês B entram os índices de A até o mês anterior a B. Dentro do mesmo mês não há correção.
3. **Juros simples, pro rata por dias corridos.** A taxa de cada mês vale na proporção dos dias cobertos (o dia inicial
   conta, o final não). É a regra da Resolução CMN 5.171/2024 para a taxa legal, aplicada às demais taxas mensais.
4. **Juros sobre o principal corrigido.** Os juros já vencidos acompanham a correção dos períodos seguintes.
5. **Selic não se soma a outra correção** no mesmo período. Ela é acumulada de forma simples. Há duas convenções:
   pro rata por dias corridos (padrão) ou a da Receita Federal (meses cheios a partir do mês seguinte e 1% no mês
   final), que é a única usada no indébito tributário.
6. **Pagamento parcial** quita primeiro os juros e depois o principal (CC, art. 354), das parcelas mais antigas para
   as mais novas (CC, art. 355).
7. **Arredondamento** ao centavo só na saída, parcela por parcela. O total é a soma dos valores arredondados, para a
   memória impressa fechar.
8. **Mês ainda não divulgado** fica sem índice e vira aviso no resultado. Buraco no meio de uma série é erro.

## Regimes

### Cível
- Até 10/01/2003: índice escolhido e juros de 0,5% ao mês (CC/1916, art. 1.062).
- De 11/01/2003 a 29/08/2024, à escolha:
  - **Selic a partir da mora** (padrão): STJ, Tema 1.368. Antes da mora, só o índice de correção.
  - **Índice + juros do título**: o que a sentença fixou (por exemplo, INPC + 1% ao mês).
- De 30/08/2024 em diante: IPCA (CC, art. 389, par. único) e taxa legal (CC, art. 406, § 1º), que é lida da série
  oficial do Banco Central (SGS 29543) e não recalculada.
- **Convencionado**: índice e juros do contrato em todo o período.

### Fazenda Pública (fase anterior ao requisitório)
- Natureza previdenciária: INPC e juros de 1% ao mês até 06/2009. Calcula a partir de 09/2006.
- Servidores e empregados públicos: IPCA-E e juros de 0,5% ao mês até 06/2009. Calcula a partir de 09/2001.
- De 07/2009 a 11/2021: o mesmo índice e juros da poupança (Lei 9.494/1997, art. 1º-F).
- De 12/2021 em diante: Selic (EC 113/2021, art. 3º), sobre o principal corrigido (padrão) ou sobre o consolidado.
- De 10/09/2025 em diante (EC 136/2025): mantém a Selic (padrão) ou aplica IPCA + 2% ao ano com teto na Selic. A
  extensão do novo critério à fase anterior ao requisitório é o Tema 1.484 do STF. O resultado sempre avisa.

### Trabalhista (ADC 58 e 59)
- Do vencimento ao ajuizamento: IPCA-E e juros pela TR acumulada (Lei 8.177/1991, art. 39, caput).
- Do ajuizamento a 29/08/2024: Selic.
- De 30/08/2024 em diante: IPCA e taxa legal (Lei 14.905/2024, conforme a SDI-1 do TST).
- Não gera o arquivo `.pjc` do PJe-Calc.

### Indébito tributário federal
- Selic do mês seguinte ao pagamento até o mês anterior à restituição, mais 1% no mês da restituição
  (Lei 9.250/1995, art. 39, § 4º). A partir de 01/1996.

### Cumprimento de sentença
- Honorários de sucumbência: percentual sobre principal mais juros.
- Multa e honorários do art. 523, § 1º, do CPC: 10% cada, sobre o débito (principal, juros e honorários de sucumbência).

## Calculadoras da etapa 2

Para criar outra calculadora: escreva o motor em `api/src/calculo/`, devolvendo o formato de quadro (destaque, resumo,
tabelas, avisos, fundamentos), e registre o formulário em `tipos.js`. A tela, o salvar, a planilha e a impressão já
vêm prontos.

### Aposentadoria: tempo e regras
- Os vínculos vêm do **extrato do CNIS** ou são digitados. O leitor (`api/src/calculo/cnis.js`) trabalha sobre o texto:
  - PDF do Meu INSS: a API lê a camada de texto (pdf.js, em worker com limite de memória e de tempo).
  - PDF escaneado ou foto: o OCR roda **no navegador** (tesseract.js, com o modelo de português servido pelo próprio
    painel em `/ocr`, sem CDN) e só o texto lido vai para a API.
  - O arquivo e o texto não são guardados. A API devolve os períodos e um alerta para cada ponto de conferência
    (vínculo sem data de fim, PEXT, IEAN, recolhimento abaixo do mínimo, contribuição reduzida, benefício por
    incapacidade), e a pessoa corrige na lista antes de salvar.
  - Empregado, doméstico e avulso contam pelas datas do vínculo; sem data de fim, vale a última remuneração.
    Contribuinte individual e facultativo contam pelos meses recolhidos, sem os que estão abaixo do mínimo.
  - Os salários de cada competência vão para a lista "Salários de contribuição" e entram na média (ver
    [previdenciario.md](previdenciario.md)).
- Conta o tempo dia a dia, sem somar vínculos concomitantes; ano de 365 dias e mês de 30 na conversão do total.
- Tempo especial convertido em comum só até 13/11/2019 (fatores 1,4/1,2; 1,75/1,5; 2,33/2,0). Não aumenta a carência.
- Regras avaliadas: pontos (art. 15), idade progressiva (art. 16), pedágio de 50% (art. 17), idade (art. 18), pedágio
  de 100% (art. 20) e regra permanente, com as reduções de professor. Para cada uma: se cumpre na data de referência,
  o que falta e a data em que será cumprida (com ou sem contribuição daqui para a frente).
- Direito adquirido em 13/11/2019 é apontado em aviso.
- Renda: com os salários de contribuição, a média é calculada (correção mês a mês, teto, descarte, divisor mínimo e
  fator previdenciário no pedágio de 50%). Sem os salários, vale a média informada à mão. Detalhes e o que falta validar
  em [previdenciario.md](previdenciario.md).
- **Fora desta versão:** renda do direito adquirido (80% maiores com fator), aposentadoria especial, da pessoa com
  deficiência, rural e híbrida, benefícios por incapacidade e pensão por morte.

### Rescisão trabalhista
- Saldo de salário, aviso prévio (30 dias + 3 por ano, até 90), 13º e férias proporcionais com a projeção do aviso
  indenizado, férias vencidas (simples ou em dobro) com o terço, FGTS de 8% e multa de 40% (20% no acordo), multas dos
  arts. 467 e 477.
- Cinco motivos: sem justa causa, pedido de demissão, justa causa, acordo do art. 484-A e rescisão indireta.
- **Valores brutos.** Não desconta INSS nem IRRF e não calcula horas extras, adicionais e reflexos.

### Pensão alimentícia em atraso
- Parcelas mensais por valor fixo ou percentual do salário mínimo de cada mês (tabela em `tabelas.js`, desde 2010).
- Atualização pelo motor da etapa 1: critério legal (Selic até 29/08/2024, depois IPCA + taxa legal) ou índice e juros
  do título.
- Separa o rito da prisão (três últimas antes do ajuizamento e as que vencerem depois) do rito da penhora. Multa e
  honorários do art. 523 só sobre a penhora. Prescrição de dois anos opcional.

### Revisional bancária
- Contrato (Price ou SAC) contra a revisão (Price, SAC ou Gauss), com a taxa média do Banco Central do mês do contrato
  ou uma taxa informada, e tarifas excluídas do valor financiado.
- Taxas médias sincronizadas do SGS, em % ao mês, desde 03/2011: veículos PF (25471), crédito pessoal não consignado
  (25464), consignado INSS (25468) e veículos PJ (25447).
- Diferenças em valores históricos. Não cobre cartão, cheque especial nem financiamento imobiliário com TR.

## Índices

Fonte: API pública do Sistema Gerenciador de Séries Temporais do Banco Central, sem chave.

| Série | Código SGS |
| --- | --- |
| Selic acumulada no mês | 4390 |
| IPCA | 433 |
| INPC | 188 |
| IPCA-E | 10764 |
| IPCA-15 | 7478 |
| IGP-M | 189 |
| TR | 7811 |
| Taxa legal | 29543 |
| Meta da Selic (base dos juros da poupança) | 432 |

O servidor sincroniza alguns segundos depois de subir e confere a cada 6 horas (`INDICES_SINCRONIZAR=0` desliga). A
Selic do mês em curso só entra depois de o mês fechar. Os juros da poupança são calculados da meta da Selic do dia 1º:
acima de 8,5% ao ano, 0,5% ao mês; senão, 70% da meta, mensalizada (Lei 8.177/1991, art. 12, II).

## O que falta validar

- **Conferência com cálculos reais.** Os testes conferem a aritmética e as regras com contas feitas à parte, e um
  caso usa índices reais (IPCA e taxa legal de 2024). Falta bater com memórias de cálculo homologadas e com a
  Calculadora do Cidadão do Banco Central.
- **Convenções.** Contadorias e sistemas divergem em detalhes (pro rata, mês de início da Selic). As escolhas estão
  acima e aparecem na memória. Onde o juízo adotar outra, o resultado difere em centavos ou mais.
- **Juros da poupança.** A regra usa a meta do dia 1º de cada mês. A tabela do Manual da Justiça Federal pode diferir
  nos meses em que a meta mudou.
- **Fazenda antes de 12/2021.** Só as duas naturezas acima. Desapropriação, tributário estadual e condenações
  administrativas de 2003 a 2009 ficaram de fora.
- **Calculadoras da etapa 2.** A aritmética foi conferida com contas feitas à parte (no previdenciário, com uma
  contagem independente dia a dia). Nenhuma foi comparada com casos reais: carta de concessão do INSS, TRCT
  homologado, laudo de contadoria.
- **Leitor do CNIS.** Foi testado só com extratos inventados, montados a partir do layout conhecido do Meu INSS, em
  PDF com texto e em imagem (OCR). Não foi conferido com nenhum extrato real: layouts antigos, extratos com muitas
  páginas e fotos tortas ou escuras podem ser lidos errado ou pela metade. Por isso a conferência na tela é obrigatória.
- **Tabela do salário mínimo.** Está no código (`tabelas.js`) e precisa de uma linha nova a cada reajuste.
- **Sincronização ao vivo.** O formato da API do Banco Central foi conferido em 12/12/2026, mas a rotina só rodou
  contra um servidor de teste.
