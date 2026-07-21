import WebSocket from 'ws';
import {
  AgentAudioFrame,
  DesktopAudioSource,
  encodeBackendAudioFrame,
} from './audioFrameProtocol';

type DesktopAsrClientOptions = {
  meetingId: string;
  token: string;
  wsUrl?: string;
  host?: string;
  sources?: DesktopAudioSource[];
  sampleRate?: number;
  format?: 'pcm16';
  onMessage?: (message: unknown) => void;
  onStatus?: (status: string) => void;
};

function buildDesktopAsrUrl(options: DesktopAsrClientOptions) {
  if (options.wsUrl) return options.wsUrl;
  const host = options.host || 'localhost:8080';
  const params = new URLSearchParams({ token: options.token });
  return `ws://${host}/api/meetings/${options.meetingId}/asr/desktop-realtime?${params.toString()}`;
}

function toBuffer(data: WebSocket.RawData) {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

export class DesktopAsrClient {
  private readonly options: Required<Pick<DesktopAsrClientOptions, 'sampleRate' | 'format'>>;
  private readonly rawOptions: DesktopAsrClientOptions;
  private ws: WebSocket | null = null;

  constructor(options: DesktopAsrClientOptions) {
    this.rawOptions = options;
    this.options = {
      sampleRate: options.sampleRate || 16000,
      format: options.format || 'pcm16',
    };
  }

  connect() {
    if (this.ws && this.ws.readyState !== WebSocket.CLOSED) return Promise.resolve();

    const ws = new WebSocket(buildDesktopAsrUrl(this.rawOptions));
    this.ws = ws;
    this.rawOptions.onStatus?.('checking_permissions');

    return new Promise<void>((resolve, reject) => {
      ws.once('open', () => {
        ws.send(JSON.stringify({
          type: 'start',
          sources: this.rawOptions.sources || ['microphone', 'system'],
          sampleRate: this.options.sampleRate,
          format: this.options.format,
        }));
        resolve();
      });
      ws.once('error', reject);
      ws.on('message', (data) => {
        if (typeof data === 'string') {
          this.forwardJson(data);
          return;
        }
        this.forwardJson(toBuffer(data).toString('utf8'));
      });
      ws.on('close', () => this.rawOptions.onStatus?.('stopped'));
    });
  }

  sendAudioFrame(frame: AgentAudioFrame) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(encodeBackendAudioFrame(frame));
  }

  async stop() {
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;

    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'stop' }));
      ws.close(1000, 'Stopped');
      return;
    }

    ws.close();
  }

  private forwardJson(text: string) {
    try {
      this.rawOptions.onMessage?.(JSON.parse(text));
    } catch {
      this.rawOptions.onMessage?.(text);
    }
  }
}
