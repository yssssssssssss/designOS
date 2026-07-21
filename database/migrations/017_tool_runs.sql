CREATE TABLE IF NOT EXISTS tool_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  command VARCHAR(80) NOT NULL,
  title VARCHAR(160) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'queued' CHECK (
    status IN ('queued', 'running', 'completed', 'failed', 'requires_confirmation', 'cancelled')
  ),
  input JSONB NOT NULL DEFAULT '{}'::jsonb,
  result JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT,
  project_id VARCHAR(120),
  requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
  chat_session_id UUID REFERENCES chat_sessions(id) ON DELETE SET NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  confirmed_by UUID REFERENCES users(id),
  confirmed_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tool_runs_project
  ON tool_runs(project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tool_runs_created_by
  ON tool_runs(created_by, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tool_runs_status
  ON tool_runs(status, created_at DESC);

DROP TRIGGER IF EXISTS update_tool_runs_updated_at ON tool_runs;
CREATE TRIGGER update_tool_runs_updated_at BEFORE UPDATE ON tool_runs
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
