-- V1 ASR foundation: session tracking and event logs.

CREATE TABLE IF NOT EXISTS meeting_asr_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  provider VARCHAR(40) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ended', 'error')),
  started_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  ended_at TIMESTAMP WITH TIME ZONE,
  metadata JSONB NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS meeting_event_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  session_id UUID REFERENCES meeting_asr_sessions(id) ON DELETE SET NULL,
  type VARCHAR(80) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}',
  sequence INTEGER,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_meeting_asr_sessions_meeting
  ON meeting_asr_sessions(meeting_id, status, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_meeting_event_logs_meeting
  ON meeting_event_logs(meeting_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_meeting_event_logs_type
  ON meeting_event_logs(meeting_id, type, created_at ASC);

