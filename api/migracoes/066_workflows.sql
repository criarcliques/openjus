-- OpenJus: Workflows. O escritório monta uma vez a rotina (as tarefas, o prazo de cada uma e os honorários) e aplica
-- a um cliente ou a um processo: as tarefas nascem no Quadro com as datas já contadas.
CREATE TABLE IF NOT EXISTS workflows (
  id                   serial PRIMARY KEY,
  conta_id             integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  nome                 text NOT NULL CHECK (char_length(nome) BETWEEN 1 AND 120),
  descricao            text,
  -- honorários da rotina (opcional): viram um contrato em aberto quando o workflow é aplicado a um cliente
  honorario_descricao  text,
  honorario_centavos   bigint CHECK (honorario_centavos IS NULL OR honorario_centavos > 0),
  honorario_parcelas   integer NOT NULL DEFAULT 1 CHECK (honorario_parcelas BETWEEN 1 AND 120),
  ativo                boolean NOT NULL DEFAULT true,
  criado_por           integer,
  criado_em            timestamptz NOT NULL DEFAULT now(),
  atualizado_em        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, criado_por) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (criado_por)
);

CREATE TABLE IF NOT EXISTS workflow_etapas (
  id           serial PRIMARY KEY,
  conta_id     integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  workflow_id  integer NOT NULL,
  ordem        integer NOT NULL,
  titulo       text NOT NULL CHECK (char_length(titulo) BETWEEN 1 AND 200),
  descricao    text,
  -- prazo contado da data de início da aplicação (0 = no próprio dia)
  dias         integer NOT NULL DEFAULT 0 CHECK (dias BETWEEN 0 AND 3650),
  dias_uteis   boolean NOT NULL DEFAULT true,
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, workflow_id) REFERENCES workflows (conta_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS workflow_etapas_ordem ON workflow_etapas (conta_id, workflow_id, ordem);

-- cada vez que um workflow foi aplicado (para saber de onde veio a tarefa e não aplicar duas vezes sem querer)
CREATE TABLE IF NOT EXISTS workflow_aplicacoes (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  workflow_id   integer,
  workflow_nome text NOT NULL,
  cliente_id    integer,
  processo_id   integer,
  inicio        date NOT NULL,
  tarefas       integer NOT NULL DEFAULT 0,
  honorario_id  integer,
  aplicado_por  integer,
  aplicado_em   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, workflow_id) REFERENCES workflows (conta_id, id) ON DELETE SET NULL (workflow_id),
  FOREIGN KEY (conta_id, cliente_id) REFERENCES clientes (conta_id, id) ON DELETE SET NULL (cliente_id),
  FOREIGN KEY (conta_id, processo_id) REFERENCES processos (conta_id, id) ON DELETE SET NULL (processo_id),
  FOREIGN KEY (conta_id, aplicado_por) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (aplicado_por)
);
ALTER TABLE tarefas ADD COLUMN IF NOT EXISTS workflow_aplicacao_id integer;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['workflows', 'workflow_etapas', 'workflow_aplicacoes']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'isolamento') THEN
      EXECUTE format('CREATE POLICY isolamento ON %I USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual())', t);
    END IF;
  END LOOP;
END $$;
