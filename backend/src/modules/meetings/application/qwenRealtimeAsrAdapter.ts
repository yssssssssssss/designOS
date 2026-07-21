import WebSocket from 'ws';
import { config } from '../../../config';

export type NormalizedAsrFrame = {
  type: 'partial' | 'final';
  text: string;
  confidence?: number;
  startedAtMs?: number;
  endedAtMs?: number;
};

type QwenRealtimeAsrAdapterOptions = {
  onFrame: (frame: NormalizedAsrFrame) => void | Promise<void>;
  onReady?: () => void;
  onError?: (message: string) => void;
  onClose?: () => void;
  debugName?: string;
};

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function extractTranscriptText(event: any): string | undefined {
  return (
    readString(event?.delta) ||
    readString(event?.transcript) ||
    readString(event?.text) ||
    readString(event?.item?.transcript) ||
    readString(event?.item?.text)
  );
}

function extractRealtimePreviewText(event: any): string | undefined {
  const text = typeof event?.text === 'string' ? event.text : '';
  const stash = typeof event?.stash === 'string' ? event.stash : '';
  const preview = `${text}${stash}`.trim();
  return preview || undefined;
}

function toMilliseconds(value: unknown): number | undefined {
  const numeric = readNumber(value);
  if (numeric === undefined) return undefined;
  return numeric > 100000 ? Math.round(numeric / 1000) : Math.round(numeric);
}

export function normalizeQwenAsrServerEvent(raw: unknown): NormalizedAsrFrame | null {
  if (!raw || typeof raw !== 'object') return null;
  const event = raw as any;
  const eventType = readString(event.type);
  if (!eventType) return null;

  if (
    eventType.includes('input_audio_transcription.text') ||
    eventType.includes('input_audio_transcription.delta')
  ) {
    const text = extractRealtimePreviewText(event) || extractTranscriptText(event);
    if (!text) return null;
    return {
      type: 'partial',
      text,
      confidence: readNumber(event.confidence),
      startedAtMs: toMilliseconds(event.audio_start_ms ?? event.start_time_ms),
      endedAtMs: toMilliseconds(event.audio_end_ms ?? event.end_time_ms),
    };
  }

  if (eventType.includes('input_audio_transcription.completed')) {
    const text = extractTranscriptText(event);
    if (!text) return null;
    return {
      type: 'final',
      text,
      confidence: readNumber(event.confidence),
      startedAtMs: toMilliseconds(event.audio_start_ms ?? event.start_time_ms),
      endedAtMs: toMilliseconds(event.audio_end_ms ?? event.end_time_ms),
    };
  }

  return null;
}

function buildQwenRealtimeUrl() {
  const url = new URL(config.asr.baseWsUrl);
  url.searchParams.set('model', config.asr.model);
  return url.toString();
}

function qwenAudioFormat() {
  if (config.asr.audioFormat === 'pcm16') return 'pcm';
  return config.asr.audioFormat;
}

function rawDataToString(payload: WebSocket.RawData) {
  if (Array.isArray(payload)) return Buffer.concat(payload).toString('utf8');
  if (Buffer.isBuffer(payload)) return payload.toString('utf8');
  return Buffer.from(payload).toString('utf8');
}

export class QwenRealtimeAsrAdapter {
  private upstream: WebSocket | null = null;
  private closed = false;
  private eventSequence = 0;

  constructor(private readonly options: QwenRealtimeAsrAdapterOptions) {}

  connect() {
    if (!config.asr.apiKey) {
      throw new Error('ASR_API_KEY is required for Qwen realtime ASR');
    }

    this.upstream = new WebSocket(buildQwenRealtimeUrl(), {
      headers: {
        Authorization: `Bearer ${config.asr.apiKey}`,
      },
    });

    this.upstream.on('open', () => {
      this.sendJson({
        type: 'session.update',
        session: {
          input_audio_format: qwenAudioFormat(),
          sample_rate: config.asr.sampleRate,
          input_audio_transcription: {
            model: config.asr.model,
            language: 'zh',
          },
          turn_detection: {
            type: 'server_vad',
            threshold: 0.0,
            silence_duration_ms: 400,
          },
        },
      });
      this.options.onReady?.();
    });

    this.upstream.on('message', (payload) => {
      this.handleMessage(payload);
    });

    this.upstream.on('error', (err) => {
      this.options.onError?.(err.message);
    });

    this.upstream.on('close', () => {
      this.options.onClose?.();
    });
  }

  sendAudioFrame(frame: Buffer) {
    if (!frame.length || this.closed || this.upstream?.readyState !== WebSocket.OPEN) return;
    this.sendJson({
      type: 'input_audio_buffer.append',
      audio: frame.toString('base64'),
    });
  }

  close() {
    this.closed = true;
    if (!this.upstream) return;
    if (this.upstream.readyState === WebSocket.OPEN) {
      this.sendJson({ type: 'input_audio_buffer.commit' });
      this.sendJson({ type: 'session.finish' });
    }
    this.upstream.close();
  }

  private sendJson(payload: Record<string, unknown>) {
    if (this.upstream?.readyState !== WebSocket.OPEN) return;
    this.eventSequence += 1;
    this.upstream.send(JSON.stringify({
      event_id: `designos_${Date.now()}_${this.eventSequence}`,
      ...payload,
    }));
  }

  private handleMessage(payload: WebSocket.RawData) {
    const text = rawDataToString(payload);
    let event: unknown;
    try {
      event = JSON.parse(text);
    } catch {
      this.options.onError?.('Qwen ASR returned a non-JSON message');
      return;
    }

    const eventType = typeof (event as any)?.type === 'string' ? (event as any).type : '';
    if (process.env.DESIGNOS_AUDIO_DEBUG === '1') {
      const name = this.options.debugName ? `:${this.options.debugName}` : '';
      console.log(`[qwen-asr${name}] event`, eventType || 'unknown');
    }
    if (eventType === 'error' || (event as any)?.error) {
      const message = readString((event as any)?.error?.message) || readString((event as any)?.message) || 'Qwen ASR error';
      this.options.onError?.(message);
      return;
    }

    const frame = normalizeQwenAsrServerEvent(event);
    if (frame) {
      void this.options.onFrame(frame);
    }
  }
}
