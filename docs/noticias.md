# Notícias jurídicas

Manchetes do Direito, coletadas pelo RSS dos veículos, para o advogado ver no painel o que saiu de relevante e abrir a
matéria no site de origem. Este documento cobre a **etapa 1: coleta e catálogo**. As rotas da API, a seleção dos
destaques e o bloco na Área de trabalho vêm nas etapas seguintes.

## O que é guardado

Só o índice: título em texto simples, veículo, link, data de publicação, o identificador da matéria no veículo (quando
há) e as categorias que o canal informa. Resumo, corpo, imagem, autor e HTML são descartados na leitura do RSS. A
página da matéria nunca é baixada. Nada disso se relaciona com clientes, processos ou mensagens do escritório.

As tabelas (`noticias_canais`, `noticias_artigos`, `noticias_origens`, migração 079) são globais: uma coleta serve a
todos os escritórios da instalação, e o painel só lê o banco. Abrir o painel nunca dispara consulta aos veículos.

## Ligar

A coleta vem **desligada**. No `api/.env`:

```sh
NOTICIAS_COLETAR=1
# opcional: quais canais (vazio = STJ e Agência Câmara)
NOTICIAS_CANAIS=
```

Com `NOTICIAS_COLETAR=1` o servidor confere uma vez por minuto e consulta só o canal que está na hora (15 ou 20 minutos
por canal). Para pausar a coleta, tire a variável e reinicie: o que já foi coletado continua no banco.

`NOTICIAS_CANAIS` recebe os ids separados por vírgula e vale como lista exata: é como se liga um canal que depende de
autorização e como se desliga um dos canais de padrão.

## Comando

```sh
cd api
npm run noticias                          # uma rodada: os canais ligados que estão na hora
npm run noticias -- --canal stj           # só este canal, agora
npm run noticias -- --canal stj --ensaio  # homologação: consulta e confere, sem gravar nada
npm run noticias -- --situacao            # como está cada canal
npm run noticias -- --retirar <id|url>    # tira uma matéria do ar e impede que volte
npm run noticias -- --reativar <canal>    # volta a coletar um canal suspenso
```

O resumo traz contagens, motivos de descarte e datas, nunca o título das matérias. O ensaio mostra também até dez
endereços de amostra, para abrir e conferir os links.

## Como a coleta se protege

- **Só endereço do cadastro.** Cada canal tem o endereço fixo e a lista de hosts aceitos (`api/src/noticias/canais.js`).
  A consulta é sempre https, segue no máximo dois redirecionamentos dentro dessa lista e recusa endereço de rede
  interna. Limites: 10 segundos e 3 MB já descomprimidos.
- **Um canal, uma execução.** A reserva é um `UPDATE` atômico com prazo. Duas instâncias (ou a rotina e o comando) não
  coletam o mesmo canal ao mesmo tempo, e a execução que perdeu a reserva não grava.
- **Falha não apaga.** XML quebrado, página de erro com status 200, tempo esgotado e erro do veículo reagendam o canal
  com espera crescente (até 6 horas) e deixam as matérias como estavam. `429` respeita o `Retry-After`. `401` e `403`
  suspendem o canal até alguém rodar `--reativar`. A falha de um canal não afeta os outros.
- **Item inválido cai sozinho.** Sem título, sem link do próprio veículo, sem data com fuso conhecido, com data mais de
  dez minutos no futuro ou mais velho que a retenção. A hora da coleta nunca substitui a data de publicação.
- **Correção não duplica.** O artigo é único por veículo e endereço, e também pelo identificador do veículo quando ele
  existe. Título ou endereço corrigido atualiza o mesmo artigo e mantém a data original.
- **Retenção de 30 dias.** A matéria sai quando vence o prazo, não quando sai do RSS. A marca de "retirada" dura 180
  dias, para a matéria não voltar enquanto ainda estiver no canal.

Um canal ligado está **atrasado** quando fica três intervalos sem uma consulta bem-sucedida (resposta 200 ou 304).
Canal sem matéria nova não é canal atrasado.

