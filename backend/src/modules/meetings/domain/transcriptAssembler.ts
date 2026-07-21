import { TranscriptUtterance } from './types';

interface AssembleManualTranscriptInput {
  meetingId: string;
  text: string;
  createdAt: string;
  speakerName?: string;
  idFactory?: (index: number) => string;
}

function splitTranscriptText(text: string): string[] {
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function assembleManualTranscript(input: AssembleManualTranscriptInput): TranscriptUtterance[] {
  const idFactory = input.idFactory || ((index: number) => `utt_${Date.now()}_${index}`);
  const speakerName = input.speakerName?.trim() || undefined;

  return splitTranscriptText(input.text).map((line, index) => ({
    id: idFactory(index + 1),
    meetingId: input.meetingId,
    speakerName,
    speakerSource: speakerName ? 'manual' : 'unknown',
    speakerConfidence: speakerName ? 1 : 0,
    audioSource: 'unknown',
    text: line,
    startedAtMs: index * 1000,
    endedAtMs: index * 1000 + Math.max(800, line.length * 120),
    source: 'manual',
    createdAt: input.createdAt,
  }));
}
