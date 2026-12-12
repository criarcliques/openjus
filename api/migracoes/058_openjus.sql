-- OpenJus (fork do Rito): quadro de tarefas (kanban), link compartilhável do processo, assinatura eletrônica,
-- publicação que vira prazo e tarefa, e cofre de certificados e códigos de acesso (2FA).
-- Todas as tabelas seguem o padrão do projeto: conta_id com conta_atual() e RLS de isolamento por escritório.

-- ---------- 1. Kanban de tarefas ----------
ALTER TABLE tarefas ADD COLUMN IF NOT EXISTS etapa text NOT NULL DEFAULT 'a_fazer'
  CHECK (etapa IN ('a_fazer', 'fazendo', 'aguardando', 'feito'));
ALTER TABLE tarefas ADD COLUMN IF NOT EXISTS ordem double precision NOT NULL DEFAULT 0;
ALTER TABLE tarefas ADD COLUMN IF NOT EXISTS origem text NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'automacao'));
ALTER TABLE tarefas ADD COLUMN IF NOT EXISTS intimacao_id integer;
UPDATE tarefas SET etapa = 'feito' WHERE situacao = 'concluida' AND etapa <> 'feito';
CREATE INDEX IF NOT EXISTS tarefas_kanban ON tarefas (conta_id, etapa, ordem);

-- a situação (aberta/concluída) e a coluna do quadro andam juntas, venha a mudança de onde vier
CREATE OR REPLACE FUNCTION tarefa_etapa_e_situacao() RETURNS trigger AS $$
BEGIN
  IF NEW.situacao IS DISTINCT FROM OLD.situacao THEN
    IF NEW.situacao = 'concluida' THEN NEW.etapa := 'feito';
    ELSIF OLD.situacao = 'concluida' AND NEW.etapa = 'feito' THEN NEW.etapa := 'a_fazer';
    END IF;
  ELSIF NEW.etapa IS DISTINCT FROM OLD.etapa AND NEW.situacao <> 'cancelada' THEN
    IF NEW.etapa = 'feito' THEN NEW.situacao := 'concluida'; NEW.concluida_em := now();
    ELSE NEW.situacao := 'aberta'; NEW.concluida_em := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_tarefa_etapa ON tarefas;
CREATE TRIGGER trg_tarefa_etapa BEFORE UPDATE ON tarefas FOR EACH ROW EXECUTE FUNCTION tarefa_etapa_e_situacao();

-- ---------- 2. Publicação vira prazo e tarefa ----------
ALTER TABLE prazos ADD COLUMN IF NOT EXISTS origem text NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'automacao'));
ALTER TABLE prazos ADD COLUMN IF NOT EXISTS conferido_em timestamptz;
ALTER TABLE prazos ADD COLUMN IF NOT EXISTS conferido_por integer;

-- preferências do OpenJus por escritório (automação ligada ou não, etc.)
CREATE TABLE IF NOT EXISTS openjus_config (
  conta_id      integer PRIMARY KEY DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  dados         jsonb NOT NULL DEFAULT '{}',
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

-- o que a automação fez com cada publicação (uma linha por intimação: nunca processa duas vezes)
CREATE TABLE IF NOT EXISTS automacao_publicacoes (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  intimacao_id  integer NOT NULL,
  prazo_id      integer,
  tarefa_id     integer,
  fonte         text NOT NULL CHECK (fonte IN ('ia', 'regras')),
  resultado     text NOT NULL CHECK (resultado IN ('criado', 'sem_prazo', 'ignorado')),
  analise       jsonb NOT NULL DEFAULT '{}',
  criado_em     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, intimacao_id),
  FOREIGN KEY (conta_id, intimacao_id) REFERENCES intimacoes (conta_id, id) ON DELETE CASCADE,
  FOREIGN KEY (conta_id, prazo_id) REFERENCES prazos (conta_id, id) ON DELETE SET NULL (prazo_id),
  FOREIGN KEY (conta_id, tarefa_id) REFERENCES tarefas (conta_id, id) ON DELETE SET NULL (tarefa_id)
);

