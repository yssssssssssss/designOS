-- Project chat sessions store their design project link in metadata.

ALTER TABLE chat_sessions
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_chat_sessions_design_project
  ON chat_sessions ((metadata->>'designProjectId'));
