-- Layered memory governance primitives.
-- DesignOS remains the source of truth; these tables add provenance and short-term chat memory.

CREATE TABLE IF NOT EXISTS memory_source_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_kind VARCHAR(30) NOT NULL CHECK (
    source_kind IN ('chat', 'tool', 'meeting', 'oxygen', 'document', 'manual')
  ),
  source_id UUID,
  project_id VARCHAR(120),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_memory_source_events_source
  ON memory_source_events(source_kind, source_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_memory_source_events_project
  ON memory_source_events(project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_memory_source_events_user
  ON memory_source_events(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_session_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  project_id VARCHAR(120),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  summary TEXT NOT NULL DEFAULT '',
  entities JSONB NOT NULL DEFAULT '{}'::jsonb,
  open_threads JSONB NOT NULL DEFAULT '[]'::jsonb,
  expires_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(conversation_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_session_memories_project
  ON chat_session_memories(project_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_session_memories_user
  ON chat_session_memories(user_id, updated_at DESC);

DROP TRIGGER IF EXISTS update_chat_session_memories_updated_at ON chat_session_memories;
CREATE TRIGGER update_chat_session_memories_updated_at BEFORE UPDATE ON chat_session_memories
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE user_memories
  ADD COLUMN IF NOT EXISTS source_kind VARCHAR(30),
  ADD COLUMN IF NOT EXISTS source_event_id UUID REFERENCES memory_source_events(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS confidence NUMERIC(4, 3) NOT NULL DEFAULT 0.8,
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS valid_from TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS valid_until TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS superseded_by UUID,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE project_memories
  ADD COLUMN IF NOT EXISTS source_kind VARCHAR(30),
  ADD COLUMN IF NOT EXISTS source_event_id UUID REFERENCES memory_source_events(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS confidence NUMERIC(4, 3) NOT NULL DEFAULT 0.8,
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS valid_from TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS valid_until TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS superseded_by UUID,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE team_memories
  ADD COLUMN IF NOT EXISTS source_kind VARCHAR(30),
  ADD COLUMN IF NOT EXISTS source_event_id UUID REFERENCES memory_source_events(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS confidence NUMERIC(4, 3) NOT NULL DEFAULT 0.8,
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS valid_from TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS valid_until TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS superseded_by UUID,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE user_memories
  DROP CONSTRAINT IF EXISTS user_memories_status_check;
ALTER TABLE user_memories
  ADD CONSTRAINT user_memories_status_check
  CHECK (status IN ('active', 'archived', 'superseded', 'deleted'));

ALTER TABLE project_memories
  DROP CONSTRAINT IF EXISTS project_memories_status_check;
ALTER TABLE project_memories
  ADD CONSTRAINT project_memories_status_check
  CHECK (status IN ('active', 'archived', 'superseded', 'deleted'));

ALTER TABLE team_memories
  DROP CONSTRAINT IF EXISTS team_memories_status_check;
ALTER TABLE team_memories
  ADD CONSTRAINT team_memories_status_check
  CHECK (status IN ('active', 'archived', 'superseded', 'deleted'));

CREATE INDEX IF NOT EXISTS idx_user_memories_status
  ON user_memories(user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_project_memories_status
  ON project_memories(project_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_team_memories_status
  ON team_memories(team_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_memories_source_event
  ON user_memories(source_event_id);

CREATE INDEX IF NOT EXISTS idx_project_memories_source_event
  ON project_memories(source_event_id);

CREATE INDEX IF NOT EXISTS idx_team_memories_source_event
  ON team_memories(source_event_id);

ALTER TABLE memory_events
  DROP CONSTRAINT IF EXISTS memory_events_event_type_check;

ALTER TABLE memory_events
  ADD CONSTRAINT memory_events_event_type_check CHECK (
    event_type IN (
      'candidate_created',
      'candidate_edited',
      'candidate_confirmed',
      'candidate_rejected',
      'memory_referenced',
      'memory_auto_written',
      'memory_archived',
      'memory_restored',
      'memory_superseded',
      'short_term_updated'
    )
  );

ALTER TABLE memory_relations
  DROP CONSTRAINT IF EXISTS memory_relations_source_memory_type_check;

ALTER TABLE memory_relations
  ADD CONSTRAINT memory_relations_source_memory_type_check CHECK (
    source_memory_type IN ('project', 'personal', 'team', 'tool_candidate', 'meeting_candidate', 'oxygen_source')
  );

ALTER TABLE memory_relations
  DROP CONSTRAINT IF EXISTS memory_relations_target_memory_type_check;

ALTER TABLE memory_relations
  ADD CONSTRAINT memory_relations_target_memory_type_check CHECK (
    target_memory_type IN ('project', 'personal', 'team', 'tool_candidate', 'meeting_candidate', 'oxygen_source')
  );
