import { IncomingMessage, Server } from 'http';
import { Duplex } from 'stream';
import jwt from 'jsonwebtoken';
import WebSocket, { WebSocketServer } from 'ws';
import { config } from '../../../config';
import { JWTPayload } from '../../../types';
import { MeetingServiceError } from '../application/meetingService';
import { NormalizedAsrFrame, QwenRealtimeAsrAdapter } from '../application/qwenRealtimeAsrAdapter';
import { realtimeMeetingService } from '../application/realtimeMeetingService';
import { AudioSource, SuggestionCard, TranscriptUtterance } from '../domain/types';

export type DesktopAudioSource = Extract<AudioSource, 'microphone' | 'system'>;

export type DesktopRealtimeAsrAdapterOptions = {
  onFrame: (frame: NormalizedAsrFrame) => void | Promise<void>;
  onReady?: () => void;
  onError?: (message: string) => void;
  onClose?: () => void;
  debugName?: string;
};

export interface DesktopRealtimeAsrAdapter {
  connect(): void;
  sendAudioFrame(frame: Buffer): void;
  close(): void;
}

type MeetingDesktopAsrRequest = IncomingMessage & {
  meetingId?: string;
  user?: JWTPayload;
};

type DesktopFinalFrameResult = {
  event: unknown;
  utterances: TranscriptUtterance[];
  analysisStatus: 'pending';
};

type DesktopSocketOptions = {
  requireApiKey?: boolean;
  createAdapter?: (
    source: DesktopAudioSource,
    options: DesktopRealtimeAsrAdapterOptions
  ) => DesktopRealtimeAsrAdapter;
};

type DesktopStartMessage = {
  type: 'start';
  sources?: DesktopAudioSource[];
  sampleRate?: number;
  format?: string;
};

const sourceIdToName: Record<number, DesktopAudioSource> = {
  1: 'microphone',
  2: 'system',
};

const defaultSources: DesktopAudioSource[] = ['microphone', 'system'];

type AudioDebugLevel = {
  peak: number;
  rms: number;
};

function rejectUpgrade(socket: Duplex, status: number, message: string) {
  socket.write(`HTTP/1.1 ${status} ${message}\r\n\r\n`);
  socket.destroy();
}

function sendJson(client: WebSocket, payload: Record<string, unknown>) {
  if (client.readyState === WebSocket.OPEN) {
    client.send(JSON.stringify(payload));
  }
}

function getToken(url: URL) {
  const queryToken = url.searchParams.get('token');
  if (queryToken) return queryToken;
  return null;
}

function authenticateDesktopAsrUpgrade(request: IncomingMessage): { meetingId: string; user: JWTPayload } | null {
  if (!request.url || !request.headers.host) return null;
  const url = new URL(request.url, `http://${request.headers.host}`);
  const match = url.pathname.match(/^\/api\/meetings\/([^/]+)\/asr\/desktop-realtime$/);
  if (!match) return null;

  const token = getToken(url);
  if (!token) return null;

  try {
    const user = jwt.verify(token, config.jwt.secret) as JWTPayload;
    return { meetingId: match[1], user };
  } catch {
    return null;
  }
}

function closeClient(client: WebSocket, code: number, reason: string) {
  if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING) {
    client.close(code, reason);
  }
}

function rawDataToBuffer(payload: WebSocket.RawData) {
  if (Array.isArray(payload)) return Buffer.concat(payload);
  if (Buffer.isBuffer(payload)) return payload;
  return Buffer.from(payload);
}

function rawDataToString(payload: WebSocket.RawData) {
  return rawDataToBuffer(payload).toString('utf8');
}

function parseDesktopAudioFrame(payload: WebSocket.RawData): { source: DesktopAudioSource; timestampMs: number; audio: Buffer } | null {
  const frame = rawDataToBuffer(payload);
  if (frame.length <= 9) return null;
  const source = sourceIdToName[frame.readUInt8(0)];
  if (!source) return null;
  const timestampMs = Number(frame.readBigUInt64BE(1));
  return {
    source,
    timestampMs,
    audio: frame.subarray(9),
  };
}

function measurePcm16Level(audio: Buffer): AudioDebugLevel {
  let peak = 0;
  let squareSum = 0;
  let samples = 0;

  for (let offset = 0; offset + 1 < audio.length; offset += 2) {
    const sample = audio.readInt16LE(offset);
    const absolute = Math.abs(sample);
    if (absolute > peak) peak = absolute;
    squareSum += sample * sample;
    samples += 1;
  }

  return {
    peak: samples ? Number((peak / 32768).toFixed(3)) : 0,
    rms: samples ? Number((Math.sqrt(squareSum / samples) / 32768).toFixed(3)) : 0,
  };
}

