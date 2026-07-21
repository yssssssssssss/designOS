-- Role profile snapshots for requester/designer behavior summaries.

CREATE TABLE IF NOT EXISTS person_profile_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(20) NOT NULL CHECK (role IN ('requester', 'designer')),
  period_days INTEGER NOT NULL DEFAULT 180,
  metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  confidence NUMERIC(4, 3) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'ready' CHECK (
    status IN ('ready', 'refreshing', 'insufficient_data', 'failed')
  ),
  generated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(person_id, role, period_days)
);

CREATE TABLE IF NOT EXISTS person_profile_dirty_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(20) NOT NULL CHECK (role IN ('requester', 'designer')),
  source_type VARCHAR(40) NOT NULL,
  source_id UUID,
  reason VARCHAR(80) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'processed', 'failed')
  ),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  processed_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_person_profile_snapshots_person
  ON person_profile_snapshots(person_id, role, period_days);

CREATE INDEX IF NOT EXISTS idx_person_profile_dirty_events_pending
  ON person_profile_dirty_events(person_id, role, status, created_at);

DROP TRIGGER IF EXISTS update_person_profile_snapshots_updated_at ON person_profile_snapshots;
CREATE TRIGGER update_person_profile_snapshots_updated_at BEFORE UPDATE ON person_profile_snapshots
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