-- ---------- 3. Link compartilhável do processo ----------
-- O link leva o número do escritório e um segredo; no banco fica só o SHA-256 do segredo.
CREATE TABLE IF NOT EXISTS links_processo (
  id               serial PRIMARY KEY,
  conta_id         integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  processo_id      integer NOT NULL,
  cliente_id       integer,
  token_hash       text NOT NULL,
  expira_em        timestamptz,
  revogado_em      timestamptz,
  acessos          integer NOT NULL DEFAULT 0,
  ultimo_acesso_em timestamptz,
  relatorio        text,
  relatorio_fonte  text,
  relatorio_em     timestamptz,
  criado_por       integer,
  criado_em        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  UNIQUE (token_hash),
  FOREIGN KEY (conta_id, processo_id) REFERENCES processos (conta_id, id) ON DELETE CASCADE,
  FOREIGN KEY (conta_id, cliente_id) REFERENCES clientes (conta_id, id) ON DELETE SET NULL (cliente_id),
  FOREIGN KEY (conta_id, criado_por) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (criado_por)
);
CREATE INDEX IF NOT EXISTS links_processo_proc ON links_processo (conta_id, processo_id);

-- ---------- 4. Assinatura eletrônica ----------
CREATE TABLE IF NOT EXISTS assinatura_envelopes (
  id                  serial PRIMARY KEY,
  conta_id            integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  titulo              text NOT NULL CHECK (length(titulo) <= 200),
  mensagem            text CHECK (mensagem IS NULL OR length(mensagem) <= 1000),
  documento_id        integer NOT NULL,
  sha256              text NOT NULL,
  cliente_id          integer,
  processo_id         integer,
  em_ordem            boolean NOT NULL DEFAULT false,
  situacao            text NOT NULL DEFAULT 'aguardando' CHECK (situacao IN ('aguardando', 'concluido', 'cancelado', 'recusado')),
  documento_final_id  integer,
  criado_por          integer,
  criado_em           timestamptz NOT NULL DEFAULT now(),
  concluido_em        timestamptz,
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, documento_id) REFERENCES documentos_arquivos (conta_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (conta_id, documento_final_id) REFERENCES documentos_arquivos (conta_id, id) ON DELETE SET NULL (documento_final_id),
  FOREIGN KEY (conta_id, cliente_id) REFERENCES clientes (conta_id, id) ON DELETE SET NULL (cliente_id),
  FOREIGN KEY (conta_id, processo_id) REFERENCES processos (conta_id, id) ON DELETE SET NULL (processo_id),
  FOREIGN KEY (conta_id, criado_por) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (criado_por)
);
CREATE INDEX IF NOT EXISTS assinatura_envelopes_lista ON assinatura_envelopes (conta_id, criado_em DESC);

