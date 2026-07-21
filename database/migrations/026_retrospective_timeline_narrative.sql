ALTER TABLE project_retrospective_candidates
  ADD COLUMN IF NOT EXISTS timeline_events JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS timeline_narrative TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS memory_evolution_summary TEXT NOT NULL DEFAULT '';
