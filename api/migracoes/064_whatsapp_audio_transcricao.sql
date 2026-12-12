-- Áudio recebido no WhatsApp: transcrição e análise feitas no clique (src/transcricao.js).
-- A mídia recebida do contato entra na mesma tabela das enviadas (criado_por nulo = veio do contato).
-- O texto da transcrição e a análise ficam junto da mídia; o motor (local ou chave do escritório) fica registrado.

ALTER TABLE wa_midias ADD COLUMN IF NOT EXISTS recebida boolean NOT NULL DEFAULT false;
ALTER TABLE wa_midias ADD COLUMN IF NOT EXISTS transcricao text;
ALTER TABLE wa_midias ADD COLUMN IF NOT EXISTS transcricao_estado text CHECK (transcricao_estado IN ('fila', 'pronta', 'erro'));
ALTER TABLE wa_midias ADD COLUMN IF NOT EXISTS transcricao_erro text;
ALTER TABLE wa_midias ADD COLUMN IF NOT EXISTS transcricao_motor text;      -- local:small, openai:gpt-transcribe, gemini:...
ALTER TABLE wa_midias ADD COLUMN IF NOT EXISTS transcricao_em timestamptz;
ALTER TABLE wa_midias ADD COLUMN IF NOT EXISTS transcricao_por integer;
ALTER TABLE wa_midias ADD COLUMN IF NOT EXISTS analise jsonb;               -- { resumo, pedido, urgencia, sugestao, fonte }
ALTER TABLE wa_midias ADD COLUMN IF NOT EXISTS analise_em timestamptz;

-- escolha do escritório: 'local' (Whisper no servidor, padrão) ou 'chave' (a chave de IA do escritório, OpenAI ou Gemini)
ALTER TABLE wa_conexoes ADD COLUMN IF NOT EXISTS transcricao jsonb NOT NULL DEFAULT '{}';
