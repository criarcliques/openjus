<div align="center">

<img src="marca/openjus/openjus-horizontal.png" width="300" alt="OpenJus" />

### Menos gestão. Mais advocacia.

**O escritório digital que abre acesso à tecnologia jurídica, sem mensalidade.**

Prazos, processos, clientes, WhatsApp, assinatura e financeiro num lugar só.

[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-236848?style=flat-square)](./LICENSE)
[![Node 24+](https://img.shields.io/badge/node-24%2B-171C23?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![Feito sobre o Rito](https://img.shields.io/badge/feito%20sobre-Rito-303A46?style=flat-square)](https://github.com/matheusmongarde/rito)

</div>

O OpenJus é um fork do [Rito](https://github.com/matheusmongarde/rito), sistema aberto para escritórios de advocacia
criado por Matheus Mongarde e pela comunidade, sob licença MIT. Tudo o que o Rito faz continua aqui. Este repositório
acrescenta a marca OpenJus e cinco módulos.

> **Estado:** primeira versão do fork (12/12/2026). Os módulos novos têm testes automatizados; nenhum deles rodou ainda
> com escritório real. A seção [O que falta validar](#o-que-falta-validar) lista o que precisa de teste em campo.

## O que o OpenJus acrescenta ao Rito

| Módulo | O que faz | Onde está |
| --- | --- | --- |
| **Quadro** | As tarefas em colunas (A fazer, Fazendo, Aguardando, Feito). Arrasta com o mouse ou move pelo teclado. "Feito" conclui a tarefa. | `api/src/kanban.js` · `painel/src/pages/Quadro.tsx` |
| **Publicação vira prazo e tarefa** | Cada intimação nova do DJEN é lida por regras e pela IA do escritório (Ollama por padrão). O prazo é calculado pelo calendário do tribunal e nasce "a conferir"; a tarefa entra no Quadro com responsável. Se regras e IA divergem, vale o prazo menor. | `api/src/automacao-publicacoes.js` · `painel/src/pages/Automacao.tsx` |
| **Link do processo** | Um endereço único e compartilhável com o andamento em linguagem simples e os últimos passos. Sem portal e sem login. Não mostra nomes, CPF, valores nem o texto da publicação. Tem validade e pode ser desativado. | `api/src/link-processo.js` · `painel/src/components/LinkProcesso.tsx` |
| **Assinatura eletrônica** | Envia um PDF para assinar por link. Cada pessoa informa nome e CPF, desenha ou digita a assinatura e aceita. A via final sai com a página "Registro de assinaturas" e vai para o cofre de documentos como imutável. | `api/src/assinaturas.js` · `painel/src/pages/Assinaturas.tsx` |
| **Cofre** | Certificados A1 e chaves do autenticador (2FA) dos tribunais, cifrados no servidor. A equipe gera o código de seis dígitos sem depender do celular do sócio, com permissão por pessoa e registro de cada uso. | `api/src/cofre.js` · `painel/src/pages/Cofre.tsx` · `extensao/` |

Também entram: páginas públicas de assinar e de acompanhar (`painel/src/publico/`), app instalável no celular (manifesto),
a landing page do produto (`site/`) e a identidade visual (`marca/openjus/`).

O que **não** entrou nesta versão, por decisão de escopo: a jornada de crédito (segunda etapa), cobrança por Pix e boleto,
e portal do cliente (substituído pelo link do processo).

## O que entrou na segunda etapa (v2)

| Recurso | Onde fica | O que faz |
|---|---|---|
| Bom dia do escritório | Escritório > Bom dia | No horário escolhido (7h por padrão), cada pessoa recebe no WhatsApp os prazos de hoje, os atrasados, a agenda, as tarefas e quantas intimações há para ler. Um envio por pessoa por dia. Vem desligado. |
| Funil de leads | Atendimento > Funil | Os contatos em colunas (novo, em triagem, qualificado, reunião, proposta, fechou, perdido), com arrastar, valor estimado, dias parado e motivo de perda. |
| Importar planilha | Clientes > Importar planilha | Clientes, processos e honorários de um CSV ou XLSX. Reconhece as colunas pelo cabeçalho, mostra o que vai gravar e não duplica. |
| Precatórios e RPV | Processos > Precatórios e RPV | Selo e filtro nos processos com requisitório expedido, ou em execução contra ente público. Só leitura das movimentações: nada sai do escritório e não há oferta. |
| Previsão de caixa | Gestão > Previsão de caixa | Honorários a receber por mês, êxito esperado por contrato e alerta dos meses em que o contratado não cobre o custo fixo. |
| Interface | todas as telas | Barra lateral em carvão, ícones próprios, cantos e tabelas no padrão da marca, ilustrações nos estados vazios e na entrada. |

| Raio-X da carteira | Gestão > Raio-X da carteira | Junta os processos cadastrados com os que aparecem no DJEN para a OAB do advogado e as dos sócios, lê fase, réu e ritmo de novas ações, e mostra score e potencial de limite. Simulação sem compromisso: não há taxa, parcela nem pedido. |

Limites conhecidos: o importador reconhece nomes de coluna comuns, mas não foi testado com exportações reais de Astrea, Projuris ou ADVBOX; o
selo de precatório/RPV é uma leitura de texto das movimentações e precisa de conferência nos autos; com a API oficial do WhatsApp (Meta), a
mensagem do Bom dia exige modelo aprovado e é cobrada pela Meta.

## Cálculos

| Recurso | Onde fica | O que faz |
|---|---|---|
| Atualizar valor | Jurídico > Cálculos | Correção e juros em quatro regimes: cível (Lei 14.905/2024 e Tema 1.368 do STJ), Fazenda Pública (poupança, EC 113/2021 e a opção da EC 136/2025), trabalhista (ADC 58) e indébito tributário. Várias parcelas, pagamentos parciais com imputação, multa e honorários do art. 523 do CPC. |
| Aposentadoria: tempo e regras | Jurídico > Cálculos | Importa o extrato do CNIS (PDF do Meu INSS, ou foto e PDF escaneado com OCR no navegador), conta tempo, carência e pontos, verifica cada regra da EC 103/2019 e diz quando cada uma será cumprida. Ainda não calcula a média dos salários. |
| Rescisão trabalhista | Jurídico > Cálculos | Verbas brutas por motivo de desligamento: saldo, aviso proporcional, 13º, férias com o terço, FGTS e multas. |
| Pensão alimentícia em atraso | Jurídico > Cálculos | Parcelas atualizadas, pagamentos abatidos e a separação entre rito da prisão e rito da penhora. |
| Revisional bancária | Jurídico > Cálculos | Contrato e revisão lado a lado, com a taxa média do Banco Central, Price, SAC ou Gauss e expurgo de tarifas. |
| Histórico | Jurídico > Cálculos | Tudo o que foi salvo, por tipo, com vínculo opcional a cliente e a processo. |
| Memória de cálculo | dentro do cálculo | Cada período com o índice, o fator, a taxa e o fundamento legal. Sai em planilha (CSV) e em versão para imprimir ou salvar em PDF. |
| Índices oficiais | Cálculos > Índices | Selic, IPCA, INPC, IPCA-E, IGP-M, TR e taxa legal, direto da API pública do Banco Central, sem chave. |

Todo cálculo nasce "a conferir" e só advogado(a) marca "Conferi". As convenções do motor, os fundamentos de cada regime e
o que ainda precisa de validação estão em [docs/calculos.md](./docs/calculos.md).

## Ver funcionando em um comando

Para conhecer o sistema sem instalar PostgreSQL nem servidor web. Sobe o banco em arquivo, os dados fictícios, a API e
o painel num processo só:

```bash
git clone https://github.com/ulyssesvercosa/openjus.git && cd openjus
npm run demo:build     # uma vez: instala as dependências e gera o painel
npm run demo           # abre em http://localhost:8080
```

Entre com `marina@exemplo.test` e a senha `RitoDemo2026`. Precisa do Node.js 24+.

**Na internet, sem computador:** o arquivo [`render.yaml`](./render.yaml) sobe a mesma demonstração no plano gratuito do
Render. Abra `https://render.com/deploy?repo=https://github.com/ulyssesvercosa/openjus`, entre com o GitHub e confirme.

> É uma demonstração: a senha é pública, o banco aceita uma conexão por vez e, no plano gratuito, os dados somem a cada
> reinício. Não coloque dados reais de clientes. Para uso de verdade, siga o [INSTALAR.md](./INSTALAR.md).

## Instalação rápida

Precisa só do **Node.js 24+**.

```bash
git clone https://github.com/ulyssesvercosa/openjus.git
cd openjus/api && npm ci && cp .env.example .env
npm run banco-local        # terminal 1: banco local em arquivo
npm start                  # terminal 2: API em http://127.0.0.1:3000
cd ../painel && npm ci && npm run dev   # terminal 3: painel em http://127.0.0.1:5173
```

No `api/.env`, para o banco local:

```bash
DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres?sslmode=disable
DB_PAPEL=rito_app
PG_MAX_CONEXOES=1
RITO_CHAVE_SEGREDOS=uma-frase-longa-so-sua      # obrigatória para o Cofre
RITO_URL_PUBLICA=http://127.0.0.1:5173          # os links de assinar e de acompanhar usam este endereço
```

`npm run seed` (com a API parada) enche o escritório de dados fictícios. Para servidor com domínio e HTTPS, siga o
[INSTALAR.md](./INSTALAR.md). As variáveis de ambiente mantêm o prefixo `RITO_` para continuar compatíveis com o Rito.

### Versão hospedada (vários escritórios no mesmo servidor)

O banco já isola cada escritório por Row Level Security. Para abrir o cadastro a novos escritórios, defina
`CADASTRO_ABERTO=1`. Antes de oferecer o serviço a terceiros, leia [O que falta validar](#o-que-falta-validar).

## Como cada módulo se comporta

**Publicação vira prazo e tarefa.** Liga e desliga em *Processos › Automação* (só o responsável). Duas leituras: o prazo
escrito no texto ("no prazo de 15 (quinze) dias") ou a tabela por tipo de ato, e a IA. Antes de ir para a IA, CPF,
telefone e outros dados pessoais viram marcadores. A intimação continua como não lida e o prazo fica "a conferir" até
um advogado marcar "Conferi". `AUTOMACAO_PUBLICACOES=0` no `.env` desliga no servidor inteiro.

**Link do processo.** O endereço leva um segredo de 192 bits; no banco fica só o SHA-256, então o link completo aparece
uma vez, na hora de criar. O resumo vem dos fatos do processo; a IA só reescreve. Processo em segredo de justiça não
aceita link.

**Assinatura eletrônica.** Evidências por assinatura: nome e CPF informados, data e hora, IP, navegador, SHA-256 do
documento e, se a pessoa permitir, a localização. Com o CPF do signatário cadastrado, só aquele CPF assina. É assinatura
eletrônica nos termos da MP 2.200-2/2001, art. 10, § 2º, e da Lei 14.063/2020. Não é assinatura ICP-Brasil e não faz
prova de vida por selfie.

**Cofre.** A semente do autenticador nunca sai do servidor: só o código, que vale 30 segundos. Só o responsável cadastra,
apaga, define quem usa e baixa o `.pfx`. Token de API não entra no cofre. O cadastro exige confirmar que o titular
autorizou. A [extensão](./extensao/LEIA-ME.md) põe o botão "Código do OpenJus" na tela do tribunal.

## Testes

```bash
cd api && npm test                               # tudo (Rito + OpenJus)
node --test testes/openjus.test.js               # só os módulos do OpenJus
cd ../painel && npm run typecheck && npm run build
```

`api/testes/openjus.test.js` cobre os cinco módulos, incluindo isolamento entre escritórios, trilhas somente inclusão,
o vetor oficial do TOTP (RFC 6238) e a geração do PDF assinado.

## O que falta validar

- **Extensão do cofre:** o detector do campo de 2FA é genérico e não foi testado nas telas reais do PJe e do eproc.
- **Automação com IA:** testada com resposta simulada. Falta medir acerto com Ollama em publicações reais.
- **DataJud:** o termo de uso da API pública fala em uso não comercial. Um serviço hospedado ligado a oferta de crédito
  precisa de parecer antes de entrar no ar.
- **Dados de terceiros:** hospedar dados sigilosos de clientes de outros escritórios exige termos de uso, política de
  privacidade e contrato de operador (LGPD) antes de abrir cadastro.
- **Marca:** os arquivos em `marca/openjus/` foram recortados da arte raster aprovada. Falta a matriz vetorial final.
- **Landing:** o formulário só envia quando `site/config.js` aponta para um OpenJus e uma política publicada. Os números
  de crédito são ilustrativos e precisam de revisão jurídica antes de publicar.

## Estrutura

```text
api/         API em Node.js (sem framework), migrações, integrações e testes
painel/      Painel em React 19 + páginas públicas (/assinar e /acompanhar)
extensao/    Extensão para Chrome e Edge: código do 2FA a partir do Cofre
site/        Landing page do OpenJus (HTML, CSS e JS estáticos)
landing/     Site do escritório (do Rito): cada escritório edita o seu pelo painel
marca/       Marca do Rito e, em marca/openjus/, a do OpenJus
docs/        README original do Rito
```

## Créditos e licença

O Rito nasceu de um desafio de [Matheus Mongarde](https://github.com/matheusmongarde) no X, em 06/12/2026, e foi
construído pela comunidade listada em [CREDITOS.md](./CREDITOS.md) e no [README original](./docs/README-do-Rito.md).
O OpenJus mantém a licença [MIT](./LICENSE) e o aviso de copyright do Rito.

A regra do Rito de não incluir empresas comerciais vale para o repositório original, e é por isso que o OpenJus é um
fork com marca própria. Melhorias que não dependem de marca ou de produto financeiro podem ser oferecidas de volta ao
Rito por issue.
