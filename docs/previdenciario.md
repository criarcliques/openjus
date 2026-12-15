# Previdenciário no OpenJus

O que já existe do plano previdenciário (especificação de 14/12/2026), onde está e o que falta validar. Complementa
[calculos.md](calculos.md).

## O que está pronto

| Parte | Arquivo |
| --- | --- |
| Tempo, carência, pontos e regras da EC 103/2019 | `api/src/calculo/previdenciario.js` |
| Média dos salários, descarte, divisor mínimo e fator previdenciário | `api/src/calculo/prev-media.js` |
| Teto do RGPS desde 1994, IPC-r, salário mínimo | `api/src/calculo/tabelas.js` |
| Leitor do CNIS (agora devolve os salários por competência) | `api/src/calculo/cnis.js` |
| Análise por cliente com períodos tipados (P1): motor | `api/src/calculo/prev-periodos.js` |
| Análise por cliente (P1): rotas, tabelas e tela | `api/src/rotas-previdenciario.js`, `api/migracoes/076_prev_analises.sql`, `painel/src/pages/Previdenciario.tsx` |
| Testes | `api/testes/prev-media.test.js`, `prev-periodos.test.js`, `calculos-tipos.test.js`, `cnis.test.js`, `openjus-v2.test.js` |

## Análise com períodos tipados (P1)

A análise fica guardada por cliente (tela Processos, Previdenciário). Importar o CNIS cria os períodos com a categoria
sugerida, a origem e os alertas; a pessoa edita e salva, e o servidor refaz a contagem a cada gravação.

- **Categorias:** empregado, doméstico, avulso, contribuinte individual, facultativo, segurado especial, professor,
  benefício por incapacidade, aposentadoria por invalidez, salário-maternidade, serviço militar, RPPS com CTC e
  exterior com acordo.
- **Benefício por incapacidade** (espécies 31, 91, 32 e 92 do CNIS) só conta, como tempo e carência, quando há
  contribuição antes e depois (Lei 8.213/1991, art. 55, II; STF, Tema 1.125). Benefício sem data de fim não conta.
- **Tempo especial:** fatores do Decreto 3.048/1999, art. 70, ou fator personalizado com até duas casas e justificativa
  obrigatória. Conversão só até 13/11/2019. Em dias com mais de um período, vale o maior fator.
- **Rural:** os meses até 10/1991 contam como tempo, não como carência. De 11/1991 em diante o período é contado e
  recebe o alerta de que, para tempo de contribuição, depende de recolhimento ou indenização.
- **Origem e justificativa:** período que não vem do CNIS (carteira, CTC, decisão, digitação) pede justificativa.
- **Histórico:** toda inclusão, alteração e remoção de período fica em `prev_periodos_historico`, com quem, quando,
  antes e depois. Mexer em período ou em premissa devolve a análise para "a conferir".
- **Regras:** os períodos contados alimentam a calculadora de regras (`previdenciario.js`); um teste exige que o tempo e
  a carência das duas contas sejam iguais.

O que o P1 ainda não faz: conversão entre períodos com e sem deficiência (Decreto 3.048/1999, art. 70-E; os dias são
só contados por grau), exclusão automática de contribuição de 11% ou 5% das regras por tempo (há o alerta), edição dos
salários na tela (os do CNIS ficam guardados e entram na média), qualidade de segurado, e os 20 casos-ouro conferidos
por especialista que o critério de aceite pede.

## Como a média é calculada

1. **Período de cálculo:** de 07/1994 ao mês anterior à data de referência (DER).
2. **Salários do mesmo mês** em vínculos diferentes somam, e a soma é limitada ao teto da competência.
3. **Correção:** o salário da competência M leva os índices de M até o mês anterior ao do benefício. Índice de cada mês:
   IPC-r (07/1994 a 06/1995), INPC (07/1995 a 04/1996), IGP-DI (05/1996 a 01/2004) e INPC (02/2004 em diante). INPC e
   IGP-DI vêm do Banco Central (SGS 188 e 190); o IPC-r está em `tabelas.js`.
4. **Média de 100%** dos salários (EC 103/2019, art. 26). Divisor mínimo de 108 para quem se filiou até 07/1994 e tem
   data de referência a partir de 05/05/2022 (Lei 8.213/1991, art. 135-A).
5. **Descarte** (art. 26, § 6º): para cada regra, o motor testa descartar os menores salários, um a um, enquanto a
   regra continua cumprida na mesma data, e fica com a maior renda. Cada competência descartada vale 30 dias a menos de
   tempo e um mês a menos de carência.
6. **Renda:** média (até o teto da DER) × coeficiente da regra, entre o salário mínimo e o teto da DER.
7. **Pedágio de 50%:** média × fator previdenciário. A expectativa de sobrevida é informada pela pessoa, porque a tábua
   do IBGE ainda não está carregada no sistema.
8. **Último mês sem índice divulgado** fica sem correção e vira aviso. Buraco no meio da série é erro.

## O que falta validar

Nada aqui foi conferido com caso real. Antes de usar em petição, compare com a carta de concessão ou a simulação do INSS.

- **Casos-ouro:** nenhuma carta de concessão real foi reproduzida. É a Fase 0 do plano e depende de um(a) previdenciarista.
- **Índices de 1994 a 2004:** a sequência IPC-r, INPC e IGP-DI precisa ser conferida com as portarias mensais de
  fatores. O IPC-r de 11 e 12/1994 fecha com o acumulado publicado pelo IBGE (35,30% em doze meses), mas não foi
  conferido mês a mês no boletim.
- **Teto do RGPS:** cada linha cita a norma, mas os valores foram conferidos contra uma tabela consolidada, não contra
  o texto de cada portaria.
- **Média dos 80% maiores:** o arredondamento do número de salários (fração desprezada) precisa de confirmação. A função
  existe, mas a renda do direito adquirido ainda não usa.
- **Descarte:** a equivalência "uma competência = 30 dias" é aproximação.
- **Datas anteriores a 2010:** a média com salários não é calculada (a tabela do salário mínimo começa em 2010).

## O que ainda não foi feito do plano

Aposentadoria especial, da pessoa com deficiência, rural e
híbrida (P3), carta de concessão e DIB inteligente (P4), relatório com cabeçalho do escritório (P5), tabela de
indicadores do CNIS (P6), extensão do Meu INSS (P7), requerimento administrativo e e-mail do cliente (P8), análises com
IA (P9), documentos previdenciários (P10), tábua do IBGE carregada, renda do direito adquirido, atrasados e
RPV × precatório (D4), planejamento (D5), petição gerada da análise (D6), revisões (D7), BPC (D8), incapacidade e
pensão (D9) e antecipação opt-in (Fase 6).
