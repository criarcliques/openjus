-- OpenJus Previdenciário (P1): análise previdenciária por cliente, com períodos tipados e editáveis.
-- A análise guarda o segurado (sexo, nascimento), a data de referência, as premissas e o último resultado do motor.
-- Cada período guarda a categoria, o tempo especial, a deficiência, a origem (CNIS, carteira, CTC, decisão,
-- digitação) e a justificativa. Toda alteração de período vai para prev_periodos_historico (quem, quando, antes, depois).
-- (073 a 075 ficaram reservadas para a frente de documentos, que trabalha no mesmo repositório.)
CREATE TABLE IF NOT EXISTS prev_analises (
  id              serial PRIMARY KEY,
  conta_id        integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  cliente_id      integer NOT NULL,
  processo_id     integer,
  origem_id       integer,                         -- análise da qual foi duplicada
  titulo          text NOT NULL CHECK (char_length(titulo) BETWEEN 1 AND 160),
  sexo            text NOT NULL CHECK (sexo IN ('M', 'F')),
  data_nascimento date NOT NULL,
  der             date NOT NULL,
  premissas       jsonb NOT NULL DEFAULT '{}',     -- professor, projeção, expectativa de sobrevida, alertas da leitura do CNIS
  resultado       jsonb,                           -- último cálculo (com versao_motor)
  estado          text NOT NULL DEFAULT 'a_conferir' CHECK (estado IN ('a_conferir', 'conferido')),
  conferido_por   integer,
  conferido_em    timestamptz,
  criado_por      integer,
  criado_em       timestamptz NOT NULL DEFAULT now(),
  atualizado_em   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, cliente_id)  REFERENCES clientes  (conta_id, id) ON DELETE CASCADE,
  FOREIGN KEY (conta_id, processo_id) REFERENCES processos (conta_id, id) ON DELETE SET NULL (processo_id),
  FOREIGN KEY (conta_id, conferido_por) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (conferido_por),
  FOREIGN KEY (conta_id, criado_por) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (criado_por)
);
CREATE INDEX IF NOT EXISTS prev_analises_cliente ON prev_analises (conta_id, cliente_id, atualizado_em DESC);

CREATE TABLE IF NOT EXISTS prev_periodos (
  id           serial PRIMARY KEY,
  conta_id     integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  analise_id   integer NOT NULL,
  inicio       date NOT NULL,
  fim          date,
  categoria    text NOT NULL CHECK (categoria IN ('empregado','domestico','avulso','contribuinte_individual','facultativo',
                 'segurado_especial','professor','beneficio_incapacidade','aposentadoria_invalidez','salario_maternidade',
                 'militar','rpps_ctc','internacional','outro')),
  especial     text NOT NULL DEFAULT 'comum' CHECK (especial IN ('comum','especial_25','especial_20','especial_15','personalizado')),
  fator_personalizado text CHECK (fator_personalizado IS NULL OR fator_personalizado ~ '^[0-9]\.[0-9]{1,2}$'),
  deficiencia  text CHECK (deficiencia IN ('leve','moderada','grave')),
  conta_carencia boolean NOT NULL DEFAULT true,
  considerar   boolean NOT NULL DEFAULT true,
  origem       text NOT NULL CHECK (origem IN ('cnis','ctps','ctc','decisao','manual','carta')),
  cnis_seq     integer,
  empregador   text,
  cnpj         text,
  indicadores  text[] NOT NULL DEFAULT '{}',
  justificativa text,                              -- obrigatória para fator personalizado e período fora do CNIS
  ordem        integer NOT NULL DEFAULT 0,
  atualizado_por integer,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CHECK (fim IS NULL OR fim >= inicio),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, analise_id) REFERENCES prev_analises (conta_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS prev_periodos_analise ON prev_periodos (conta_id, analise_id, ordem);

CREATE TABLE IF NOT EXISTS prev_salarios (
  id             serial PRIMARY KEY,
  conta_id       integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  analise_id     integer NOT NULL,
  competencia    date NOT NULL CHECK (extract(day FROM competencia) = 1),
  valor_centavos bigint NOT NULL CHECK (valor_centavos >= 0),
  origem         text NOT NULL DEFAULT 'cnis' CHECK (origem IN ('cnis','ctps','holerite','manual','carta')),
  considerar     boolean NOT NULL DEFAULT true,
  UNIQUE (conta_id, id),
  UNIQUE (conta_id, analise_id, competencia),
  FOREIGN KEY (conta_id, analise_id) REFERENCES prev_analises (conta_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS prev_periodos_historico (
  id           bigserial PRIMARY KEY,
  conta_id     integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  analise_id   integer NOT NULL,
  periodo_id   integer,
  acao         text NOT NULL CHECK (acao IN ('criar', 'alterar', 'remover')),
  antes        jsonb,
  depois       jsonb,
  usuario_id   integer,
  usuario_nome text,
  criado_em    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, analise_id) REFERENCES prev_analises (conta_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS prev_periodos_historico_analise ON prev_periodos_historico (conta_id, analise_id, id DESC);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['prev_analises', 'prev_periodos', 'prev_salarios', 'prev_periodos_historico'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS isolamento ON %I', t);
    EXECUTE format('CREATE POLICY isolamento ON %I USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual())', t);
  END LOOP;
END $$;
