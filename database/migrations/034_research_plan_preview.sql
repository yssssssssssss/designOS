CREATE TABLE IF NOT EXISTS research_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES design_projects(id) ON DELETE RESTRICT,
  chat_session_id UUID REFERENCES chat_sessions(id) ON DELETE SET NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  original_input TEXT NOT NULL CHECK (char_length(btrim(original_input)) > 0),
  task_type VARCHAR(40) CHECK (
    task_type IS NULL OR task_type IN ('competitive_research', 'user_research_planning', 'voc_diagnosis')
  ),
  structured_task JSONB,
  plan_snapshot JSONB,
  plan_version INTEGER NOT NULL DEFAULT 0 CHECK (plan_version >= 0),
  confirmed_plan_version INTEGER CHECK (
    confirmed_plan_version IS NULL OR (
      confirmed_plan_version >= 1 AND confirmed_plan_version <= plan_version
    )
  ),
  status VARCHAR(40) NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'plan_pending_confirmation', 'confirmed', 'running', 'completed', 'failed', 'cancelled')
  ),
  approval_state VARCHAR(20) NOT NULL DEFAULT 'none' CHECK (
    approval_state IN ('none', 'pending', 'approved', 'rejected')
  ),
  orchestration_error TEXT,
  report_snapshot JSONB,
  sensitivity VARCHAR(20) NOT NULL DEFAULT 'internal' CHECK (
    sensitivity IN ('public', 'internal', 'confidential')
  ),
  pii_detected BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS task_decision_states (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  research_run_id UUID NOT NULL REFERENCES research_runs(id) ON DELETE CASCADE,
  revision_no INTEGER NOT NULL CHECK (revision_no >= 1),
  node_key VARCHAR(120) NOT NULL,
  state VARCHAR(30) NOT NULL CHECK (
    state IN ('satisfied', 'need_clarify', 'need_execute', 'need_annotate', 'need_approval', 'blocked')
  ),
  reason TEXT NOT NULL CHECK (char_length(btrim(reason)) > 0),
  confidence NUMERIC(4, 3) CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  user_override JSONB,
  final_state VARCHAR(30) NOT NULL CHECK (
    final_state IN ('satisfied', 'need_clarify', 'need_execute', 'need_annotate', 'need_approval', 'blocked')
  ),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(research_run_id, revision_no, node_key)
);

CREATE INDEX IF NOT EXISTS idx_research_runs_project
  ON research_runs(project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_research_runs_status
  ON research_runs(status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_research_runs_created_by
  ON research_runs(created_by, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_task_decision_states_run_revision
  ON task_decision_states(research_run_id, revision_no, created_at ASC);

DROP TRIGGER IF EXISTS update_research_runs_updated_at ON research_runs;
CREATE TRIGGER update_research_runs_updated_at BEFORE UPDATE ON research_runs
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
