-- OpenJus: etiquetas (com cor) e campos personalizados em clientes, processos, tarefas e contratos de honorários.
CREATE TABLE IF NOT EXISTS etiquetas (
  id         serial PRIMARY KEY,
  conta_id   integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  nome       text NOT NULL CHECK (char_length(nome) BETWEEN 1 AND 40),
  cor        text NOT NULL DEFAULT 'grafite' CHECK (cor IN ('grafite', 'ambar', 'verde', 'azul', 'vermelho', 'areia')),
  criado_por integer,
  criado_em  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS etiquetas_nome ON etiquetas (conta_id, lower(nome));

CREATE TABLE IF NOT EXISTS etiquetas_itens (
  conta_id    integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  etiqueta_id integer NOT NULL,
  entidade    text NOT NULL CHECK (entidade IN ('cliente', 'processo', 'tarefa', 'honorario')),
  entidade_id integer NOT NULL,
  PRIMARY KEY (conta_id, etiqueta_id, entidade, entidade_id),
  FOREIGN KEY (conta_id, etiqueta_id) REFERENCES etiquetas (conta_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS etiquetas_itens_entidade ON etiquetas_itens (conta_id, entidade, entidade_id);

-- campos que o escritório controla (número do benefício, data da perícia, fase interna...)
CREATE TABLE IF NOT EXISTS campos_personalizados (
  id        serial PRIMARY KEY,
  conta_id  integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  entidade  text NOT NULL CHECK (entidade IN ('cliente', 'processo')),
  nome      text NOT NULL CHECK (char_length(nome) BETWEEN 1 AND 60),
  tipo      text NOT NULL DEFAULT 'texto' CHECK (tipo IN ('texto', 'numero', 'data', 'opcao')),
  opcoes    jsonb NOT NULL DEFAULT '[]',
  ordem     integer NOT NULL DEFAULT 0,
  ativo     boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id)
);
CREATE TABLE IF NOT EXISTS campos_valores (
  conta_id    integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  campo_id    integer NOT NULL,
  entidade_id integer NOT NULL,
  valor       text NOT NULL CHECK (char_length(valor) BETWEEN 1 AND 500),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conta_id, campo_id, entidade_id),
  FOREIGN KEY (conta_id, campo_id) REFERENCES campos_personalizados (conta_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS campos_valores_entidade ON campos_valores (conta_id, entidade_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['etiquetas', 'etiquetas_itens', 'campos_personalizados', 'campos_valores']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'isolamento') THEN
      EXECUTE format('CREATE POLICY isolamento ON %I USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual())', t);
    END IF;
  END LOOP;
END $$;