## Canais homologados em 16/12/2026

Conferidos com `--ensaio` e com uma coleta de verdade num banco de teste. Falta definir o responsável por cada canal e
a data de revisão; os termos de uso dos portais oficiais não foram revisados nesta rodada.

| Canal | Endereço | Links em | Resultado |
|---|---|---|---|
| `stj` | `https://res.stj.jus.br/hrestp-c-portalp/RSS.xml` | `www.stj.jus.br` | 147 itens (30 dias), todos válidos. ETag funciona: a segunda consulta deu 304. |
| `camara-direito-justica` | `https://www.camara.leg.br/noticias/rss/dinamico/DIREITO-E-JUSTICA` | `www.camara.leg.br` | 10 itens (7 dias), todos válidos. Dez links de amostra abriram (200). O canal não devolve 304. |
| `camara-trabalho-previdencia` | `https://www.camara.leg.br/noticias/rss/dinamico/TRABALHO-E-PREVIDENCIA` | `www.camara.leg.br` | Respondeu RSS válido com **zero itens**. Fica ligado, mas ainda não conta como canal com conteúdo. |

Particularidades que viraram regra no cadastro:

- **STJ:** a data vem por extenso e sem fuso (`Qua, dez 16 2026 15:49:00`); é lida como horário de Brasília. O
  identificador do canal é o próprio endereço, com o título dentro: se o tribunal corrigir o título, entra como matéria
  nova. A resposta tem cerca de 900 KB porque traz o corpo de todas as matérias (que é descartado). Os links de amostra
  não foram abertos nesta rodada.
- **Agência Câmara:** o número em `/noticias/1330446-…` é o identificador estável. Os dois canais são o mesmo veículo:
  a matéria que sair nos dois é um artigo só.

## Canais que dependem de autorização

Vêm desligados e só entram com `NOTICIAS_CANAIS`. O OpenJus é software livre: a autorização que um veículo der a uma
instalação não vale para as outras.

| Canal | Endereço | Situação |
|---|---|---|
| `migalhas` | `https://www.migalhas.com.br/rss/rss.xml` | Os termos de uso dizem que a reprodução não está autorizada sem pedido à redação. Ligar só com autorização por escrito para exibir título, data e link. |
| `conjur` | `https://conjur.com.br/feed/` | Falta confirmar com o veículo o canal, as condições de uso e os campos permitidos. |

O ensaio dos dois passou (20 e 10 itens, todos válidos), então a parte técnica está pronta:

- **Migalhas:** o canal escreve `GMT` com o relógio de Brasília (conferido com a página de uma matéria: 17h02 no RSS,
  17h02 −03:00 na página). A regra do cadastro corrige. Se o veículo acertar o RSS, os itens novos passam a cair como
  `data_futura` e o canal acusa `sem_itens_validos`: é o sinal para tirar a regra.
- **ConJur:** `www.conjur.com.br` redireciona para `conjur.com.br`; o cadastro já aponta para o endereço final e trata
  os dois hosts como o mesmo. O canal anuncia cache de 20 minutos (por isso o intervalo de 20) e traz só as dez matérias
  mais recentes, cerca de três horas e meia: coleta parada por mais tempo que isso perde matérias.

## Incluir um canal

1. Cadastre em `api/src/noticias/canais.js` (endereço, hosts, intervalo, regra de data e identificador estável).
2. Rode `npm run noticias -- --canal <id> --ensaio` e confira: todos os itens válidos, datas no horário certo
   (compare uma matéria com a página dela) e os links de amostra abrindo.
3. Anote aqui o resultado, as condições de uso combinadas com o veículo, quem responde pelo canal e quando revisar.
4. Canal que depende de autorização fica com `padrao: false` e o texto de `autorizacao`.

Raspar página para contornar a falta de RSS ou de autorização está fora de questão (regra 5 do `CONTRIBUTING.md`).
