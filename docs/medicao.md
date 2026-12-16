# Medição de uso do piloto

Serve para decidir, com números, se o bloco de notícias jurídicas vale a pena: os advogados voltaram ao OpenJus em mais
dias? Usaram o bloco? O bloco atrasou o trabalho? Vem **desligada**, e só mede enquanto você deixar ligada.

## O que é guardado

Uma linha por pessoa e por dia em que ela usou o painel (tabela `uso_dias`, migração 080). A linha existir já é o dado
principal: aquele foi um dia ativo. O resto são contadores do dia.

| Campo | O que é |
|---|---|
| `pessoa` | Pseudônimo: HMAC do id do usuário com `USO_CHAVE`. Sem a chave, não leva a ninguém. |
| `dia` | A data, no fuso do escritório. |
| `carga_ms` | Quanto levou para a Área de trabalho aparecer, na primeira abertura do dia. |
| `trabalho_ms` | Da Área de trabalho até a pessoa abrir a primeira tela, na primeira vez do dia. |
| `prazos` | Se a tela de prazos foi aberta naquele dia. |
| `nt_exposto` | Se o bloco de notícias foi visto. |
| `nt_cliques`, `nt_lista`, `nt_filtros`, `nt_coberturas` | Quantas fontes foram abertas, quantas vezes a lista foi aberta, um filtro aplicado e uma cobertura expandida. |

**Não é guardado, nem sai do navegador:** qual matéria foi aberta, título, link, veículo, qual filtro foi escolhido,
nome das telas visitadas, id do usuário, id do escritório, nome, e-mail, IP, e nada de cliente ou de processo. A rota
recusa qualquer campo além dos previstos.

A tabela não tem coluna de escritório de propósito: num escritório de uma pessoa só, o escritório identificaria a
pessoa. Quem lê o banco sem a `USO_CHAVE` vê pseudônimos e contadores.

## Quem é medido e quando

- **Só advogados** (responsável e advogado), porque a métrica é por advogado. Secretaria e estágio não são medidos.
- **Só no painel, com login.** Token de API e chave de integração não são uso humano e não entram.
- **Dia ativo** é a primeira interação de verdade (clique ou tecla) em cada data. Página que recarrega sozinha, aba
  esquecida aberta e a coleta do servidor não contam.
- **Bloco visto** só conta com as manchetes na tela, pelo menos metade do bloco dentro da janela, a aba à vista e a
  pessoa presente naquele dia.
- **Escritório fora do piloto** tem o dia ativo e os tempos medidos (é o grupo de controle), mas nenhum uso do bloco.

Enquanto a medição está ligada, o rodapé "Fontes e critérios" da lista de notícias avisa a pessoa do que é contado.

## Ligar e desligar

No `api/.env`:

```sh
USO_MEDIR=1
USO_CHAVE=<segredo com 32 caracteres ou mais>   # por exemplo: openssl rand -hex 32
```

Sem `USO_CHAVE`, `USO_MEDIR=1` não mede nada. Reinicie a API depois de mudar.

- **Para ter linha de base**, ligue a medição duas semanas **antes** de pôr escritórios em `NOTICIAS_PAINEL`.
- **Não troque a `USO_CHAVE` no meio do piloto.** Os pseudônimos mudam e o histórico deixa de casar com as pessoas.
  Guarde a chave fora do banco e fora dos backups do banco.
- **Para parar**, tire `USO_MEDIR`. O painel deixa de enviar e a rota passa a recusar. O que já foi medido fica.
- **Para apagar tudo**, `npm run uso -- --apagar`. Linhas com mais de 180 dias saem sozinhas.

É um quarto controle, independente dos três das notícias (`docs/noticias.md`): dá para medir sem mostrar o bloco, e
mostrar o bloco sem medir.

## Relatório

```sh
cd api
npm run uso -- --piloto-desde 2027-01-04                      # duas semanas antes, quatro de piloto
npm run uso -- --piloto-desde 2027-01-04 --antes 2 --semanas 6
npm run uso -- --piloto-desde 2027-01-04 --json               # para planilha
```

O relatório sai **sempre agregado por grupo**. Não há linha por pessoa nem por escritório, e não existe rota de leitura
na API: quem consulta é quem opera o servidor.

- **Grupos:** "piloto" são os escritórios que estão em `NOTICIAS_PAINEL` no momento do relatório; "controle", os
  demais. Mantenha a lista estável durante o piloto, ou os grupos se misturam.
- **Semanas:** de sete dias, contadas a partir de `--piloto-desde`. As anteriores são a linha de base.
- **Elegíveis:** advogados ativos de escritórios ativos, cadastrados antes do fim da semana. Quem não voltou entra com
  zero dias. "Novos" são os cadastrados a partir do início do piloto; os demais são "antigos".

| Pergunta | Onde olhar |
|---|---|
| Voltaram mais vezes? | Dias ativos por advogado na semana, e a linha "Variação": piloto menos controle. |
| O bloco foi útil? | "abriram": expostos que abriram ao menos uma fonte na semana. "repetiram": em dois dias ou mais. |
| Atrapalhou a operação? | Medianas de carga e de tempo até a primeira tela, e a parcela de dias ativos com prazos, piloto contra controle. |

Com um grupo muito pequeno, o agregado diz muito sobre cada pessoa: não repasse o relatório nesse caso. Com poucos
escritórios em algum grupo o relatório avisa: trate o resultado como exploratório e converse com quem usou
e com quem ignorou o bloco. Semana em andamento aparece marcada e fica fora da variação.

## O que a medição não responde

- **Retorno de quem ainda não usa o CRM** (novos usuários sem processos no início do piloto): o relatório separa novos
  de antigos, mas não olha a carteira de processos de cada escritório.
- **Qualidade da seleção** (repetição, agrupamento errado, data errada, link fora do ar): é revisão humana semanal de
  uma amostra de grupos. Não há comando para sortear a amostra.
- **Sorteio entre piloto e controle:** quem escolhe os escritórios de `NOTICIAS_PAINEL` é você. Para o resultado valer
  como comparação, sorteie.
- **Ganho mínimo e tolerância de desempenho:** defina os dois números antes de ligar o bloco, com base nas semanas de
  linha de base.
- **Pessoas em vários aparelhos:** o servidor junta tudo no mesmo dia, então o dia ativo não duplica. O tempo de carga
  vale para o primeiro aparelho do dia.
- **Usuário desativado ou apagado** sai do relatório, inclusive das semanas passadas: as linhas dele deixam de casar
  com alguém.
