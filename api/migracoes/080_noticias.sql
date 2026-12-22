-- OpenJus: notícias jurídicas (etapa 1: coleta e catálogo).
--
-- Catálogo GLOBAL de manchetes públicas: não é de um escritório, todos leem o mesmo. Quem grava é a rotina do servidor
-- que consulta o RSS dos veículos (api/src/noticias/coleta.js); nenhuma rota do painel escreve aqui.
-- Só entram os campos do índice: título em texto simples, veículo, link e data. Corpo, imagem e HTML da matéria nunca
-- são guardados. Nada aqui se relaciona com clientes, processos ou mensagens.

-- Situação de cada canal (um endereço de RSS). O cadastro do canal (endereço, domínios, intervalo, regra de data) fica
-- no código, em api/src/noticias/canais.js; aqui fica só o que muda a cada coleta.
CREATE TABLE IF NOT EXISTS noticias_canais (
  id            text PRIMARY KEY CHECK (id ~ '^[a-z0-9-]{2,40}$'),
  veiculo       text NOT NULL CHECK (veiculo ~ '^[a-z0-9-]{2,30}$'),
  -- 'suspenso': o veículo recusou o acesso (401/403). Só volta por decisão de quem opera o servidor.
  situacao      text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'suspenso')),
  -- validadores HTTP da última resposta 200 gravada com sucesso (If-None-Match / If-Modified-Since)
  etag          text,
  modificado    text,
  proxima_em    timestamptz NOT NULL DEFAULT now(),
  -- reserva da coleta: uma execução por vez em cada canal, com prazo (execução que morreu não trava o canal)
  reserva_id    text,
  reserva_ate   timestamptz,
  tentativa_em  timestamptz,
  verificado_em timestamptz,          -- última consulta que deu certo (200 ou 304)
  publicado_em  timestamptz,          -- publicação mais recente já vista neste canal
  falhas        integer NOT NULL DEFAULT 0 CHECK (falhas >= 0),
  erro          text,
  anomalia      text                  -- ex.: canal que tinha matérias e passou a vir vazio
);

CREATE TABLE IF NOT EXISTS noticias_artigos (
  id            serial PRIMARY KEY,
  veiculo       text NOT NULL CHECK (veiculo ~ '^[a-z0-9-]{2,30}$'),
  url           text NOT NULL CHECK (url ~ '^https://' AND length(url) <= 600),   -- normalizada (src/noticias/normalizar.js)
  -- identificador estável da matéria no veículo, quando o canal tem um: reconhece correção de título e troca de endereço
  id_externo    text CHECK (length(id_externo) <= 120),
  titulo        text NOT NULL CHECK (length(titulo) <= 400),                      -- vazio só em matéria retirada
  categorias    text[] NOT NULL DEFAULT '{}',                                     -- as do canal, quando ele informa
  publicado_em  timestamptz NOT NULL,                                             -- a data da fonte, nunca a da coleta
  coletado_em   timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  -- 'retirado': a matéria saiu do ar aqui e não volta nas próximas coletas (a linha fica para barrar a reimportação)
  situacao      text NOT NULL DEFAULT 'publicado' CHECK (situacao IN ('publicado', 'retirado')),
  CHECK (situacao = 'retirado' OR titulo <> ''),
  UNIQUE (veiculo, url)
);
CREATE UNIQUE INDEX IF NOT EXISTS noticias_artigos_externo ON noticias_artigos (veiculo, id_externo) WHERE id_externo IS NOT NULL;
CREATE INDEX IF NOT EXISTS noticias_artigos_recentes ON noticias_artigos (publicado_em DESC, id DESC) WHERE situacao = 'publicado';

-- Em que canais cada matéria apareceu (a mesma matéria pode constar em dois canais do mesmo veículo).
CREATE TABLE IF NOT EXISTS noticias_origens (
  canal_id   text NOT NULL REFERENCES noticias_canais(id) ON DELETE CASCADE,
  artigo_id  integer NOT NULL REFERENCES noticias_artigos(id) ON DELETE CASCADE,
  visto_em   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (canal_id, artigo_id)
);
CREATE INDEX IF NOT EXISTS noticias_origens_artigo ON noticias_origens (artigo_id);

-- Tabelas globais: leitura liberada a todo escritório; a escrita é só da rotina de coleta (mesmo modelo dos índices
-- do Banco Central, migração 062).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['noticias_canais', 'noticias_artigos', 'noticias_origens'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_leitura', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (true)', t || '_leitura', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_inclusao', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (true)', t || '_inclusao', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_alteracao', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE USING (true) WITH CHECK (true)', t || '_alteracao', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_exclusao', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR DELETE USING (true)', t || '_exclusao', t);
  END LOOP;
END $$;
