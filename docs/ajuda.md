# Ajuda: perguntas frequentes e suporte automático

A tela **Escritório › Ajuda** tem duas partes, alimentadas pela mesma base:

- **Suporte automático.** A pessoa escreve a dúvida com as palavras dela e recebe a resposta na hora. Não usa IA nem
  servidor: é uma busca por palavras com peso, tolerante a acento, plural e erro de digitação, e a dúvida não sai do
  navegador. Quando não tem certeza, oferece até três perguntas parecidas; quando não acha nada, diz que não achou e
  mostra o atendimento por pessoa. Não inventa resposta.
- **Perguntas frequentes.** A lista inteira, com busca e filtro por assunto. Cada resposta pode ter o botão que abre a
  tela que resolve a dúvida.

## Onde mexer

| O quê | Arquivo |
| --- | --- |
| Perguntas, respostas e palavras-chave | `painel/src/lib/ajuda/base.ts` |
| Busca e regras de resposta | `painel/src/lib/ajuda/responder.ts` |
| Tela | `painel/src/pages/Ajuda.tsx` · `painel/src/ui/ajuda.css` |
| Testes | `painel/scripts/testar-ajuda.mjs` (`npm run test:ajuda`) |

Para acrescentar uma pergunta, inclua um item em `BASE` com `id` único, a categoria, a pergunta, a resposta, as
palavras-chave (`chaves`: outros jeitos de perguntar a mesma coisa) e, se houver, a tela que o botão abre. O teste
confere que cada pergunta leva à própria resposta e que a tela existe.

## Atendimento por pessoa

Os botões "Falar no WhatsApp" e "Enviar e-mail" só aparecem quando o painel é gerado com estas variáveis:

```bash
# painel/.env (lido pelo Vite no build)
VITE_SUPORTE_WHATSAPP=5581999999999     # só números, com DDI e DDD
VITE_SUPORTE_EMAIL=suporte@exemplo.com
```

Sem elas, a tela avisa que não há canal cadastrado (e só o responsável vê a instrução de como cadastrar).

## O que falta

- As respostas descrevem o que o README e as telas dizem em 15/12/2026. Mudou a tela, mude a resposta.
- As dúvidas sem resposta não são registradas. Guardá-las (sem dado pessoal) mostraria o que falta na base.
