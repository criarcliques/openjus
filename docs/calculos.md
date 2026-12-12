# Cálculos do OpenJus

Etapa 1: atualização monetária e juros de mora, com multa e honorários do art. 523 do CPC e pagamentos parciais.
Fica em **Jurídico › Cálculos**. O cálculo abre em tela cheia (a barra lateral recolhe) e tem endereço próprio
(`?calculo=12`), para abrir em outra aba ou mandar o link a alguém do escritório.

## Onde está cada coisa

| Parte | Arquivo |
| --- | --- |
| Motor (puro, sem banco nem rede, só BigInt) | `api/src/calculo/numeros.js`, `regimes.js`, `atualizacao.js` |
| Índices: sincronização com o Banco Central e leitura | `api/src/indices.js` |
| Rotas | `api/src/calculos.js` |
| Tabelas | `api/migracoes/062_calculos.sql` |
| Telas | `painel/src/pages/Calculos.tsx`, `painel/src/pages/CalculoAtualizacao.tsx` |
| Testes | `api/testes/calculos.test.js` |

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
- **Sincronização ao vivo.** O formato da API do Banco Central foi conferido em 12/12/2026, mas a rotina só rodou
  contra um servidor de teste.
