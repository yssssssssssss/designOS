-- Desktop ASR source marker for dual-channel microphone/system audio transcripts.

ALTER TABLE transcript_utterances
  ADD COLUMN IF NOT EXISTS audio_source VARCHAR(20) NOT NULL DEFAULT 'unknown'
  CHECK (audio_source IN ('microphone', 'system', 'unknown'));

CREATE INDEX IF NOT EXISTS idx_transcript_utterances_audio_source
  ON transcript_utterances(meeting_id, audio_source, created_at);
