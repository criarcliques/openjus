# Áudio no WhatsApp: receber, transcrever e sugerir a resposta

O cliente manda uma mensagem de voz; a equipe ouve na conversa, clica em **Transcrever** para ler e em **Ver análise do
áudio** para ter o resumo, o pedido e uma resposta sugerida. **Usar resposta** só preenche a caixa de mensagem: nada é
enviado sem a pessoa revisar.

## 1. Receber

O arquivo da mensagem (áudio, foto, vídeo, PDF) é baixado do provedor, conferido pelos bytes (`src/wa-midia.js`, mesmos
tipos e limites do envio: áudio até 16 MB) e guardado em `WA_MIDIA_PASTA`. Se o download falhar ou o tipo não for
aceito, a mensagem entra como antes, com o aviso "(mensagem sem texto...)".

| Provedor | Como o arquivo chega |
| --- | --- |
| QR Code (Baileys) | baixado e decifrado pela própria biblioteca |
| API oficial da Meta | id da mídia → endereço temporário → download com o token |
| Evolution | base64 do próprio webhook ("Webhook Base64" ligado) ou `getBase64FromMediaMessage` |
| WAHA | `media.url` do webhook, buscado no endereço cadastrado em Conexões, com a chave |
| Z-API | endereço público informado no webhook (só https) |
| UAZAPI | ainda não baixa: a mensagem entra só com o aviso |
| Integração com o painel | `arquivo_base64` + `arquivo_nome` em `/api/integracao/whatsapp/recebida` |
| Simulador | botão "Áudio ou arquivo" em Testar atendimento |

## 2. Transcrever (no clique)

Padrão: **Whisper no próprio servidor** (sherpa-onnx). O áudio não sai da máquina e não há custo por uso.

```
cd api
npm install sherpa-onnx-node ogg-opus-decoder mpg123-decoder
npm run whisper          # baixa o modelo "small" uma vez (~375 MB)
```

- Roda num processo à parte, um áudio por vez; o processo é encerrado depois de 5 minutos sem uso e devolve a memória.
- OGG/Opus (voz do WhatsApp), MP3 e WAV são lidos sem programa externo; M4A e AMR precisam do `ffmpeg` no servidor.
- Medido num servidor de 2 núcleos com um áudio sintético de 28 s em português: `small` levou ~18 s e usou ~1,2 GB;
  acertou "R$ 3.400,00" e "dia 20 de janeiro", errou o nome próprio. `base` (6 s) trocou o valor para R$ 1.400 e
  `tiny` (3 s) para "10.000": por isso o padrão é `small`. Nome de pessoa é o ponto fraco de todos.

Opcional: **chave do escritório**. Em Configurações › WhatsApp › IA, quando a IA escolhida é a ChatGPT API ou o Gemini
(com chave e aceite de nuvem), o responsável pode trocar a transcrição para a chave. É mais rápido e pago por uso, e o
áudio vai para o fornecedor. Contato com processo em segredo de justiça é sempre transcrito no servidor.

## 3. Analisar e sugerir

Usa a IA de texto do escritório (Ollama no servidor, ou as de nuvem com os dados pessoais trocados por marcadores).
Recebe a transcrição, as últimas 12 mensagens e a agenda do contato; devolve resumo, pedido, urgência e sugestão.
A sugestão é descartada quando traz número, data ou promessa que não estava na conversa (`respostaConfiavel`).

## Rotas

`GET/PUT /api/whatsapp/transcricao` · `POST /api/whatsapp/midias/:id/transcrever` (202, acompanha por
`GET .../transcricao`) · `POST /api/whatsapp/midias/:id/analisar`. Tudo fica na auditoria.
