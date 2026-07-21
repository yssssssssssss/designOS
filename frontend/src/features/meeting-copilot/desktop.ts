import type {
  MockAsrFrameResult,
  RealtimeAnalysisResult,
  RealtimeFinalTranscriptResult,
  SuggestionCard,
} from './types';

export type DesktopAudioSource = 'microphone' | 'system';

export type DesktopCaptureStatus =
  | 'idle'
  | 'checking_permissions'
  | 'capturing'
  | 'permission_denied'
  | 'asr_error'
  | 'stopped';

export type DesktopCaptureSourceStatus = {
  microphone?: DesktopCaptureStatus;
  system?: DesktopCaptureStatus;
  asr?: DesktopCaptureStatus;
};

export type DesktopCaptureStartInput = {
  meetingId: string;
  token: string;
  sources: DesktopAudioSource[];
};

export type DesktopAsrMessage =
  | { type: 'asr.session.started'; data?: unknown }
  | {
      type: 'asr.upstream.ready';
      data?: {
        sources?: DesktopAudioSource[];
        model?: string;
        sampleRate?: number;
        audioFormat?: string;
      };
    }
  | { type: 'asr.upstream.closed'; data?: { audioSource?: DesktopAudioSource } }
  | { type: 'asr.partial'; data?: MockAsrFrameResult & { audioSource?: DesktopAudioSource } }
  | { type: 'asr.final'; data?: RealtimeFinalTranscriptResult & { audioSource?: DesktopAudioSource } }
  | { type: 'ai.analysis.started'; data?: { audioSource?: DesktopAudioSource; utteranceIds?: string[] } }
  | { type: 'ai.analysis.completed'; data?: RealtimeAnalysisResult & { audioSource?: DesktopAudioSource } }
  | {
      type: 'ai.analysis.failed';
      error?: string;
      data?: {
        audioSource?: DesktopAudioSource;
        utteranceIds?: string[];
        suggestions?: SuggestionCard[];
      };
    }
  | { type: 'error'; error?: string; data?: { audioSource?: DesktopAudioSource } };

export type DesignosDesktopApi = {
  startDesktopCapture(input: DesktopCaptureStartInput): Promise<void>;
  stopDesktopCapture(): Promise<void>;
  onDesktopCaptureStatus(listener: (status: DesktopCaptureStatus) => void): () => void;
  onDesktopCaptureSourceStatus(listener: (status: DesktopCaptureSourceStatus) => void): () => void;
  onDesktopAsrMessage(listener: (message: DesktopAsrMessage | string) => void): () => void;
};

declare global {
  interface Window {
    designosDesktop?: Partial<DesignosDesktopApi>;
  }
}

export function getDesignosDesktop() {
  if (typeof window === 'undefined') return undefined;
  return window.designosDesktop;
}

export function hasDesignosDesktopCapture() {
  const api = getDesignosDesktop();
  return Boolean(api?.startDesktopCapture && api.stopDesktopCapture);
}
