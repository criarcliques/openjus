-- OpenJus: sugestões de melhoria (Ajuda › Sugerir melhoria). A pessoa conta o que falta, o que atrapalha ou o que gostou;
-- a equipe do produto responde e muda a situação. Cada escritório só enxerga as suas.
CREATE TABLE IF NOT EXISTS sugestoes (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  usuario_id    integer,
  tipo          text NOT NULL DEFAULT 'melhoria' CHECK (tipo IN ('melhoria', 'problema', 'elogio')),
  -- área do sistema a que a sugestão se refere (id da tela do menu), opcional
  area          text CHECK (area IS NULL OR char_length(area) <= 40),
  titulo        text NOT NULL CHECK (char_length(titulo) BETWEEN 4 AND 120),
  descricao     text NOT NULL CHECK (char_length(descricao) BETWEEN 10 AND 4000),
  -- com que frequência isso pesa no dia a dia: ajuda a priorizar
  impacto       text NOT NULL DEFAULT 'as_vezes' CHECK (impacto IN ('todo_dia', 'toda_semana', 'as_vezes')),
  situacao      text NOT NULL DEFAULT 'recebida' CHECK (situacao IN ('recebida', 'em_analise', 'planejada', 'entregue', 'nao_agora')),
  -- resposta da equipe do produto, quando houver
  resposta      text CHECK (resposta IS NULL OR char_length(resposta) <= 2000),
  respondido_em timestamptz,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, usuario_id) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (usuario_id)
);
CREATE INDEX IF NOT EXISTS sugestoes_conta_idx ON sugestoes (conta_id, criado_em DESC);
ALTER TABLE sugestoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE sugestoes FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'sugestoes' AND policyname = 'isolamento') THEN
    CREATE POLICY isolamento ON sugestoes USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual());
  END IF;
END $$;
