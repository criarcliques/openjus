-- OpenJus v2: Bom dia do escritório, funil de leads em quadro, importador, detector de precatório/RPV e previsão de caixa.

-- ---------- 1. Detector de precatório e RPV ----------
-- Só marca o processo (selo e filtro). Não há oferta nem envio de dado para fora do escritório.
ALTER TABLE processos ADD COLUMN IF NOT EXISTS requisitorio text CHECK (requisitorio IS NULL OR requisitorio IN ('precatorio', 'rpv'));
ALTER TABLE processos ADD COLUMN IF NOT EXISTS requisitorio_em date;                       -- data da movimentação que indicou a expedição
ALTER TABLE processos ADD COLUMN IF NOT EXISTS fase_execucao boolean NOT NULL DEFAULT false; -- cumprimento de sentença ou execução
ALTER TABLE processos ADD COLUMN IF NOT EXISTS ente_publico boolean NOT NULL DEFAULT false;  -- há ente público no polo passivo (ou na classe)
ALTER TABLE processos ADD COLUMN IF NOT EXISTS credito_base text;                           -- por que foi marcado (para o advogado conferir)
ALTER TABLE processos ADD COLUMN IF NOT EXISTS credito_avaliado_em timestamptz;
CREATE INDEX IF NOT EXISTS processos_requisitorio ON processos (conta_id) WHERE requisitorio IS NOT NULL OR (fase_execucao AND ente_publico);

-- ---------- 2. Funil de leads em quadro ----------
ALTER TABLE leads ADD COLUMN IF NOT EXISTS funil_ordem double precision NOT NULL DEFAULT 0;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS funil_em timestamptz NOT NULL DEFAULT now();
ALTER TABLE leads ADD COLUMN IF NOT EXISTS motivo_perda text CHECK (motivo_perda IS NULL OR length(motivo_perda) <= 200);
ALTER TABLE leads ADD COLUMN IF NOT EXISTS valor_estimado_centavos bigint CHECK (valor_estimado_centavos IS NULL OR valor_estimado_centavos >= 0);
CREATE INDEX IF NOT EXISTS leads_funil_quadro ON leads (conta_id, funil, funil_ordem);

-- a data de entrada na etapa acompanha qualquer mudança do funil (assistente, rotas antigas ou o quadro)
CREATE OR REPLACE FUNCTION lead_funil_em() RETURNS trigger AS $$
BEGIN
  IF NEW.funil IS DISTINCT FROM OLD.funil THEN
    NEW.funil_em := now();
    IF NEW.funil <> 'perdido' THEN NEW.motivo_perda := NULL; END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_lead_funil_em ON leads;
CREATE TRIGGER trg_lead_funil_em BEFORE UPDATE ON leads FOR EACH ROW EXECUTE FUNCTION lead_funil_em();

-- ---------- 3. Previsão de caixa ----------
ALTER TABLE honorarios ADD COLUMN IF NOT EXISTS previsao_exito date;                         -- quando o escritório espera receber o êxito
ALTER TABLE honorarios ADD COLUMN IF NOT EXISTS chance_exito smallint CHECK (chance_exito IS NULL OR (chance_exito >= 0 AND chance_exito <= 100));

-- ---------- 4. Bom dia do escritório ----------
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS bom_dia boolean NOT NULL DEFAULT true;         -- a pessoa quer receber o resumo

CREATE TABLE IF NOT EXISTS bom_dia_envios (
  id          bigserial PRIMARY KEY,
  conta_id    integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  usuario_id  integer NOT NULL,
  dia         date NOT NULL,
  situacao    text NOT NULL CHECK (situacao IN ('enviado', 'sem_pendencias', 'falhou')),
  erro        text,
  itens       integer NOT NULL DEFAULT 0,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, usuario_id, dia),                                                        -- nunca dois no mesmo dia
  FOREIGN KEY (conta_id, usuario_id) REFERENCES usuarios (conta_id, id) ON DELETE CASCADE
);

-- ---------- 5. Importador ----------
CREATE TABLE IF NOT EXISTS importacoes (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  tipo          text NOT NULL CHECK (tipo IN ('clientes', 'processos', 'honorarios')),
  arquivo_nome  text,
  total         integer NOT NULL DEFAULT 0,
  criados       integer NOT NULL DEFAULT 0,
  atualizados   integer NOT NULL DEFAULT 0,
  ignorados     integer NOT NULL DEFAULT 0,
  erros         jsonb NOT NULL DEFAULT '[]',
  criado_por    integer,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (conta_id, criado_por) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (criado_por)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bom_dia_envios', 'importacoes']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'isolamento') THEN
      EXECUTE format('CREATE POLICY isolamento ON %I USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual())', t);
    END IF;
  END LOOP;
END $$;
