-- OpenJus IA: propostas. A IA não grava nada no escritório: ela monta a proposta (uma tarefa, um compromisso, um
-- prazo) e a pessoa confirma ou descarta na tela. Só a confirmação cria o registro, pela mesma rota e com as mesmas
-- regras de quem cria à mão. A proposta é de quem conversou (mesma privacidade da conversa).
CREATE TABLE IF NOT EXISTS ia_propostas (
  id          serial PRIMARY KEY,
  conta_id    integer NOT NULL DEFAULT conta_atual() REFERENCES contas(id) ON DELETE CASCADE,
  conversa_id integer NOT NULL,
  usuario_id  integer NOT NULL,
  tipo        text NOT NULL CHECK (tipo IN ('tarefa', 'compromisso', 'prazo')),
  dados       jsonb NOT NULL CHECK (jsonb_typeof(dados) = 'object'),   -- o corpo que a rota de criação recebe
  cartao      jsonb NOT NULL CHECK (jsonb_typeof(cartao) = 'object'),  -- o que a tela mostra: { titulo, linhas: [{ rotulo, valor }], aviso? }
  estado      text NOT NULL DEFAULT 'pendente' CHECK (estado IN ('pendente', 'confirmada', 'descartada', 'expirada')),
  criado_id   integer,                                                  -- id do registro criado na confirmação
  criado_em   timestamptz NOT NULL DEFAULT now(),
  decidido_em timestamptz,
  FOREIGN KEY (conta_id, conversa_id) REFERENCES ia_conversas (conta_id, id) ON DELETE CASCADE,
  FOREIGN KEY (conta_id, usuario_id) REFERENCES usuarios (conta_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ia_propostas_conversa ON ia_propostas (conta_id, conversa_id, id);

ALTER TABLE ia_propostas ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_propostas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS isolamento ON ia_propostas;
CREATE POLICY isolamento ON ia_propostas
  USING (conta_id = conta_atual() AND registro_do_usuario(usuario_id))
  WITH CHECK (conta_id = conta_atual() AND registro_do_usuario(usuario_id));
