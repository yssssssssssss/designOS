CREATE TABLE IF NOT EXISTS research_execution_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  research_run_id UUID NOT NULL REFERENCES research_runs(id) ON DELETE CASCADE,
  plan_version INTEGER NOT NULL CHECK (plan_version >= 1),
  step_no INTEGER NOT NULL CHECK (step_no >= 1),
  attempt_no INTEGER NOT NULL CHECK (attempt_no >= 1),
  actor_type VARCHAR(20) NOT NULL CHECK (actor_type IN ('skill', 'tool')),
  actor_id VARCHAR(160) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'waiting_approval', 'running', 'completed', 'failed', 'skipped', 'cancelled')
  ),
  approval_state VARCHAR(20) NOT NULL DEFAULT 'not_required' CHECK (
    approval_state IN ('not_required', 'pending', 'approved', 'rejected')
  ),
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMP WITH TIME ZONE,
  tool_run_id UUID REFERENCES tool_runs(id) ON DELETE SET NULL,
  input_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  result_snapshot JSONB,
  error TEXT,
  manifest_hash VARCHAR(64),
  prompt_hash VARCHAR(64),
  model_version VARCHAR(160),
  trace_id UUID NOT NULL DEFAULT gen_random_uuid(),
  latency_ms INTEGER CHECK (latency_ms IS NULL OR latency_ms >= 0),
  started_at TIMESTAMP WITH TIME ZONE,
  completed_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(research_run_id, plan_version, step_no, attempt_no)
);

CREATE INDEX IF NOT EXISTS idx_research_execution_steps_run_version
  ON research_execution_steps(research_run_id, plan_version, step_no, attempt_no DESC);

CREATE INDEX IF NOT EXISTS idx_research_execution_steps_status
  ON research_execution_steps(status, created_at ASC);

ALTER TABLE artifact_sources
  DROP CONSTRAINT IF EXISTS artifact_sources_artifact_type_check;

ALTER TABLE artifact_sources
  ADD CONSTRAINT artifact_sources_artifact_type_check CHECK (
    artifact_type IN (
      'analysis_report', 'full_cycle_doc', 'competitor_recommendation',
      'design_asset_recommendation', 'design_review', 'meeting_summary',
      'retrospective', 'team_case', 'research_report'
    )
  );
