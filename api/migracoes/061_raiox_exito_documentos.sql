-- OpenJus: Raio-X, segunda rodada. (1) Taxa de êxito medida pelas sentenças que o DJEN traz. (2) Valores lidos de
-- documentos que o advogado envia (sentença, cumprimento de sentença, autos) para trocar a estimativa por dado real.

-- resultado da sentença mais recente de cada processo visto no DJEN
ALTER TABLE raiox_processos ADD COLUMN IF NOT EXISTS resultado text CHECK (resultado IS NULL OR resultado IN ('procedente', 'parcial', 'improcedente', 'acordo', 'extinto'));
ALTER TABLE raiox_processos ADD COLUMN IF NOT EXISTS resultado_em date;

-- valores confirmados pelo advogado para um processo (cadastrado ou só visto no DJEN). O arquivo enviado NÃO é
-- guardado: ficam os números e os trechos curtos de onde saíram.
CREATE TABLE IF NOT EXISTS raiox_valores (
  id                    serial PRIMARY KEY,
  conta_id              integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  numero_limpo          text NOT NULL CHECK (numero_limpo ~ '^[0-9]{20}$'),
  valor_causa_centavos  bigint CHECK (valor_causa_centavos IS NULL OR valor_causa_centavos >= 0),
  condenacao_centavos   bigint CHECK (condenacao_centavos IS NULL OR condenacao_centavos >= 0),   -- valor da condenação ou da execução
  sucumbencia_pct       numeric(5,2) CHECK (sucumbencia_pct IS NULL OR (sucumbencia_pct >= 0 AND sucumbencia_pct <= 30)),
  fonte                 text NOT NULL DEFAULT 'manual' CHECK (fonte IN ('documento', 'manual')),
  arquivo_nome          text,
  trechos               jsonb NOT NULL DEFAULT '[]',
  confirmado_por        integer,
  atualizado_em         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, numero_limpo)
);
ALTER TABLE raiox_valores ENABLE ROW LEVEL SECURITY;
ALTER TABLE raiox_valores FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'raiox_valores' AND policyname = 'isolamento') THEN
    CREATE POLICY isolamento ON raiox_valores USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual());
  END IF;
END $$;
