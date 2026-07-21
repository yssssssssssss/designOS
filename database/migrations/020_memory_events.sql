CREATE TABLE IF NOT EXISTS memory_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type VARCHAR(40) NOT NULL CHECK (
    source_type IN ('tool_candidate', 'meeting_candidate', 'project_memory', 'user_memory')
  ),
  source_id UUID NOT NULL,
  project_id VARCHAR(120),
  requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
  meeting_id UUID REFERENCES meetings(id) ON DELETE SET NULL,
  event_type VARCHAR(40) NOT NULL CHECK (
    event_type IN (
      'candidate_created',
      'candidate_edited',
      'candidate_confirmed',
      'candidate_rejected',
      'memory_referenced'
    )
  ),
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_memory_events_source
  ON memory_events(source_type, source_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_memory_events_project
  ON memory_events(project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_memory_events_requirement
  ON memory_events(requirement_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_memory_events_meeting
  ON memory_events(meeting_id, created_at DESC);
