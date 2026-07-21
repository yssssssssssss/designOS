CREATE TABLE IF NOT EXISTS memory_usage_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  memory_type VARCHAR(30) NOT NULL CHECK (memory_type IN ('project', 'personal', 'team')),
  memory_id UUID NOT NULL,
  project_id VARCHAR(120),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  context_type VARCHAR(30) NOT NULL CHECK (context_type IN ('chat', 'tool', 'meeting')),
  context_id UUID,
  reason TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE memory_events
  DROP CONSTRAINT IF EXISTS memory_events_source_type_check;

ALTER TABLE memory_events
  ADD CONSTRAINT memory_events_source_type_check CHECK (
    source_type IN (
      'tool_candidate',
      'meeting_candidate',
      'project_memory',
      'user_memory',
      'team_memory',
      'team_candidate',
      'retrospective_candidate'
    )
  );

CREATE INDEX IF NOT EXISTS idx_memory_usage_logs_memory
  ON memory_usage_logs(memory_type, memory_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_memory_usage_logs_project
  ON memory_usage_logs(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS memory_relations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_memory_type VARCHAR(30) NOT NULL CHECK (source_memory_type IN ('project', 'personal', 'team')),
  source_memory_id UUID NOT NULL,
  target_memory_type VARCHAR(30) NOT NULL CHECK (target_memory_type IN ('project', 'personal', 'team')),
  target_memory_id UUID NOT NULL,
  relation_type VARCHAR(30) NOT NULL CHECK (
    relation_type IN ('derived_from', 'supports', 'contradicts', 'updates', 'replaces')
  ),
  project_id VARCHAR(120),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(source_memory_type, source_memory_id, target_memory_type, target_memory_id, relation_type)
);

CREATE INDEX IF NOT EXISTS idx_memory_relations_source
  ON memory_relations(source_memory_type, source_memory_id);

CREATE INDEX IF NOT EXISTS idx_memory_relations_target
  ON memory_relations(target_memory_type, target_memory_id);

CREATE TABLE IF NOT EXISTS team_memory_candidates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id VARCHAR(120),
  source_memory_type VARCHAR(30) NOT NULL CHECK (source_memory_type IN ('project', 'personal')),
  source_memory_id UUID NOT NULL,
  type VARCHAR(40) NOT NULL CHECK (
    type IN ('preference', 'workflow', 'decision', 'risk', 'insight', 'recommendation', 'evaluation')
  ),
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  confirmed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at TIMESTAMP WITH TIME ZONE,
  rejected_by UUID REFERENCES users(id) ON DELETE SET NULL,
  rejected_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_team_memory_candidates_project
  ON team_memory_candidates(project_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS team_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID REFERENCES teams(id) ON DELETE SET NULL,
  source_project_id VARCHAR(120),
  source_candidate_id UUID,
  source_memory_type VARCHAR(30) NOT NULL CHECK (source_memory_type IN ('project', 'personal')),
  source_memory_id UUID NOT NULL,
  type VARCHAR(40) NOT NULL CHECK (
    type IN ('preference', 'workflow', 'decision', 'risk', 'insight', 'recommendation', 'evaluation')
  ),
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  confirmed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_team_memories_team
  ON team_memories(team_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_team_memories_source_project
  ON team_memories(source_project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS project_retrospective_candidates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id VARCHAR(120) NOT NULL,
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  decisions JSONB NOT NULL DEFAULT '[]'::jsonb,
  risks JSONB NOT NULL DEFAULT '[]'::jsonb,
  reusable_learnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  next_project_suggestions JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  confirmed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at TIMESTAMP WITH TIME ZONE,
  rejected_by UUID REFERENCES users(id) ON DELETE SET NULL,
  rejected_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_project_retrospectives_project
  ON project_retrospective_candidates(project_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS memory_embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  memory_type VARCHAR(30) NOT NULL CHECK (memory_type IN ('project', 'personal', 'team')),
  memory_id UUID NOT NULL,
  provider VARCHAR(80),
  model VARCHAR(120),
  embedding REAL[],
  content_hash VARCHAR(128),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(memory_type, memory_id, provider, model)
);

CREATE INDEX IF NOT EXISTS idx_memory_embeddings_memory
  ON memory_embeddings(memory_type, memory_id);
