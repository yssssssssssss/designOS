import { IncomingMessage, Server } from 'http';
import { Duplex } from 'stream';
import jwt from 'jsonwebtoken';
import WebSocket, { WebSocketServer } from 'ws';
import { config } from '../../../config';
import { JWTPayload } from '../../../types';
import { MeetingServiceError } from '../application/meetingService';
import { NormalizedAsrFrame, QwenRealtimeAsrAdapter } from '../application/qwenRealtimeAsrAdapter';
import { realtimeMeetingService } from '../application/realtimeMeetingService';
import { SuggestionCard, TranscriptUtterance } from '../domain/types';

type MeetingAsrRequest = IncomingMessage & {
  meetingId?: string;
  user?: JWTPayload;
};

type RealtimeFinalFrameResult = {
  event: unknown;
  utterances: TranscriptUtterance[];
  analysisStatus: 'pending';
};

export type RealtimeAsrAdapterOptions = {
  onFrame: (frame: NormalizedAsrFrame) => void | Promise<void>;
  onReady?: () => void;
  onError?: (message: string) => void;
  onClose?: () => void;
};

export interface RealtimeAsrAdapter {
  connect(): void;
  sendAudioFrame(frame: Buffer): void;
  close(): void;
}

type RealtimeSocketOptions = {
  requireApiKey?: boolean;
  createAdapter?: (options: RealtimeAsrAdapterOptions) => RealtimeAsrAdapter;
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

function authenticateAsrUpgrade(request: IncomingMessage): { meetingId: string; user: JWTPayload } | null {
  if (!request.url || !request.headers.host) return null;
  const url = new URL(request.url, `http://${request.headers.host}`);
  const match = url.pathname.match(/^\/api\/meetings\/([^/]+)\/asr\/realtime$/);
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

async function handleMeetingAsrConnection(
  client: WebSocket,
  request: MeetingAsrRequest,
  socketOptions: RealtimeSocketOptions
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
  let adapter: RealtimeAsrAdapter | null = null;
  let frameQueue = Promise.resolve();
  let analysisQueue = Promise.resolve();
  const createAdapter = socketOptions.createAdapter || ((adapterOptions: RealtimeAsrAdapterOptions) => (
    new QwenRealtimeAsrAdapter(adapterOptions)
  ));

  const stopSession = async () => {
    if (!sessionStarted) return;
    sessionStarted = false;
    try {
      await realtimeMeetingService.stopAsrSession(meetingId, user);
    } catch (err) {
      if (!(err instanceof MeetingServiceError) || err.status !== 404) {
        console.error('Failed to stop realtime ASR session', err);
      }
    }
  };

  const closeEverything = async () => {
    if (closing) return;
    closing = true;
    adapter?.close();
    await stopSession();
  };

  try {
    const session = await realtimeMeetingService.startAsrSession(meetingId, { provider: 'qwen' }, user);
    sessionStarted = true;
    sendJson(client, { type: 'asr.session.started', data: session });

    adapter = createAdapter({
      onReady: () => {
        sendJson(client, {
          type: 'asr.upstream.ready',
          data: {
            model: config.asr.model,
            sampleRate: config.asr.sampleRate,
            audioFormat: config.asr.audioFormat,
          },
        });
      },
      onFrame: (frame) => {
        frameQueue = frameQueue.then(async () => {
          sequence += 1;

          if (frame.type === 'partial') {
            sendJson(client, {
              type: 'asr.partial',
              data: {
                event: {
                  type: 'asr.partial',
                  payload: {
                    text: frame.text,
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
            confidence: frame.confidence,
            startedAtMs: frame.startedAtMs,
            endedAtMs: frame.endedAtMs,
            sequence,
          }, user) as RealtimeFinalFrameResult;
          sendJson(client, { type: 'asr.final', data: result });
          if (result.utterances.length === 0) return;

          analysisQueue = analysisQueue.then(async () => {
            sendJson(client, {
              type: 'ai.analysis.started',
              data: {
                utteranceIds: result.utterances.map((utterance) => utterance.id),
              },
            });
            const analysis = await realtimeMeetingService.analyzeRealtimeFinalTranscript(
              meetingId,
              result.utterances,
              user
            );
            sendJson(client, { type: 'ai.analysis.completed', data: analysis });
          }).catch(async (err) => {
            const message = err instanceof Error ? err.message : 'Failed to analyze final transcript';
            let suggestions: SuggestionCard[] = [];
            try {
              suggestions = await realtimeMeetingService.createAnalysisFallbackSuggestions(
                meetingId,
                result.utterances,
                message,
                user
              );
            } catch (fallbackErr) {
              console.error('Failed to create realtime analysis fallback suggestions', fallbackErr);
            }
            sendJson(client, {
              type: 'ai.analysis.failed',
              error: message,
              data: {
                utteranceIds: result.utterances.map((utterance) => utterance.id),
                suggestions,
              },
            });
            void realtimeMeetingService.logRealtimeAnalysisError(meetingId, message, user);
          });
        }).catch((err) => {
          const message = err instanceof Error ? err.message : 'Failed to process ASR frame';
          sendJson(client, { type: 'error', error: message });
        });
      },
      onError: (message) => {
        sendJson(client, { type: 'error', error: message });
        void realtimeMeetingService.markAsrSessionError(meetingId, message, user);
      },
      onClose: () => {
        sendJson(client, { type: 'asr.upstream.closed' });
        if (closing) return;
        void realtimeMeetingService.markAsrSessionError(meetingId, 'ASR upstream closed unexpectedly', user);
        closeClient(client, 1011, 'ASR upstream closed');
      },
    });
    adapter.connect();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to start realtime ASR';
    sendJson(client, { type: 'error', error: message });
    closeClient(client, 1011, 'Failed to start realtime ASR');
    await stopSession();
    return;
  }

  client.on('message', (payload, isBinary) => {
    if (!adapter) return;
    if (isBinary) {
      adapter.sendAudioFrame(rawDataToBuffer(payload));
      return;
    }

    let message: unknown;
    try {
      message = JSON.parse(rawDataToString(payload));
    } catch {
      sendJson(client, { type: 'error', error: 'Invalid ASR control message' });
      return;
    }

    if ((message as any)?.type === 'stop') {
      void closeEverything().finally(() => closeClient(client, 1000, 'Stopped'));
    }
  });

  client.on('close', () => {
    void closeEverything();
  });
}

export function attachMeetingAsrRealtimeSocket(server: Server, socketOptions: RealtimeSocketOptions = {}) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    if (!request.url || !request.headers.host) {
      rejectUpgrade(socket, 400, 'Bad Request');
      return;
    }

    const url = new URL(request.url, `http://${request.headers.host}`);
    if (!url.pathname.match(/^\/api\/meetings\/[^/]+\/asr\/realtime$/)) {
      return;
    }

    const auth = authenticateAsrUpgrade(request);
    if (!auth) {
      rejectUpgrade(socket, 401, 'Unauthorized');
      return;
    }

    (request as MeetingAsrRequest).meetingId = auth.meetingId;
    (request as MeetingAsrRequest).user = auth.user;

    wss.handleUpgrade(request, socket, head, (client) => {
      wss.emit('connection', client, request);
    });
  });

  wss.on('connection', (client, request: MeetingAsrRequest) => {
    void handleMeetingAsrConnection(client, request, socketOptions);
  });
}
