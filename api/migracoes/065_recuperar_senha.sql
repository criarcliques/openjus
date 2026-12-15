-- OpenJus: recuperação de senha por e-mail.
-- Guarda só o SHA-256 do token do link (o token em si vai apenas no e-mail). Vale 1 hora e é de uso único.
-- Sem RLS, como sessoes: é consultada antes de saber de qual escritório é a pessoa.
CREATE TABLE IF NOT EXISTS recuperacoes_senha (
  id          text PRIMARY KEY,
  usuario_id  integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  criado_em   timestamp(0) NOT NULL DEFAULT LOCALTIMESTAMP(0),
  expira_em   timestamp(0) NOT NULL,
  usado_em    timestamp(0),
  ip          text
);
CREATE INDEX IF NOT EXISTS recuperacoes_senha_usuario ON recuperacoes_senha (usuario_id);
CREATE INDEX IF NOT EXISTS recuperacoes_senha_expira ON recuperacoes_senha (expira_em);
