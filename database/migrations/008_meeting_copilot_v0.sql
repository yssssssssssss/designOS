-- V0 AI meeting copilot: offline transcript, meeting state, suggestions, and summaries.

CREATE TABLE IF NOT EXISTS meeting_goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id VARCHAR(120),
  requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
  title VARCHAR(255) NOT NULL,
  objective TEXT NOT NULL,
  expected_outputs TEXT[] NOT NULL DEFAULT '{}',
  constraints TEXT[] NOT NULL DEFAULT '{}',
  open_questions TEXT[] NOT NULL DEFAULT '{}',
  success_criteria TEXT[] NOT NULL DEFAULT '{}',
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS meetings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id VARCHAR(120),
  requirement_id UUID REFERENCES requirements(id) ON DELETE SET NULL,
  goal_id UUID NOT NULL REFERENCES meeting_goals(id) ON DELETE RESTRICT,
  title VARCHAR(255) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'running', 'paused', 'ended', 'summarized', 'archived')
  ),
  started_at TIMESTAMP WITH TIME ZONE,
  ended_at TIMESTAMP WITH TIME ZONE,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS transcript_utterances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  speaker_id UUID REFERENCES users(id) ON DELETE SET NULL,
  speaker_name VARCHAR(120),
  text TEXT NOT NULL,
  started_at_ms INTEGER NOT NULL DEFAULT 0,
  ended_at_ms INTEGER NOT NULL DEFAULT 0,
  confidence NUMERIC(4, 3),
  source VARCHAR(20) NOT NULL CHECK (source IN ('asr_final', 'manual')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS semantic_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  utterance_ids TEXT[] NOT NULL DEFAULT '{}',
  type VARCHAR(40) NOT NULL CHECK (
    type IN (
      'topic',
      'question',
      'decision_candidate',
      'confirmed_decision',
      'action_item',
      'risk',
      'milestone',
      'evidence_needed',
      'progress_change'
    )
  ),
  summary TEXT NOT NULL,
  confidence NUMERIC(4, 3) NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS meeting_states (
  meeting_id UUID PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
  goal_id UUID NOT NULL REFERENCES meeting_goals(id) ON DELETE RESTRICT,
  state JSONB NOT NULL DEFAULT '{}',
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS suggestion_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  type VARCHAR(30) NOT NULL CHECK (
    type IN ('focus', 'clarification', 'decision', 'evidence', 'risk', 'milestone')
  ),
  title VARCHAR(255) NOT NULL,
  body TEXT NOT NULL,
  suggested_question TEXT,
  related_evidence_ids TEXT[] NOT NULL DEFAULT '{}',
  score NUMERIC(5, 2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'shown', 'accepted', 'dismissed', 'handled', 'expired')
  ),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS meeting_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  content JSONB NOT NULL DEFAULT '{}',
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_meeting_goals_created_by ON meeting_goals(created_by);
CREATE INDEX IF NOT EXISTS idx_meeting_goals_requirement ON meeting_goals(requirement_id);
CREATE INDEX IF NOT EXISTS idx_meetings_goal ON meetings(goal_id);
CREATE INDEX IF NOT EXISTS idx_meetings_created_by ON meetings(created_by);
CREATE INDEX IF NOT EXISTS idx_meetings_requirement ON meetings(requirement_id);
CREATE INDEX IF NOT EXISTS idx_transcript_utterances_meeting ON transcript_utterances(meeting_id, created_at);
CREATE INDEX IF NOT EXISTS idx_semantic_events_meeting ON semantic_events(meeting_id, created_at);
CREATE INDEX IF NOT EXISTS idx_suggestion_cards_meeting ON suggestion_cards(meeting_id, status);
CREATE INDEX IF NOT EXISTS idx_meeting_summaries_meeting ON meeting_summaries(meeting_id, created_at);

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_meetings_updated_at ON meetings;
CREATE TRIGGER update_meetings_updated_at BEFORE UPDATE ON meetings
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_suggestion_cards_updated_at ON suggestion_cards;
CREATE TRIGGER update_suggestion_cards_updated_at BEFORE UPDATE ON suggestion_cards
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

