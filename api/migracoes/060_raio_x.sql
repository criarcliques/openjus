-- OpenJus: Raio-X da carteira. Varre as publicações do DJEN das OABs do escritório (a do advogado e as dos sócios),
-- junta com os processos cadastrados e calcula score e potencial de limite. É uma simulação: não há oferta de crédito.

-- OABs que este escritório colocou no Raio-X. Uma OAB só pode estar ativa em UM escritório (índice único que vale
-- entre escritórios, mesmo com RLS): é a trava mínima contra consultar a carteira de terceiros. A prova de
-- titularidade (certificado + nome no DJEN) entra na próxima etapa.
CREATE TABLE IF NOT EXISTS raiox_oabs (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  numero        text NOT NULL CHECK (numero ~ '^[0-9]{1,7}$'),
  uf            text NOT NULL CHECK (uf ~ '^[A-Z]{2}$'),
  usuario_id    integer,                 -- pessoa da equipe titular da inscrição (null = sócio informado à mão)
  titular_nome  text,                    -- nome que o DJEN traz junto desta inscrição
  situacao      text NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente', 'varrendo', 'pronta', 'erro')),
  progresso     smallint NOT NULL DEFAULT 0 CHECK (progresso BETWEEN 0 AND 100),
  meses         smallint NOT NULL DEFAULT 12,
  erro          text,
  varrida_em    timestamptz,
  removida_em   timestamptz,             -- removida continua contando no teto de OABs do escritório
  criado_por    integer,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, usuario_id) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (usuario_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS raiox_oab_um_escritorio ON raiox_oabs (numero, uf) WHERE removida_em IS NULL;

-- Processos encontrados nas publicações de cada OAB (um por processo e OAB). Não entram no Radar nem em Intimações.
CREATE TABLE IF NOT EXISTS raiox_processos (
  id              bigserial PRIMARY KEY,
  conta_id        integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  oab_id          integer NOT NULL,
  numero_limpo    text NOT NULL,
  numero_cnj      text,
  tribunal        text,
  classe          text,
  orgao           text,
  primeira_pub    date,
  ultima_pub      date,
  publicacoes     integer NOT NULL DEFAULT 0,
  distribuido_em  date,                   -- data da "lista de distribuição", quando o DJEN trouxe
  sinais          jsonb NOT NULL DEFAULT '{}',   -- { sentenca, cumprimento, recurso, requisitorio, suspenso }
  partes          jsonb NOT NULL DEFAULT '[]',   -- [{ nome, polo }]
  UNIQUE (conta_id, oab_id, numero_limpo),
  FOREIGN KEY (conta_id, oab_id) REFERENCES raiox_oabs (conta_id, id) ON DELETE CASCADE
);

-- Trilha de cada Raio-X rodado (quem, quais OABs, o que saiu). Só inclusão.
CREATE TABLE IF NOT EXISTS raiox_consultas (
  id          bigserial PRIMARY KEY,
  conta_id    integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  usuario_id  integer,
  oabs        jsonb NOT NULL,
  processos   integer NOT NULL,
  score       integer,
  potencial_centavos bigint,
  ip          text,
  criado_em   timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS trg_raiox_consultas_trilha ON raiox_consultas;
CREATE TRIGGER trg_raiox_consultas_trilha BEFORE UPDATE OR DELETE ON raiox_consultas FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao_trilha();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['raiox_oabs', 'raiox_processos', 'raiox_consultas']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'isolamento') THEN
      EXECUTE format('CREATE POLICY isolamento ON %I USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual())', t);
    END IF;
  END LOOP;
END $$;
