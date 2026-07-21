CREATE TABLE IF NOT EXISTS user_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id VARCHAR(120),
  requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
  tool_run_id UUID REFERENCES tool_runs(id) ON DELETE SET NULL,
  type VARCHAR(40) NOT NULL CHECK (type IN ('preference', 'workflow', 'decision', 'risk', 'insight')),
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_user_memories_user
  ON user_memories(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_memories_project
  ON user_memories(project_id, created_at DESC);
