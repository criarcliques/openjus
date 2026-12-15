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

## Sugerir melhoria (feedback do produto)

A segunda aba da Ajuda. A pessoa escolhe o tipo (ideia de melhoria, algo que não funciona, elogio), a área do sistema,
escreve título e descrição e diz com que frequência aquilo pesa no trabalho. Embaixo, a lista do que já enviou, com a
situação e a resposta da equipe do produto.

| O quê | Onde |
| --- | --- |
| Tabela (RLS por escritório) | `api/migracoes/079_sugestoes.sql` |
| Rotas | `api/src/sugestoes.js`: `GET/POST /api/sugestoes`, `DELETE /api/sugestoes/:id` |
| Tela | `painel/src/components/SugerirMelhoria.tsx` |
| Testes | `api/testes/sugestoes.test.js` |

Regras:

- Todo cargo pode enviar. Cada pessoa vê as próprias; o responsável pelo escritório vê as de toda a equipe.
- Quem enviou pode retirar enquanto a situação é "recebida". Até 10 envios por pessoa por hora.
- O suporte automático, quando não acha resposta, oferece o botão "Sugerir que o OpenJus faça isso", que abre o
  formulário com a pergunta já escrita.

### Como a equipe do produto recebe e responde

Com `SUGESTOES_EMAIL` definido no `api/.env` (e o SMTP configurado), cada sugestão nova segue por e-mail com o nome do
escritório e de quem enviou. Sem isso, as sugestões ficam só no banco.

Ainda não há tela para a equipe do produto: como a tabela é isolada por escritório, ler tudo e responder é feito no
banco, com um usuário que não passa pela RLS (superusuário):

```sql
-- o que chegou, do mais recente para o mais antigo
SELECT s.id, c.nome AS escritorio, s.tipo, s.area, s.impacto, s.situacao, s.titulo, s.criado_em
FROM sugestoes s JOIN contas c ON c.id = s.conta_id ORDER BY s.criado_em DESC;

-- responder e mudar a situação (recebida, em_analise, planejada, entregue, nao_agora)
UPDATE sugestoes SET situacao = 'planejada', resposta = 'Entra na próxima versão.', respondido_em = now() WHERE id = 123;
```

## O que falta

- As respostas descrevem o que o README e as telas dizem em 15/12/2026. Mudou a tela, mude a resposta.
- As dúvidas sem resposta não são registradas. Guardá-las (sem dado pessoal) mostraria o que falta na base.
- Painel da equipe do produto para ler, agrupar e responder sugestões de todos os escritórios sem ir ao banco.
- Votos em sugestões de outros escritórios (mural público): exige decidir o que um escritório pode ver do outro.
