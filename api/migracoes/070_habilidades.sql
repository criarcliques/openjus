-- OpenJus: Habilidades do escritório. O escritório escreve uma vez como faz cada tarefa e a IA segue essas instruções
-- para toda a equipe (assistente do processo: resumo, próximos passos, mensagem ao cliente, minuta).
CREATE TABLE IF NOT EXISTS habilidades (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  nome          text NOT NULL CHECK (char_length(nome) BETWEEN 1 AND 80),
  -- em que pedido a instrução entra
  quando        text NOT NULL DEFAULT 'sempre' CHECK (quando IN ('sempre', 'resumir', 'proximos_passos', 'mensagem_cliente', 'peca')),
  instrucoes    text NOT NULL CHECK (char_length(instrucoes) BETWEEN 1 AND 4000),
  ativa         boolean NOT NULL DEFAULT true,
  criado_por    integer,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, criado_por) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (criado_por)
);
ALTER TABLE habilidades ENABLE ROW LEVEL SECURITY;
ALTER TABLE habilidades FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'habilidades' AND policyname = 'isolamento') THEN
    CREATE POLICY isolamento ON habilidades USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual());
  END IF;
END $$;
