-- OpenJus: dados para repasse no cadastro do cliente (banco, agência, conta e chave PIX) e chave de segurança
-- contra o golpe do falso advogado.
--
-- Repasse: na hora de repassar um alvará, uma RPV ou um acordo, a conta do cliente está no cadastro. Trocar esses dados
-- é o caminho clássico de desvio, então só advogado altera e toda mudança vai para a auditoria (regra na API).
--
-- Chave de segurança: uma frase curta que só o cliente e o escritório conhecem. Quem ligar ou escrever "em nome do
-- escritório" pedindo dinheiro e não souber dizer a chave não é do escritório. Fica em texto puro porque a equipe
-- precisa ler para dizer ao cliente; não dá acesso a nada no sistema.
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS banco text;
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS agencia text;
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS conta_bancaria text;
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS conta_tipo text CHECK (conta_tipo IN ('corrente', 'poupanca', 'pagamento'));
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS pix_tipo text CHECK (pix_tipo IN ('cpf', 'cnpj', 'telefone', 'email', 'aleatoria'));
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS pix_chave text;
-- conta de outra pessoa (cônjuge, filho, procurador): quem é o titular
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS titular_nome text;
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS titular_documento text;
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS repasse_atualizado_em timestamptz;
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS repasse_atualizado_por integer;

ALTER TABLE clientes ADD COLUMN IF NOT EXISTS chave_seguranca text;
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS chave_seguranca_em timestamptz;
