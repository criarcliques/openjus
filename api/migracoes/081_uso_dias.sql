-- OpenJus: medição de uso do piloto (docs/medicao.md).
--
-- Uma linha por pessoa e por dia em que ela usou o painel. A linha existe = dia ativo. Serve para responder se o bloco
-- de notícias traz o advogado de volta ao OpenJus sem atrapalhar o trabalho, comparando escritórios com e sem o bloco.
--
-- O que NÃO entra aqui, de propósito: id de usuário, id de escritório, nome, e-mail, IP, título ou link de matéria,
-- nome de tela, nada de cliente ou processo. "pessoa" é um pseudônimo (HMAC do id do usuário com USO_CHAVE, que fica só
-- no .env do servidor): sem a chave, a linha não leva a ninguém. Só é gravado com USO_MEDIR=1 e só de advogados.
CREATE TABLE IF NOT EXISTS uso_dias (
  pessoa        text NOT NULL CHECK (pessoa ~ '^[0-9a-f]{32}$'),
  dia           date NOT NULL,                                  -- no fuso do escritório
  -- operação: o primeiro valor do dia
  carga_ms      integer CHECK (carga_ms BETWEEN 0 AND 120000),   -- até a Área de trabalho aparecer
  trabalho_ms   integer CHECK (trabalho_ms BETWEEN 0 AND 1800000), -- da Área de trabalho até abrir a primeira tela
  prazos        boolean NOT NULL DEFAULT false,                  -- abriu a tela de prazos
  -- bloco de notícias (só onde ele existe)
  nt_exposto    boolean NOT NULL DEFAULT false,                  -- o bloco esteve visível
  nt_cliques    smallint NOT NULL DEFAULT 0 CHECK (nt_cliques BETWEEN 0 AND 999),
  nt_lista      smallint NOT NULL DEFAULT 0 CHECK (nt_lista BETWEEN 0 AND 999),
  nt_filtros    smallint NOT NULL DEFAULT 0 CHECK (nt_filtros BETWEEN 0 AND 999),
  nt_coberturas smallint NOT NULL DEFAULT 0 CHECK (nt_coberturas BETWEEN 0 AND 999),
  PRIMARY KEY (pessoa, dia)
);
CREATE INDEX IF NOT EXISTS uso_dias_dia ON uso_dias (dia);

-- Tabela global, sem coluna de escritório (num escritório de uma pessoa só, o escritório identificaria a pessoa).
-- Mesmo modelo das tabelas de notícias e de índices: a RLS fica ligada, com acesso liberado; quem decide é a rota.
ALTER TABLE uso_dias ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS uso_dias_leitura ON uso_dias;
CREATE POLICY uso_dias_leitura ON uso_dias FOR SELECT USING (true);
DROP POLICY IF EXISTS uso_dias_inclusao ON uso_dias;
CREATE POLICY uso_dias_inclusao ON uso_dias FOR INSERT WITH CHECK (true);
DROP POLICY IF EXISTS uso_dias_alteracao ON uso_dias;
CREATE POLICY uso_dias_alteracao ON uso_dias FOR UPDATE USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS uso_dias_exclusao ON uso_dias;
CREATE POLICY uso_dias_exclusao ON uso_dias FOR DELETE USING (true);
