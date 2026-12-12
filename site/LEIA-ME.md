# Landing page do OpenJus

HTML, CSS e JS estáticos, sem dependências. Abra `index.html` ou sirva a pasta:

```bash
cd site && python3 -m http.server 5180
```

- **Formulário de interesse:** desligado por padrão. Preencha `config.js` com o endereço de um OpenJus, o número do
  escritório da equipe e a versão da política de privacidade. Os interessados entram naquele escritório como contatos
  (origem "site"), pela rota pública que o Rito já tinha. Sem isso, a página avisa que o cadastro não está aberto e não
  envia nada.
- **Catálogo:** a lista fica em `pagina.js` (`CATALOGO`). Atualize o estado de cada recurso a cada versão.
- **Telas:** `img/*.webp` são capturas do produto com os dados fictícios do `npm run seed`.
- **Antes de publicar:** revisar com jurídico a seção de crédito (taxas, CET, responsável pela oferta), publicar termos de
  uso e política de privacidade, e trocar os arquivos de `marca/` pela matriz vetorial.
