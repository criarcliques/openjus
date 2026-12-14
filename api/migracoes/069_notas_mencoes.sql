-- OpenJus: notas em cliente, processo e tarefa, com menção a colegas (@). Quem é mencionado recebe o aviso no sino.
CREATE TABLE IF NOT EXISTS notas (
  id          serial PRIMARY KEY,
  conta_id    integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  entidade    text NOT NULL CHECK (entidade IN ('cliente', 'processo', 'tarefa')),
  entidade_id integer NOT NULL,
  autor_id    integer,
  autor_nome  text NOT NULL,
  texto       text NOT NULL CHECK (char_length(texto) BETWEEN 1 AND 4000),
  criado_em   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, autor_id) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (autor_id)
);
CREATE INDEX IF NOT EXISTS notas_entidade ON notas (conta_id, entidade, entidade_id, criado_em DESC);

CREATE TABLE IF NOT EXISTS notas_mencoes (
  conta_id   integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  nota_id    integer NOT NULL,
  usuario_id integer NOT NULL,
  vista_em   timestamptz,           -- quando o aviso chegou ao sino da pessoa
  criado_em  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conta_id, nota_id, usuario_id),
  FOREIGN KEY (conta_id, nota_id) REFERENCES notas (conta_id, id) ON DELETE CASCADE,
  FOREIGN KEY (conta_id, usuario_id) REFERENCES usuarios (conta_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS notas_mencoes_usuario ON notas_mencoes (conta_id, usuario_id, criado_em DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['notas', 'notas_mencoes']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'isolamento') THEN
      EXECUTE format('CREATE POLICY isolamento ON %I USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual())', t);
    END IF;
  END LOOP;
END $$;
