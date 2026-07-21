import { AudioSource } from './types';

export type TranscriptDedupeCandidate = {
  text: string;
  audioSource: AudioSource;
  startedAtMs: number;
  endedAtMs: number;
  confidence?: number | null;
};

const OVERLAP_WINDOW_MS = 2000;
const SIMILARITY_THRESHOLD = 0.86;

function normalizeText(text: string) {
  return text
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[，。！？、,.!?;；:："'“”‘’()[\]【】]/g, '');
}

function diceSimilarity(left: string, right: string) {
  if (left === right) return 1;
  if (left.length < 2 || right.length < 2) return 0;

  const counts = new Map<string, number>();
  for (let index = 0; index < left.length - 1; index += 1) {
    const pair = left.slice(index, index + 2);
    counts.set(pair, (counts.get(pair) || 0) + 1);
  }

  let intersection = 0;
  for (let index = 0; index < right.length - 1; index += 1) {
    const pair = right.slice(index, index + 2);
    const count = counts.get(pair) || 0;
    if (count === 0) continue;
    counts.set(pair, count - 1);
    intersection += 1;
  }

  return (2 * intersection) / (left.length + right.length - 2);
}

function overlapsInDedupeWindow(current: TranscriptDedupeCandidate, existing: TranscriptDedupeCandidate) {
  return (
    Math.abs(current.startedAtMs - existing.startedAtMs) <= OVERLAP_WINDOW_MS ||
    Math.abs(current.endedAtMs - existing.endedAtMs) <= OVERLAP_WINDOW_MS
  );
}

export function shouldSuppressRealtimeDuplicate(
  current: TranscriptDedupeCandidate,
  existing: TranscriptDedupeCandidate
) {
  if (current.audioSource === 'unknown' || existing.audioSource === 'unknown') return false;
  if (current.audioSource === existing.audioSource) return false;
  if (!overlapsInDedupeWindow(current, existing)) return false;

  const currentText = normalizeText(current.text);
  const existingText = normalizeText(existing.text);
  if (!currentText || !existingText) return false;
  if (diceSimilarity(currentText, existingText) < SIMILARITY_THRESHOLD) return false;

  const currentConfidence = current.confidence ?? 0;
  const existingConfidence = existing.confidence ?? 0;
  return currentConfidence <= existingConfidence;
}
