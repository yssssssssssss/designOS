CREATE TABLE IF NOT EXISTS project_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id VARCHAR(120) NOT NULL,
  requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
  tool_run_id UUID REFERENCES tool_runs(id) ON DELETE SET NULL,
  source_kind VARCHAR(40) NOT NULL CHECK (
    source_kind IN ('oxygen_metasearch', 'oxygen_kb', 'oxygen_comment', 'tool', 'document', 'manual')
  ),
  source_title VARCHAR(255) NOT NULL,
  summary TEXT,
  content TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_url TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_project_sources_project
  ON project_sources(project_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_project_sources_kind
  ON project_sources(source_kind, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_project_sources_tool_run
  ON project_sources(tool_run_id);

DROP TRIGGER IF EXISTS update_project_sources_updated_at ON project_sources;
CREATE TRIGGER update_project_sources_updated_at BEFORE UPDATE ON project_sources
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
