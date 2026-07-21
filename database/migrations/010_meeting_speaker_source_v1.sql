-- V1 speaker fallback metadata for meeting transcripts.

ALTER TABLE transcript_utterances
  ADD COLUMN IF NOT EXISTS speaker_source VARCHAR(30) NOT NULL DEFAULT 'unknown'
  CHECK (speaker_source IN ('manual', 'platform', 'diarization', 'unknown'));

ALTER TABLE transcript_utterances
  ADD COLUMN IF NOT EXISTS speaker_confidence NUMERIC(4, 3) NOT NULL DEFAULT 0;
