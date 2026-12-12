# OpenJus Cofre (extensão para Chrome e Edge)

Preenche o código de verificação (2FA) do PJe e do eproc a partir do cofre do escritório, sem depender do celular de
uma pessoa. Cada código gerado fica registrado no OpenJus: quem, quando e em qual site.

## Como funciona

1. O responsável cadastra a chave do autenticador em **Cofre** no painel e escolhe quem pode usar.
2. Cada pessoa instala a extensão, informa o endereço do OpenJus do escritório e entra no painel normalmente.
3. Na tela do tribunal que pede o código, aparece o botão **Código do OpenJus** ao lado do campo. Um clique preenche.

A extensão não guarda senha, semente nem certificado. Ela usa a sessão aberta no painel e pede ao servidor só o código
de 6 dígitos, que vale 30 segundos. Nada é preenchido sozinho e nada é enviado sem o clique da pessoa.

## Instalar (modo desenvolvedor)

1. Abra `chrome://extensions` (ou `edge://extensions`) e ligue o **Modo do desenvolvedor**.
2. Clique em **Carregar sem compactação** e escolha esta pasta (`extensao/`).
3. Clique no ícone da extensão, informe o endereço do OpenJus e aceite a permissão para aquele endereço.

## Estado

- **Testado:** a API do cofre (geração do código, permissões, registro de uso), em `api/testes/openjus.test.js`.
- **Ainda não testado em tribunal real:** o reconhecimento do campo de código nas telas do PJe e do eproc. O detector é
  genérico (`autocomplete="one-time-code"` ou campo de 6 a 8 dígitos numa página que fala de verificação). Cada tribunal
  pode precisar de ajuste em `pagina.js`. Valide em pelo menos dois tribunais antes de distribuir.
- **Fora do escopo desta versão:** login com certificado sem PJeOffice, assinatura via proxy e 2FA por e-mail.

## Cuidados

Guardar a chave do autenticador de outra pessoa e gerar códigos em nome dela exige autorização do titular. O cadastro no
cofre pede essa confirmação, e o histórico de uso é somente inclusão. Recomenda-se parecer jurídico antes de oferecer o
recurso a terceiros.