CREATE TABLE IF NOT EXISTS assinatura_signatarios (
  id              serial PRIMARY KEY,
  conta_id        integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  envelope_id     integer NOT NULL,
  nome            text NOT NULL CHECK (length(nome) <= 160),
  email           text CHECK (email IS NULL OR length(email) <= 200),
  telefone        text CHECK (telefone IS NULL OR length(telefone) <= 30),
  cpf             text CHECK (cpf IS NULL OR length(cpf) <= 14),
  papel           text NOT NULL DEFAULT 'Signatário' CHECK (length(papel) <= 60),
  ordem           integer NOT NULL DEFAULT 1,
  token_hash      text NOT NULL,
  situacao        text NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente', 'assinado', 'recusado')),
  visualizado_em  timestamptz,
  assinado_em     timestamptz,
  nome_informado  text,
  cpf_informado   text,
  assinatura_tipo text CHECK (assinatura_tipo IS NULL OR assinatura_tipo IN ('desenho', 'digitada')),
  assinatura_img  text CHECK (assinatura_img IS NULL OR length(assinatura_img) <= 300000),
  ip              text,
  agente          text,
  geo             jsonb,
  recusa_motivo   text,
  UNIQUE (conta_id, id),
  UNIQUE (token_hash),
  FOREIGN KEY (conta_id, envelope_id) REFERENCES assinatura_envelopes (conta_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS assinatura_signatarios_env ON assinatura_signatarios (conta_id, envelope_id, ordem);

-- trilha de evidências: somente inclusão
CREATE TABLE IF NOT EXISTS assinatura_eventos (
  id             bigserial PRIMARY KEY,
  conta_id       integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  envelope_id    integer NOT NULL,
  signatario_id  integer,
  tipo           text NOT NULL,
  ip             text,
  agente         text,
  detalhe        jsonb NOT NULL DEFAULT '{}',
  criado_em      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (conta_id, envelope_id) REFERENCES assinatura_envelopes (conta_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS assinatura_eventos_env ON assinatura_eventos (conta_id, envelope_id, id);

-- ---------- 5. Cofre de certificados e códigos de acesso ----------
CREATE TABLE IF NOT EXISTS cofre_itens (
  id           serial PRIMARY KEY,
  conta_id     integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  tipo         text NOT NULL CHECK (tipo IN ('certificado', 'totp')),
  nome         text NOT NULL CHECK (length(nome) <= 120),
  sistema      text CHECK (sistema IS NULL OR length(sistema) <= 60),   -- pje, eproc, esaj...
  titular      text,
  documento    text,            -- CPF/CNPJ do titular (do certificado)
  emissor      text,
  valido_de    date,
  valido_ate   date,
  impressao    text,            -- SHA-1 do certificado (thumbprint)
  segredo      text NOT NULL,   -- cifrado (src/segredos.js): o .pfx em base64 ou a semente do TOTP
  senha        text,            -- cifrada: senha do .pfx
  ativo        boolean NOT NULL DEFAULT true,
  criado_por   integer,
  criado_em    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conta_id, id),
  FOREIGN KEY (conta_id, criado_por) REFERENCES usuarios (conta_id, id) ON DELETE SET NULL (criado_por)
);

CREATE TABLE IF NOT EXISTS cofre_permissoes (
  conta_id    integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  item_id     integer NOT NULL,
  usuario_id  integer NOT NULL,
  PRIMARY KEY (conta_id, item_id, usuario_id),
  FOREIGN KEY (conta_id, item_id) REFERENCES cofre_itens (conta_id, id) ON DELETE CASCADE,
  FOREIGN KEY (conta_id, usuario_id) REFERENCES usuarios (conta_id, id) ON DELETE CASCADE
);

-- quem usou o quê e quando: somente inclusão
CREATE TABLE IF NOT EXISTS cofre_usos (
  id          bigserial PRIMARY KEY,
  conta_id    integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  item_id     integer NOT NULL,
  usuario_id  integer,
  acao        text NOT NULL CHECK (acao IN ('codigo', 'baixar', 'cadastrar', 'permissao', 'desativar')),
  sistema     text,
  ip          text,
  agente      text,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (conta_id, item_id) REFERENCES cofre_itens (conta_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS cofre_usos_item ON cofre_usos (conta_id, item_id, id DESC);

CREATE OR REPLACE FUNCTION bloquear_alteracao_trilha() RETURNS trigger AS $$
BEGIN
  -- a remoção em cascata do escritório inteiro continua permitida
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM contas WHERE id = OLD.conta_id) THEN RETURN OLD; END IF;
  -- remoção em cascata do envelope ou do item: permitida (cada tabela tem a sua coluna, por isso os IFs separados)
  IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'assinatura_eventos' THEN
    IF NOT EXISTS (SELECT 1 FROM assinatura_envelopes e WHERE e.id = OLD.envelope_id) THEN RETURN OLD; END IF;
  ELSIF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'cofre_usos' THEN
    IF NOT EXISTS (SELECT 1 FROM cofre_itens c WHERE c.id = OLD.item_id) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'Esta trilha é somente inclusão e não pode ser alterada ou apagada.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_assinatura_eventos_inclusao ON assinatura_eventos;
CREATE TRIGGER trg_assinatura_eventos_inclusao BEFORE UPDATE OR DELETE ON assinatura_eventos
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao_trilha();
DROP TRIGGER IF EXISTS trg_cofre_usos_inclusao ON cofre_usos;
CREATE TRIGGER trg_cofre_usos_inclusao BEFORE UPDATE OR DELETE ON cofre_usos
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao_trilha();

-- ---------- RLS ----------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['openjus_config', 'automacao_publicacoes', 'links_processo', 'assinatura_envelopes',
    'assinatura_signatarios', 'assinatura_eventos', 'cofre_itens', 'cofre_permissoes', 'cofre_usos']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = t AND policyname = 'isolamento') THEN
      EXECUTE format('CREATE POLICY isolamento ON %I USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual())', t);
    END IF;
  END LOOP;
END $$;
