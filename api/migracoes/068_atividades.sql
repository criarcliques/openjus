-- OpenJus: painel de atividades. Cada tarefa passa a ter três papéis (quem executa, quem revisa e quem acompanha) e
-- cada pessoa guarda as suas visões (um conjunto de filtros com nome).
ALTER TABLE tarefas ADD COLUMN IF NOT EXISTS revisor_id integer;
CREATE TABLE IF NOT EXISTS tarefa_interessados (
  conta_id   integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  tarefa_id  integer NOT NULL,
  usuario_id integer NOT NULL,
  PRIMARY KEY (conta_id, tarefa_id, usuario_id),
  FOREIGN KEY (conta_id, tarefa_id) REFERENCES tarefas (conta_id, id) ON DELETE CASCADE,
  FOREIGN KEY (conta_id, usuario_id) REFERENCES usuarios (conta_id, id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS atividades_visoes (
  id         serial PRIMARY KEY,
  conta_id   integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  usuario_id integer NOT NULL,
  nome       text NOT NULL CHECK (char_length(nome) BETWEEN 1 AND 60),
  filtros    jsonb NOT NULL DEFAULT '{}',
  criado_em  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, usuario_id) REFERENCES usuarios (conta_id, id) ON DELETE CASCADE
);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tarefa_interessados', 'atividades_visoes']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'isolamento') THEN
      EXECUTE format('CREATE POLICY isolamento ON %I USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual())', t);
    END IF;
  END LOOP;
END $$;
