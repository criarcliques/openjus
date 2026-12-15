-- Gerador de documentos (kit do cliente): procuração, contrato de honorários, declarações e termo de renúncia, gerados
-- de uma vez a partir do cadastro (src/doc/gerador.js). Aqui ficam o padrão do escritório (como costuma contratar) e o
-- registro de cada kit gerado.
CREATE TABLE IF NOT EXISTS doc_gerador_config (
  conta_id      integer PRIMARY KEY DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  dados         jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(dados) = 'object'), -- validado em src/doc/gerador.js (lerOpcoes)
  atualizado_por integer,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS doc_kits (
  id          serial PRIMARY KEY,
  conta_id    integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  cliente_id  integer NOT NULL,
  processo_id integer,
  modo        text NOT NULL CHECK (modo IN ('pdf', 'assinatura')),
  -- [{ "tipo", "peca_id", "documento_id", "envelope_id"? }]: só tipos e ids, nenhum dado pessoal
  itens       jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(itens) = 'array'),
  criado_por  integer,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (conta_id, cliente_id) REFERENCES clientes (conta_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS doc_kits_cliente ON doc_kits (conta_id, cliente_id, id DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['doc_gerador_config', 'doc_kits'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'isolamento') THEN
      EXECUTE format('CREATE POLICY isolamento ON %I USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual())', t);
    END IF;
  END LOOP;
END $$;
