-- OpenJus: assinatura da agenda por link (formato iCalendar), para ler no Google Agenda, no iPhone e no Mac.
-- Um link por pessoa. No banco fica só o SHA-256 do segredo; gerar outro link troca o hash e o antigo para de funcionar.
CREATE TABLE IF NOT EXISTS agenda_assinaturas (
  id            serial PRIMARY KEY,
  conta_id      integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  usuario_id    integer NOT NULL,
  token_hash    text NOT NULL,
  escopo        text NOT NULL DEFAULT 'minha' CHECK (escopo IN ('minha', 'escritorio')),
  com_nomes     boolean NOT NULL DEFAULT true,   -- false: o evento sai sem nome de cliente nem número de processo
  criado_em     timestamptz NOT NULL DEFAULT now(),
  acessos       integer NOT NULL DEFAULT 0,
  ultimo_acesso_em timestamptz,
  UNIQUE (conta_id, id),
  UNIQUE (conta_id, usuario_id),
  FOREIGN KEY (conta_id, usuario_id) REFERENCES usuarios (conta_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS agenda_assinaturas_hash ON agenda_assinaturas (token_hash);
ALTER TABLE agenda_assinaturas ENABLE ROW LEVEL SECURITY;
ALTER TABLE agenda_assinaturas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS isolamento ON agenda_assinaturas;
CREATE POLICY isolamento ON agenda_assinaturas USING (conta_id = conta_atual()) WITH CHECK (conta_id = conta_atual());
