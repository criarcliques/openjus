-- OpenJus: dados pessoais estruturados do cliente, perfil do escritório e advogados outorgados, para o motor de
-- variáveis dos documentos (src/doc/variaveis.js): qualificação completa, concordância de gênero, endereço por partes.
--
-- clientes_dados é 1:1 com clientes. É dado pessoal: entra na exportação e na anonimização da LGPD
-- (src/rotas-lgpd.js). Os dados bancários e o PIX NÃO ficam aqui: já moram em clientes (migração 065), com a regra de
-- que só advogado altera. As etiquetas também não: têm tabela própria (migração 067).
CREATE TABLE IF NOT EXISTS clientes_dados (
  conta_id        integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  cliente_id      integer NOT NULL,
  sexo            text CHECK (sexo IS NULL OR sexo IN ('M', 'F')),
  nacionalidade   text CHECK (nacionalidade IS NULL OR char_length(nacionalidade) <= 60),
  estado_civil    text CHECK (estado_civil IS NULL OR estado_civil IN ('solteiro', 'casado', 'uniao_estavel', 'separado', 'divorciado', 'viuvo')),
  profissao       text CHECK (profissao IS NULL OR char_length(profissao) <= 100),
  data_nascimento date,
  nome_mae        text CHECK (nome_mae IS NULL OR char_length(nome_mae) <= 160),
  nome_pai        text CHECK (nome_pai IS NULL OR char_length(nome_pai) <= 160),
  rg              text CHECK (rg IS NULL OR char_length(rg) <= 30),
  rg_orgao        text CHECK (rg_orgao IS NULL OR char_length(rg_orgao) <= 30),   -- ex.: "SSP/PE"
  rg_emissao      date,
  nit             text CHECK (nit IS NULL OR nit ~ '^[0-9.-]{0,20}$'),            -- NIT/PIS/PASEP
  cep             text CHECK (cep IS NULL OR cep ~ '^[0-9]{5}-?[0-9]{3}$'),
  logradouro      text CHECK (logradouro IS NULL OR char_length(logradouro) <= 160),
  numero          text CHECK (numero IS NULL OR char_length(numero) <= 20),
  complemento     text CHECK (complemento IS NULL OR char_length(complemento) <= 80),
  bairro          text CHECK (bairro IS NULL OR char_length(bairro) <= 80),
  cidade          text CHECK (cidade IS NULL OR char_length(cidade) <= 80),
  uf              text CHECK (uf IS NULL OR uf ~ '^[A-Z]{2}$'),
  -- representação legal (menor, incapaz, curatelado): { nome, cpf, qualidade: 'mae'|'pai'|'tutor'|'curador'|'outro' }
  representante   jsonb CHECK (representante IS NULL OR jsonb_typeof(representante) = 'object'),
  atualizado_por  integer,
  atualizado_em   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conta_id, cliente_id),
  FOREIGN KEY (conta_id, cliente_id) REFERENCES clientes (conta_id, id) ON DELETE CASCADE,
  FOREIGN KEY (conta_id, atualizado_por) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (atualizado_por)
);

-- perfil do escritório (1 linha por conta): alimenta as variáveis escritorio_*
CREATE TABLE IF NOT EXISTS escritorio_perfil (
  conta_id       integer PRIMARY KEY DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  nome_exibicao  text CHECK (nome_exibicao IS NULL OR char_length(nome_exibicao) <= 160),
  documento      text CHECK (documento IS NULL OR char_length(documento) <= 20),          -- CNPJ (ou CPF, advogado individual)
  oab_sociedade  text CHECK (oab_sociedade IS NULL OR char_length(oab_sociedade) <= 40),  -- registro da sociedade na OAB
  cep            text CHECK (cep IS NULL OR cep ~ '^[0-9]{5}-?[0-9]{3}$'),
  logradouro     text CHECK (logradouro IS NULL OR char_length(logradouro) <= 160),
  numero         text CHECK (numero IS NULL OR char_length(numero) <= 20),
  complemento    text CHECK (complemento IS NULL OR char_length(complemento) <= 80),
  bairro         text CHECK (bairro IS NULL OR char_length(bairro) <= 80),
  cidade         text CHECK (cidade IS NULL OR char_length(cidade) <= 80),
  uf             text CHECK (uf IS NULL OR uf ~ '^[A-Z]{2}$'),
  email          text CHECK (email IS NULL OR char_length(email) <= 200),
  telefone       text CHECK (telefone IS NULL OR char_length(telefone) <= 30),
  site           text CHECK (site IS NULL OR char_length(site) <= 200),
  atualizado_por integer,
  atualizado_em  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (conta_id, atualizado_por) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (atualizado_por)
);

-- advogados que aparecem como outorgados/contratados nos documentos (podem ou não ser usuários do sistema)
CREATE TABLE IF NOT EXISTS doc_outorgados (
  id                    serial PRIMARY KEY,
  conta_id              integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  usuario_id            integer,
  nome                  text NOT NULL CHECK (char_length(nome) BETWEEN 1 AND 160),
  oab                   text NOT NULL CHECK (char_length(oab) BETWEEN 1 AND 30),         -- ex.: "00.000/PE"
  sexo                  text CHECK (sexo IS NULL OR sexo IN ('M', 'F')),
  cpf                   text CHECK (cpf IS NULL OR char_length(cpf) <= 14),
  nacionalidade         text CHECK (nacionalidade IS NULL OR char_length(nacionalidade) <= 60),
  estado_civil          text CHECK (estado_civil IS NULL OR estado_civil IN ('solteiro', 'casado', 'uniao_estavel', 'separado', 'divorciado', 'viuvo')),
  email                 text CHECK (email IS NULL OR char_length(email) <= 200),
  telefone              text CHECK (telefone IS NULL OR char_length(telefone) <= 30),
  endereco_profissional text CHECK (endereco_profissional IS NULL OR char_length(endereco_profissional) <= 300),
  padrao                boolean NOT NULL DEFAULT true,   -- entra por padrão nos documentos
  ativo                 boolean NOT NULL DEFAULT true,
  ordem                 integer NOT NULL DEFAULT 0,
  criado_em             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, usuario_id) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (usuario_id)
);
CREATE INDEX IF NOT EXISTS doc_outorgados_conta ON doc_outorgados (conta_id, ativo, ordem);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clientes_dados', 'escritorio_perfil', 'doc_outorgados'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'isolamento') THEN
      EXECUTE format('CREATE POLICY isolamento ON %I USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual())', t);
    END IF;
  END LOOP;
END $$;
