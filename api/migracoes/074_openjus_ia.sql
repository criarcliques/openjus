-- OpenJus IA: chat do escritório com ferramentas de consulta (src/ia). Conversas, mensagens e chamadas de ferramenta
-- são PRIVADAS POR USUÁRIO: a RLS compara com app.usuario_id (definido por comConta em src/db.js). Rotina do servidor,
-- sem usuário, enxerga todas, como nas outras tabelas.
CREATE OR REPLACE FUNCTION registro_do_usuario(dono integer) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT coalesce(current_setting('app.usuario_id', true), '') = '' OR dono::text = current_setting('app.usuario_id', true) $$;

CREATE TABLE IF NOT EXISTS ia_conversas (
  id                 serial PRIMARY KEY,
  conta_id           integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  usuario_id         integer NOT NULL,
  titulo             text NOT NULL DEFAULT 'Nova conversa' CHECK (char_length(titulo) BETWEEN 1 AND 160),
  arquivada          boolean NOT NULL DEFAULT false,
  ultima_mensagem_em timestamptz NOT NULL DEFAULT now(),
  criado_em          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, usuario_id) REFERENCES usuarios (conta_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ia_conversas_lista ON ia_conversas (conta_id, usuario_id, ultima_mensagem_em DESC);

CREATE TABLE IF NOT EXISTS ia_mensagens (
  id             bigserial PRIMARY KEY,
  conta_id       integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  conversa_id    integer NOT NULL,
  papel          text NOT NULL CHECK (papel IN ('usuario', 'assistente')),
  conteudo       text NOT NULL DEFAULT '' CHECK (char_length(conteudo) <= 200000),
  -- o que a tela mostra além do texto: [{ "tipo": "ferramenta", "nome", "chip", "resumo", "estado", "cartao"? }, { "tipo": "habilidade", "id", "titulo" }]
  partes         jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(partes) = 'array'),
  estado         text NOT NULL DEFAULT 'ok' CHECK (estado IN ('ok', 'cancelada', 'erro')),
  erro           text CHECK (erro IS NULL OR char_length(erro) <= 500),
  provedor       text,
  modelo         text,
  tokens_entrada integer,
  tokens_saida   integer,
  criado_em      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, conversa_id) REFERENCES ia_conversas (conta_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ia_mensagens_conversa ON ia_mensagens (conta_id, conversa_id, id);

-- registro do que a IA consultou: nome, argumentos (já sem dado pessoal) e um resumo de uma linha; nunca o resultado
CREATE TABLE IF NOT EXISTS ia_chamadas_ferramenta (
  id          bigserial PRIMARY KEY,
  conta_id    integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  conversa_id integer NOT NULL,
  mensagem_id bigint,
  ferramenta  text NOT NULL CHECK (ferramenta ~ '^[a-z][a-z0-9_]{2,60}$'),
  argumentos  jsonb NOT NULL DEFAULT '{}',
  resumo      text CHECK (resumo IS NULL OR char_length(resumo) <= 500),
  estado      text NOT NULL DEFAULT 'ok' CHECK (estado IN ('ok', 'erro', 'negada')),
  duracao_ms  integer,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (conta_id, conversa_id) REFERENCES ia_conversas (conta_id, id) ON DELETE CASCADE,
  FOREIGN KEY (conta_id, mensagem_id) REFERENCES ia_mensagens (conta_id, id) ON DELETE SET NULL (mensagem_id)
);
CREATE INDEX IF NOT EXISTS ia_chamadas_conversa ON ia_chamadas_ferramenta (conta_id, conversa_id, id);

CREATE TABLE IF NOT EXISTS ia_feedback (
  id          serial PRIMARY KEY,
  conta_id    integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  mensagem_id bigint NOT NULL,
  usuario_id  integer NOT NULL,
  nota        smallint NOT NULL CHECK (nota IN (-1, 1)),
  comentario  text CHECK (comentario IS NULL OR char_length(comentario) <= 1000),
  criado_em   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mensagem_id, usuario_id),
  FOREIGN KEY (conta_id, mensagem_id) REFERENCES ia_mensagens (conta_id, id) ON DELETE CASCADE,
  FOREIGN KEY (conta_id, usuario_id) REFERENCES usuarios (conta_id, id) ON DELETE CASCADE
);

-- uso por dia e pessoa (limite diário do escritório e visão de custo)
CREATE TABLE IF NOT EXISTS ia_uso (
  conta_id       integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  dia            date NOT NULL,
  usuario_id     integer NOT NULL,
  chamadas       integer NOT NULL DEFAULT 0,
  tokens_entrada bigint NOT NULL DEFAULT 0,
  tokens_saida   bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (conta_id, dia, usuario_id),
  FOREIGN KEY (conta_id, usuario_id) REFERENCES usuarios (conta_id, id) ON DELETE CASCADE
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ia_feedback', 'ia_uso'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'isolamento') THEN
      EXECUTE format('CREATE POLICY isolamento ON %I USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual())', t);
    END IF;
  END LOOP;
END $$;

ALTER TABLE ia_conversas ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_conversas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS isolamento ON ia_conversas;
CREATE POLICY isolamento ON ia_conversas
  USING (conta_id = conta_atual() AND registro_do_usuario(usuario_id))
  WITH CHECK (conta_id = conta_atual() AND registro_do_usuario(usuario_id));

-- mensagens e chamadas herdam a privacidade da conversa (a RLS de ia_conversas vale dentro do EXISTS)
ALTER TABLE ia_mensagens ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_mensagens FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS isolamento ON ia_mensagens;
CREATE POLICY isolamento ON ia_mensagens
  USING (conta_id = conta_atual() AND EXISTS (SELECT 1 FROM ia_conversas c WHERE c.id = ia_mensagens.conversa_id))
  WITH CHECK (conta_id = conta_atual() AND EXISTS (SELECT 1 FROM ia_conversas c WHERE c.id = ia_mensagens.conversa_id));

ALTER TABLE ia_chamadas_ferramenta ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_chamadas_ferramenta FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS isolamento ON ia_chamadas_ferramenta;
CREATE POLICY isolamento ON ia_chamadas_ferramenta
  USING (conta_id = conta_atual() AND EXISTS (SELECT 1 FROM ia_conversas c WHERE c.id = ia_chamadas_ferramenta.conversa_id))
  WITH CHECK (conta_id = conta_atual() AND EXISTS (SELECT 1 FROM ia_conversas c WHERE c.id = ia_chamadas_ferramenta.conversa_id));

-- Habilidades (migração 070) passam a servir também ao chat: "quando usar" descreve a SITUAÇÃO em que a IA deve
-- carregar a habilidade (ela lê as instruções só nessa hora), e as instruções podem ser longas.
ALTER TABLE habilidades ADD COLUMN IF NOT EXISTS quando_usar text NOT NULL DEFAULT '' CHECK (char_length(quando_usar) <= 400);
ALTER TABLE habilidades DROP CONSTRAINT IF EXISTS habilidades_instrucoes_check;
ALTER TABLE habilidades ADD CONSTRAINT habilidades_instrucoes_check CHECK (char_length(instrucoes) BETWEEN 1 AND 25000);

-- nomes de clientes e partes que as consultas desta conversa devolveram: com IA na nuvem, eles seguem trocados por
-- marcadores nos turnos seguintes (o histórico volta para a IA a cada pergunta)
ALTER TABLE ia_conversas ADD COLUMN IF NOT EXISTS nomes_conhecidos jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(nomes_conhecidos) = 'array');
