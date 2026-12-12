-- OpenJus: cálculos jurídicos (etapa 1: atualização monetária e juros).

-- Índices oficiais por mês (Selic, IPCA, INPC, IPCA-E, IGP-M, TR, taxa legal, juros da poupança).
-- Tabela GLOBAL: não é de um escritório, todos leem a mesma. Quem grava é a rotina do servidor que sincroniza com o
-- Banco Central (api/src/indices.js); nenhuma rota do painel escreve aqui. O valor fica em TEXTO, do jeito que a fonte
-- publica ("0.97", "0.605306"): o motor lê sem passar por ponto flutuante.
CREATE TABLE IF NOT EXISTS indices_mensais (
  serie         text NOT NULL CHECK (serie ~ '^[a-z0-9_]{2,30}$'),
  competencia   date NOT NULL CHECK (extract(day FROM competencia) = 1),
  valor         text NOT NULL CHECK (valor ~ '^-?[0-9]{1,6}(\.[0-9]{1,12})?$'),   -- percentual do mês
  fonte         text NOT NULL,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (serie, competencia)
);
ALTER TABLE indices_mensais ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS indices_mensais_leitura ON indices_mensais;
CREATE POLICY indices_mensais_leitura ON indices_mensais FOR SELECT USING (true);
DROP POLICY IF EXISTS indices_mensais_inclusao ON indices_mensais;
CREATE POLICY indices_mensais_inclusao ON indices_mensais FOR INSERT WITH CHECK (true);
DROP POLICY IF EXISTS indices_mensais_alteracao ON indices_mensais;
CREATE POLICY indices_mensais_alteracao ON indices_mensais FOR UPDATE USING (true) WITH CHECK (true);

-- Quando cada série foi sincronizada pela última vez e o que deu errado, se deu.
CREATE TABLE IF NOT EXISTS indices_series (
  serie           text PRIMARY KEY CHECK (serie ~ '^[a-z0-9_]{2,30}$'),
  sincronizado_em timestamptz,
  tentativa_em    timestamptz,
  erro            text
);
ALTER TABLE indices_series ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS indices_series_leitura ON indices_series;
CREATE POLICY indices_series_leitura ON indices_series FOR SELECT USING (true);
DROP POLICY IF EXISTS indices_series_inclusao ON indices_series;
CREATE POLICY indices_series_inclusao ON indices_series FOR INSERT WITH CHECK (true);
DROP POLICY IF EXISTS indices_series_alteracao ON indices_series;
CREATE POLICY indices_series_alteracao ON indices_series FOR UPDATE USING (true) WITH CHECK (true);

-- Cálculos guardados pelo escritório. A entrada e o resultado ficam inteiros em JSONB: o resultado traz a memória e a
-- versão do motor, e não muda quando os índices são atualizados depois (para recalcular, a pessoa salva de novo).
-- Todo cálculo nasce "a conferir"; quem marca "conferido" é um(a) advogado(a).
CREATE TABLE IF NOT EXISTS calculos (
  id             serial PRIMARY KEY,
  conta_id       integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  tipo           text NOT NULL DEFAULT 'atualizacao' CHECK (tipo IN ('atualizacao')),
  titulo         text NOT NULL CHECK (char_length(titulo) BETWEEN 1 AND 160),
  regime         text NOT NULL,
  cliente_id     integer,
  processo_id    integer,
  entrada        jsonb NOT NULL,
  resultado      jsonb NOT NULL,
  total_centavos bigint NOT NULL,
  data_final     date NOT NULL,
  estado         text NOT NULL DEFAULT 'a_conferir' CHECK (estado IN ('a_conferir', 'conferido')),
  conferido_por  integer,
  conferido_em   timestamptz,
  criado_por     integer,
  criado_em      timestamptz NOT NULL DEFAULT now(),
  atualizado_em  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, cliente_id) REFERENCES clientes (conta_id, id) ON DELETE SET NULL (cliente_id),
  FOREIGN KEY (conta_id, processo_id) REFERENCES processos (conta_id, id) ON DELETE SET NULL (processo_id),
  FOREIGN KEY (conta_id, criado_por) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (criado_por),
  FOREIGN KEY (conta_id, conferido_por) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (conferido_por)
);
CREATE INDEX IF NOT EXISTS calculos_lista ON calculos (conta_id, atualizado_em DESC);
CREATE INDEX IF NOT EXISTS calculos_cliente ON calculos (conta_id, cliente_id) WHERE cliente_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS calculos_processo ON calculos (conta_id, processo_id) WHERE processo_id IS NOT NULL;

ALTER TABLE calculos ENABLE ROW LEVEL SECURITY;
ALTER TABLE calculos FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'calculos' AND policyname = 'isolamento') THEN
    CREATE POLICY isolamento ON calculos USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual());
  END IF;
END $$;
