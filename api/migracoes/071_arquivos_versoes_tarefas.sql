-- OpenJus: anexos nas atividades e histórico de versões dos arquivos.
--   tarefa_id  : arquivo anexado a uma tarefa (também aparece na pasta do cliente ou do processo da tarefa).
--   raiz_id    : primeiro arquivo da cadeia de versões; versao: 1, 2, 3...; atual: só a última versão é true.
-- Documento assinado continua sem nova versão: correção de assinado entra como adendo (migração 026).
ALTER TABLE documentos_arquivos ADD COLUMN IF NOT EXISTS tarefa_id integer;
ALTER TABLE documentos_arquivos ADD COLUMN IF NOT EXISTS raiz_id integer;
ALTER TABLE documentos_arquivos ADD COLUMN IF NOT EXISTS versao integer NOT NULL DEFAULT 1;
ALTER TABLE documentos_arquivos ADD COLUMN IF NOT EXISTS atual boolean NOT NULL DEFAULT true;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'documentos_arquivos_tarefa_fk') THEN
    ALTER TABLE documentos_arquivos ADD CONSTRAINT documentos_arquivos_tarefa_fk
      FOREIGN KEY (conta_id, tarefa_id) REFERENCES tarefas (conta_id, id) ON DELETE SET NULL (tarefa_id);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS documentos_arquivos_tarefa ON documentos_arquivos (conta_id, tarefa_id) WHERE tarefa_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS documentos_arquivos_raiz ON documentos_arquivos (conta_id, raiz_id) WHERE raiz_id IS NOT NULL;
