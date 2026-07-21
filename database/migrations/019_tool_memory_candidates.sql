ALTER TABLE project_memories
  DROP CONSTRAINT IF EXISTS project_memories_type_check;

ALTER TABLE project_memories
  ADD CONSTRAINT project_memories_type_check
  CHECK (type IN ('decision', 'action_item', 'risk', 'insight', 'recommendation', 'evaluation'));

ALTER TABLE user_memories
  DROP CONSTRAINT IF EXISTS user_memories_type_check;

ALTER TABLE user_memories
  ADD CONSTRAINT user_memories_type_check
  CHECK (type IN ('preference', 'workflow', 'decision', 'risk', 'insight', 'recommendation', 'evaluation'));

CREATE TABLE IF NOT EXISTS tool_memory_candidates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tool_run_id UUID NOT NULL REFERENCES tool_runs(id) ON DELETE CASCADE,
  project_id VARCHAR(120),
  requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
  target VARCHAR(20) NOT NULL CHECK (target IN ('personal', 'project')),
  type VARCHAR(40) NOT NULL CHECK (
    type IN ('preference', 'workflow', 'decision', 'risk', 'insight', 'recommendation', 'evaluation')
  ),
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  confidence NUMERIC(4, 3) NOT NULL DEFAULT 0.7,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  created_by UUID NOT NULL REFERENCES users(id),
  confirmed_by UUID REFERENCES users(id),
  confirmed_at TIMESTAMP WITH TIME ZONE,
  rejected_by UUID REFERENCES users(id),
  rejected_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tool_memory_candidates_run
  ON tool_memory_candidates(tool_run_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tool_memory_candidates_project
  ON tool_memory_candidates(project_id, status, created_at DESC);

DROP TRIGGER IF EXISTS update_tool_memory_candidates_updated_at ON tool_memory_candidates;
CREATE TRIGGER update_tool_memory_candidates_updated_at BEFORE UPDATE ON tool_memory_candidates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
