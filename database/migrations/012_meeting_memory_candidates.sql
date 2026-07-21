-- Meeting summary memory candidates. AI output stays pending until a user confirms it.

CREATE TABLE IF NOT EXISTS project_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id VARCHAR(120),
  requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
  meeting_id UUID REFERENCES meetings(id) ON DELETE SET NULL,
  type VARCHAR(40) NOT NULL CHECK (type IN ('decision', 'action_item', 'risk')),
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  source_candidate_id UUID,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS meeting_memory_update_candidates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id VARCHAR(120),
  requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  type VARCHAR(40) NOT NULL CHECK (type IN ('decision', 'action_item', 'risk')),
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  source_ids TEXT[] NOT NULL DEFAULT '{}',
  confidence NUMERIC(4, 3) NOT NULL DEFAULT 0.8,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'confirmed', 'rejected', 'superseded')
  ),
  created_by UUID NOT NULL REFERENCES users(id),
  confirmed_by UUID REFERENCES users(id),
  confirmed_at TIMESTAMP WITH TIME ZONE,
  rejected_by UUID REFERENCES users(id),
  rejected_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_project_memories_project
  ON project_memories(project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_project_memories_requirement
  ON project_memories(requirement_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_meeting_memory_candidates_meeting
  ON meeting_memory_update_candidates(meeting_id, status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_meeting_memory_candidate_content
  ON meeting_memory_update_candidates(meeting_id, type, title, content);

DROP TRIGGER IF EXISTS update_meeting_memory_candidates_updated_at ON meeting_memory_update_candidates;
CREATE TRIGGER update_meeting_memory_candidates_updated_at BEFORE UPDATE ON meeting_memory_update_candidates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