function parseStartMessage(message: unknown): DesktopStartMessage | null {
  if (!message || typeof message !== 'object') return null;
  const input = message as any;
  if (input.type !== 'start') return null;
  const sources = Array.isArray(input.sources)
    ? input.sources.filter((source: unknown): source is DesktopAudioSource => source === 'microphone' || source === 'system')
    : defaultSources;
  if (sources.length === 0) return null;
  return {
    type: 'start',
    sources: Array.from(new Set(sources)),
    sampleRate: typeof input.sampleRate === 'number' ? input.sampleRate : undefined,
    format: typeof input.format === 'string' ? input.format : undefined,
  };
}

function defaultSpeakerName(source: DesktopAudioSource, user: JWTPayload) {
  return source === 'microphone' ? user.username : '电脑音频';
}

async function handleMeetingDesktopAsrConnection(
  client: WebSocket,
  request: MeetingDesktopAsrRequest,
  socketOptions: DesktopSocketOptions
) {
  const meetingId = request.meetingId;
  const user = request.user;
  if (!meetingId || !user) {
    closeClient(client, 1008, 'Unauthorized');
    return;
  }

  if ((socketOptions.requireApiKey ?? true) && !config.asr.apiKey) {
    sendJson(client, { type: 'error', error: 'ASR_API_KEY is not configured on the backend' });
    closeClient(client, 1011, 'ASR is not configured');
    return;
  }

  let sessionStarted = false;
  let closing = false;
  let sequence = 0;
  let frameQueue = Promise.resolve();
  let analysisQueue = Promise.resolve();
  let debugTimer: NodeJS.Timeout | null = null;
  const debugFrameCounts: Record<DesktopAudioSource, number> = {
    microphone: 0,
    system: 0,
  };
  const debugLevels: Record<DesktopAudioSource, AudioDebugLevel> = {
    microphone: { peak: 0, rms: 0 },
    system: { peak: 0, rms: 0 },
  };
  const adapters = new Map<DesktopAudioSource, DesktopRealtimeAsrAdapter>();
  const readySources = new Set<DesktopAudioSource>();
  const failedSources = new Set<DesktopAudioSource>();
  let readyNotified = false;
  const createAdapter = socketOptions.createAdapter || ((_source, adapterOptions) => (
    new QwenRealtimeAsrAdapter(adapterOptions)
  ));

  const stopSession = async () => {
    if (!sessionStarted) return;
    sessionStarted = false;
    try {
      await realtimeMeetingService.stopAsrSession(meetingId, user);
    } catch (err) {
      if (!(err instanceof MeetingServiceError) || err.status !== 404) {
        console.error('Failed to stop desktop ASR session', err);
      }
    }
  };

  const closeEverything = async () => {
    if (closing) return;
    closing = true;
    if (debugTimer) {
      clearInterval(debugTimer);
      debugTimer = null;
    }
    adapters.forEach((adapter) => adapter.close());
    await stopSession();
  };

  const startAdapters = async (message: DesktopStartMessage) => {
    if (sessionStarted) return;
    const sources = message.sources || defaultSources;
    const session = await realtimeMeetingService.startAsrSession(meetingId, {
      provider: 'qwen',
      metadata: {
        mode: 'desktop',
        sources,
        sampleRate: message.sampleRate,
        format: message.format,
      },
    }, user);
    sessionStarted = true;
    sendJson(client, { type: 'asr.session.started', data: session });

    const notifyReady = (sources: DesktopAudioSource[]) => {
      if (readyNotified || sources.length === 0) return;
      readyNotified = true;
      sendJson(client, {
        type: 'asr.upstream.ready',
        data: {
          model: config.asr.model,
          sampleRate: config.asr.sampleRate,
          audioFormat: config.asr.audioFormat,
          sources,
        },
      });
    };

    sources.forEach((source) => {
      const adapter = createAdapter(source, {
        debugName: source,
        onReady: () => {
          readySources.add(source);
          notifyReady(Array.from(readySources));
        },
        onFrame: (frame) => {
          frameQueue = frameQueue.then(async () => {
            sequence += 1;

            if (frame.type === 'partial') {
              sendJson(client, {
                type: 'asr.partial',
                data: {
                  audioSource: source,
                  event: {
                    type: 'asr.partial',
                    payload: {
                      text: frame.text,
                      audioSource: source,
                      confidence: frame.confidence,
                      provider: 'qwen',
                    },
                    sequence,
                  },
                  result: null,
                },
              });
              return;
            }

            const result = await realtimeMeetingService.handleProviderAsrFrame(meetingId, {
              provider: 'qwen',
              type: 'final',
              text: frame.text,
              speakerName: defaultSpeakerName(source, user),
              speakerSource: 'platform',
              speakerConfidence: 1,
              audioSource: source,
              confidence: frame.confidence,
              startedAtMs: frame.startedAtMs,
              endedAtMs: frame.endedAtMs,
              sequence,
            }, user) as DesktopFinalFrameResult;
            sendJson(client, {
              type: 'asr.final',
              data: {
                audioSource: source,
                ...result,
              },
            });
            if (result.utterances.length === 0) return;

            analysisQueue = analysisQueue.then(async () => {
              sendJson(client, {
                type: 'ai.analysis.started',
                data: {
                  audioSource: source,
                  utteranceIds: result.utterances.map((utterance) => utterance.id),
                },
              });
              const analysis = await realtimeMeetingService.analyzeRealtimeFinalTranscript(
                meetingId,
                result.utterances,
                user
              );
              sendJson(client, { type: 'ai.analysis.completed', data: { audioSource: source, ...analysis } });
            }).catch(async (err) => {
              const messageText = err instanceof Error ? err.message : 'Failed to analyze desktop final transcript';
              let suggestions: SuggestionCard[] = [];
              try {
                suggestions = await realtimeMeetingService.createAnalysisFallbackSuggestions(
                  meetingId,
                  result.utterances,
                  messageText,
                  user
                );
              } catch (fallbackErr) {
                console.error('Failed to create desktop analysis fallback suggestions', fallbackErr);
              }
              sendJson(client, {
                type: 'ai.analysis.failed',
                error: messageText,
                data: {
                  audioSource: source,
                  utteranceIds: result.utterances.map((utterance) => utterance.id),
                  suggestions,
                },
              });
              void realtimeMeetingService.logRealtimeAnalysisError(meetingId, messageText, user);
            });
          }).catch((err) => {
            const messageText = err instanceof Error ? err.message : 'Failed to process desktop ASR frame';
            sendJson(client, { type: 'error', error: messageText, data: { audioSource: source } });
          });
        },
        onError: (messageText) => {
          failedSources.add(source);
          sendJson(client, { type: 'error', error: messageText, data: { audioSource: source } });
          if (readySources.size > 0 || failedSources.size === sources.length) {
            notifyReady(Array.from(readySources));
          }
        },
        onClose: () => {
          sendJson(client, { type: 'asr.upstream.closed', data: { audioSource: source } });
        },
      });
      adapters.set(source, adapter);
      adapter.connect();
    });

    if (process.env.DESIGNOS_AUDIO_DEBUG === '1' && !debugTimer) {
      debugTimer = setInterval(() => {
        console.log('[desktop-asr] received frames', debugFrameCounts, 'levels', debugLevels);
      }, 2000);
    }
  };

  client.on('message', (payload, isBinary) => {
    if (isBinary) {
      const frame = parseDesktopAudioFrame(payload);
      if (!frame) {
        sendJson(client, { type: 'error', error: 'Invalid desktop ASR audio frame' });
        return;
      }
      debugFrameCounts[frame.source] += 1;
      if (process.env.DESIGNOS_AUDIO_DEBUG === '1') {
        debugLevels[frame.source] = measurePcm16Level(frame.audio);
      }
      adapters.get(frame.source)?.sendAudioFrame(frame.audio);
      return;
    }

    let message: unknown;
    try {
      message = JSON.parse(rawDataToString(payload));
    } catch {
      sendJson(client, { type: 'error', error: 'Invalid desktop ASR control message' });
      return;
    }

    const startMessage = parseStartMessage(message);
    if (startMessage) {
      startAdapters(startMessage).catch((err) => {
        const messageText = err instanceof Error ? err.message : 'Failed to start desktop ASR';
        sendJson(client, { type: 'error', error: messageText });
        closeClient(client, 1011, 'Failed to start desktop ASR');
      });
      return;
    }

    if ((message as any)?.type === 'stop') {
      void closeEverything().finally(() => closeClient(client, 1000, 'Stopped'));
      return;
    }

    sendJson(client, { type: 'error', error: 'Unsupported desktop ASR control message' });
  });

  client.on('close', () => {
    void closeEverything();
  });
}

export function attachMeetingDesktopAsrSocket(server: Server, socketOptions: DesktopSocketOptions = {}) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    if (!request.url || !request.headers.host) {
      rejectUpgrade(socket, 400, 'Bad Request');
      return;
    }

    const url = new URL(request.url, `http://${request.headers.host}`);
    if (!url.pathname.match(/^\/api\/meetings\/[^/]+\/asr\/desktop-realtime$/)) {
      return;
    }

    const auth = authenticateDesktopAsrUpgrade(request);
    if (!auth) {
      rejectUpgrade(socket, 401, 'Unauthorized');
      return;
    }

    (request as MeetingDesktopAsrRequest).meetingId = auth.meetingId;
    (request as MeetingDesktopAsrRequest).user = auth.user;

    wss.handleUpgrade(request, socket, head, (client) => {
      wss.emit('connection', client, request);
    });
  });

  wss.on('connection', (client, request: MeetingDesktopAsrRequest) => {
    void handleMeetingDesktopAsrConnection(client, request, socketOptions);
  });
}
