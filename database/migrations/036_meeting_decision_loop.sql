-- Meeting decision loop: preset key + scheduling on goals, structured outcome metadata on
-- candidates, and an action-item due-date index on confirmed project memories.
-- The migration runner wraps each file in a transaction; keep statements idempotent.

ALTER TABLE meeting_goals
  ADD COLUMN IF NOT EXISTS preset_key VARCHAR(60),
  ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS duration_minutes INTEGER
    CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 15 AND 480);

ALTER TABLE meeting_memory_update_candidates
  ADD COLUMN IF NOT EXISTS outcome_metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_meeting_goals_project_schedule
  ON meeting_goals(project_id, scheduled_at DESC);

-- The single read source for overdue/incomplete actions is project_memories.metadata
-- (the confirmed formal memory). Candidate outcome_metadata is only a pre-confirm edit
-- buffer and a frozen historical snapshot; it never drives attention calculations.
CREATE INDEX IF NOT EXISTS idx_project_memories_action_due
  ON project_memories ((metadata->>'dueAt'))
  WHERE status = 'active' AND type = 'action_item';
