import assert from 'assert';
import { normalizeQwenAsrServerEvent } from '../modules/meetings/application/qwenRealtimeAsrAdapter';

async function run() {
  const partial = normalizeQwenAsrServerEvent({
    type: 'conversation.item.input_audio_transcription.delta',
    delta: '这个方向',
    confidence: 0.91,
  });

  assert.deepEqual(partial, {
    type: 'partial',
    text: '这个方向',
    confidence: 0.91,
    startedAtMs: undefined,
    endedAtMs: undefined,
  });

  const realtimeText = normalizeQwenAsrServerEvent({
    type: 'conversation.item.input_audio_transcription.text',
    text: '这个方向就',
    stash: '这么定',
    confidence: 0.92,
  });

  assert.deepEqual(realtimeText, {
    type: 'partial',
    text: '这个方向就这么定',
    confidence: 0.92,
    startedAtMs: undefined,
    endedAtMs: undefined,
  });

  const final = normalizeQwenAsrServerEvent({
    type: 'conversation.item.input_audio_transcription.completed',
    transcript: '这个方向就这么定。',
    audio_start_ms: 120,
    audio_end_ms: 1880,
  });

  assert.deepEqual(final, {
    type: 'final',
    text: '这个方向就这么定。',
    confidence: undefined,
    startedAtMs: 120,
    endedAtMs: 1880,
  });

  const ignored = normalizeQwenAsrServerEvent({
    type: 'session.updated',
    session: { id: 'session_1' },
  });

  assert.equal(ignored, null);
  console.log('qwen asr adapter checks passed');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
