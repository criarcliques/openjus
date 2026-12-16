# Créditos

## Quem fez o Rito

O Rito nasceu de um desafio lançado no X, e o projeto foi construído com essas pessoas.

- [@ulyssesvercosa](https://x.com/ulyssesvercosa)
- [@_Anderson_kl](https://x.com/_Anderson_kl)
- [@FelipeMolenda](https://x.com/FelipeMolenda)
- [@euyuriadriel](https://x.com/euyuriadriel)
- [@lucashfelix47](https://x.com/lucashfelix47)
- [@Rakiidan](https://x.com/Rakiidan)
- [@cavalcareadv](https://x.com/cavalcareadv)
- [@luizhfr9](https://x.com/luizhfr9)
- [@alcymarjunior](https://x.com/alcymarjunior)

## Projetos e APIs

Tudo que o Rito incorpora de outros projetos e APIs. Adicione uma linha ao plugar algo novo.

| projeto / API | link | licença / termos | para que usamos |
| --- | --- | --- | --- |
| Bricolage Grotesque (fonte) | https://github.com/ateliertriay/bricolage | SIL OFL 1.1 | nome na logo |
| Open Bot Avatar | https://github.com/DominikScholz/open-bot-avatar | MIT | mascote |
| Instrument Serif e Inter Tight (fontes) | https://github.com/Instrument/instrument-serif · https://github.com/rsms/inter | SIL OFL 1.1 | textos da landing e título da entrada do painel (`painel/public/fontes/instrument-serif*.woff2`) |
| Fotos da landing (Pexels e geradas por IA) | ver [landing/CREDITOS.md](landing/CREDITOS.md) | Licença Pexels / uso livre | imagens da landing; a colunata (Pexels 21263262) também é o fundo da entrada do painel (`painel/public/entrada-colunas.webp`) |
| API Pública do DataJud (CNJ) | https://datajud-wiki.cnj.jus.br/api-publica/ | Termo de uso v1.2 do CNJ: uso legal e não comercial; sem garantia de precisão | monitoramento de processos (`api/`) |
| API de Comunicações Processuais do DJEN (CNJ) | https://comunica.pje.jus.br | pública (Resolução CNJ 455/2022); limite de 20 consultas por janela | intimações por OAB e por processo (`api/`) |
| node-postgres (`pg`) | https://github.com/brianc/node-postgres | MIT | acesso ao PostgreSQL (`api/`) |
| Baileys | https://github.com/WhiskeySockets/Baileys | MIT (cliente **não oficial** do WhatsApp: os termos do WhatsApp não permitem; só para teste) | login por QR e mensagens do WhatsApp (`api/`, opcional) |
| node-qrcode | https://github.com/soldair/node-qrcode | MIT | imagem do QR code de login (`api/`, opcional) |
| Ollama | https://github.com/ollama/ollama | MIT | IA local e gratuita do assistente (roda à parte, no servidor) |
| Qwen3 4B (modelo) | https://huggingface.co/Qwen/Qwen3-4B | Apache-2.0 | modelo padrão do assistente (via Ollama) |
| MNI 2.2.2 (CNJ) | https://www.cnj.jus.br/ | padrão público do CNJ; acesso com a credencial do próprio advogado | consulta de processo e documentos no PJe (`api/src/mni.js`) |
| Koharu | https://github.com/mayocream/koharu | Apache-2.0 | referência do login "entrar com o ChatGPT" por código de dispositivo (protocolo portado para `api/src/chatgpt-conta.js`) |
| PGlite e pglite-socket | https://github.com/electric-sql/pglite | Apache-2.0 | banco local de desenvolvimento e testes (`api/`, só em desenvolvimento) |
| React, Vite, Tailwind CSS e Lucide | https://react.dev · https://vite.dev · https://tailwindcss.com · https://lucide.dev | MIT | esqueleto leve do painel (`painel/`) |
| Jurídico Open | https://github.com/criptogus/juridico-open | MIT | índice de legislação com fonte verificável e formato da busca por artigo (`api/src/legislacao.js`, `npm run legislacao`) |
| Leis (acervo de legislação brasileira) | https://github.com/ctresb/leis | MIT (sem garantia de vigência; conversão e OCR podem ter erro) | textos da Constituição, leis federais e jurisprudência indexados pelo Jurídico Open |
| Plus Jakarta Sans (fonte) | https://github.com/tokotype/PlusJakartaSans | SIL OFL 1.1 | texto do painel (`painel/public/fontes/plus-jakarta-sans*.woff2`) |

## OpenJus

O OpenJus é um fork do Rito. O que ele incorpora além do que está acima:

| projeto | link | licença | para que usamos |
| --- | --- | --- | --- |
| Rito | https://github.com/matheusmongarde/rito | MIT | a base inteira do sistema |
| pdf-lib | https://github.com/Hopding/pdf-lib | MIT | página "Registro de assinaturas" no PDF assinado (`api/src/assinaturas.js`) e PDF das peças gerado no servidor (`api/src/doc/pdf.js`) |
| PDF.js (`pdfjs-dist`) | https://github.com/mozilla/pdf.js | Apache-2.0 | mostrar o PDF na página pública de assinatura (`painel/src/publico/VerPdf.tsx`) |
| Manrope (fonte) | https://github.com/sharanda/manrope | SIL OFL 1.1 | textos do painel e da landing |
| DM Mono (fonte) | https://github.com/googlefonts/dm-mono | SIL OFL 1.1 | números, datas e metadados |
| tesseract.js | https://github.com/naptha/tesseract.js | Apache-2.0 | OCR no navegador para ler extrato do CNIS escaneado (`painel/src/lib/cnis.ts`) e páginas escaneadas em "Dividir por tipo" (`painel/src/lib/pdf/leitor.ts`) |
| Modelo de português do Tesseract (`@tesseract.js-data/por`) | https://github.com/tesseract-ocr/tessdata_best | Apache-2.0 | modelo de linguagem do OCR, servido em `/ocr` |
| @cantoo/pdf-lib | https://github.com/cantoo-scribe/pdf-lib | MIT | Ferramentas de PDF no navegador: juntar, dividir, comprimir, capa e senha AES-256 (`painel/src/lib/pdf/motor.ts`). É a pdf-lib com suporte a PDF protegido |
| API de séries temporais do Banco Central (SGS) | https://dadosabertos.bcb.gov.br | dados abertos, sem chave | índices dos cálculos: Selic, IPCA, INPC, IPCA-E, IGP-M, TR e taxa legal (`api/src/indices.js`) |
| RSS de notícias do STJ e da Agência Câmara | https://www.stj.jus.br · https://www.camara.leg.br/noticias | canais RSS públicos dos portais oficiais, sem chave; termos de uso dos portais ainda por revisar (ver [docs/noticias.md](docs/noticias.md)) | manchetes jurídicas: só título, data e link, com a matéria aberta no site de origem (`api/src/noticias/`) |

### Ilustrações e ícones (v2)

- `painel/public/ilustra/*.webp`: ilustrações geradas no Higgsfield (modelo GPT Image) a partir do guia de marca do OpenJus
  (traço grafite, um caminho âmbar, porta, círculos abertos). O fundo foi removido e a versão para o tema escuro foi recolorida aqui.
- `painel/src/ui/icones.tsx`: ícones desenhados para o OpenJus (grade 24, traço 1,75, um nó âmbar por ícone). As telas internas
  seguem usando lucide-react (licença ISC).
- A foto da colunata da tela de entrada do Rito deixou de ser usada no painel.

## Transcrição de áudio

- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0): motor local de reconhecimento de fala.
- [Whisper](https://github.com/openai/whisper) (MIT, OpenAI): modelos de transcrição, convertidos para ONNX pelo projeto sherpa-onnx.
- [ogg-opus-decoder e mpg123-decoder](https://github.com/eshaz/wasm-audio-decoders): leitura de OGG/Opus e MP3 em WebAssembly.
