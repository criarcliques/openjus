-- OpenJus: novas calculadoras guardadas na mesma tabela de cálculos (aposentadoria: tempo e regras, rescisão
-- trabalhista, pensão alimentícia em atraso e revisional bancária). A coluna "regime" guarda o subtipo de cada uma.
ALTER TABLE calculos DROP CONSTRAINT IF EXISTS calculos_tipo_check;
ALTER TABLE calculos ADD CONSTRAINT calculos_tipo_check CHECK (tipo IN ('atualizacao', 'previdenciario', 'rescisao', 'alimentos', 'bancario'));
CREATE INDEX IF NOT EXISTS calculos_tipo ON calculos (conta_id, tipo, atualizado_em DESC);
