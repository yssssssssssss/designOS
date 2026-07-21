import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Space, Tag, message } from 'antd';
import { AudioOutlined, LoadingOutlined, StopOutlined } from '@ant-design/icons';
import { useAuthStore } from '../../../store/auth';
import { MockAsrFrameResult, RealtimeAnalysisResult, RealtimeFinalTranscriptResult, SuggestionCard } from '../types';

const TARGET_SAMPLE_RATE = 16000;
const PROCESSOR_BUFFER_SIZE = 4096;

type RealtimeStatus = 'idle' | 'connecting' | 'listening' | 'error';

type Props = {
  meetingId?: string;
  compact?: boolean;
  onPartialResult: (result: MockAsrFrameResult) => void;
  onFinalResult: (result: RealtimeFinalTranscriptResult) => void;
  onAnalysisStarted?: () => void;
  onAnalysisCompleted?: (result: RealtimeAnalysisResult) => void;
  onAnalysisFailed?: (message: string, suggestions?: SuggestionCard[]) => void;
};

type AudioResources = {
  ws?: WebSocket;
  stream?: MediaStream;
  context?: AudioContext;
  source?: MediaStreamAudioSourceNode;
  processor?: ScriptProcessorNode;
  mute?: GainNode;
};

function buildWsUrl(meetingId: string, token: string) {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const params = new URLSearchParams({ token });
  return `${protocol}://${window.location.host}/api/meetings/${meetingId}/asr/realtime?${params.toString()}`;
}

function downsampleToTargetRate(samples: Float32Array, inputSampleRate: number) {
  if (inputSampleRate === TARGET_SAMPLE_RATE) return samples.slice();
  if (inputSampleRate < TARGET_SAMPLE_RATE) return samples.slice();

  const ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  const outputLength = Math.floor(samples.length / ratio);
  const output = new Float32Array(outputLength);

  for (let outputIndex = 0; outputIndex < outputLength; outputIndex += 1) {
    const start = Math.floor(outputIndex * ratio);
    const end = Math.min(Math.floor((outputIndex + 1) * ratio), samples.length);
    let sum = 0;
    let count = 0;
    for (let inputIndex = start; inputIndex < end; inputIndex += 1) {
      sum += samples[inputIndex];
      count += 1;
    }
    output[outputIndex] = count > 0 ? sum / count : 0;
  }

  return output;
}

function encodePcm16(samples: Float32Array) {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);

  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(index * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }

  return buffer;
}

function releaseResources(resources: AudioResources) {
  resources.processor?.disconnect();
  resources.source?.disconnect();
  resources.mute?.disconnect();
  resources.stream?.getTracks().forEach((track) => track.stop());
  void resources.context?.close();
}

function formatMicrophoneError(err: unknown) {
  const name = err instanceof DOMException ? err.name : '';
  const messageText = err instanceof Error ? err.message : '';
  const text = `${name} ${messageText}`.toLowerCase();

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    text.includes('permission denied') ||
    text.includes('not allowed')
  ) {
    return '麦克风权限被系统或浏览器拒绝。请在系统设置和浏览器站点权限中允许当前浏览器使用麦克风，然后刷新页面重试。';
  }

  if (name === 'NotFoundError' || text.includes('device not found')) {
    return '未检测到可用麦克风。请确认麦克风已连接，并且没有被其他软件独占。';
  }

  if (name === 'NotReadableError' || text.includes('could not start')) {
    return '麦克风暂时无法读取。请关闭可能占用麦克风的软件，或重启浏览器后重试。';
  }

  return messageText || '无法打开麦克风';
}

const statusLabel: Record<RealtimeStatus, string> = {
  idle: '未连接',
  connecting: '连接中',
  listening: '监听中',
  error: '连接异常',
};

const RealtimeAsrPanel: React.FC<Props> = ({
  meetingId,
  compact,
  onPartialResult,
  onFinalResult,
  onAnalysisStarted,
  onAnalysisCompleted,
  onAnalysisFailed,
}) => {
  const [status, setStatus] = useState<RealtimeStatus>('idle');
  const resourcesRef = useRef<AudioResources>({});
  const stopRequestedRef = useRef(false);
  const audioStartedRef = useRef(false);

  const stop = useCallback(() => {
    stopRequestedRef.current = true;
    const resources = resourcesRef.current;
    if (resources.ws?.readyState === WebSocket.OPEN) {
      resources.ws.send(JSON.stringify({ type: 'stop' }));
      resources.ws.close(1000, 'Stopped');
    } else {
      resources.ws?.close();
    }
    releaseResources(resources);
    resourcesRef.current = {};
    audioStartedRef.current = false;
    setStatus('idle');
  }, []);

  const startAudio = useCallback(async (ws: WebSocket) => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    const context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(PROCESSOR_BUFFER_SIZE, 1, 1);
    const mute = context.createGain();
    mute.gain.value = 0;

    processor.onaudioprocess = (event) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const input = event.inputBuffer.getChannelData(0);
      const downsampled = downsampleToTargetRate(input, context.sampleRate);
      if (downsampled.length === 0) return;
      ws.send(encodePcm16(downsampled));
    };

    source.connect(processor);
    processor.connect(mute);
    mute.connect(context.destination);

    resourcesRef.current = { ...resourcesRef.current, stream, context, source, processor, mute };
  }, []);

  const start = useCallback(() => {
    if (!meetingId) {
      message.warning('请先创建会议');
      return;
    }

    const token = useAuthStore.getState().token;
    if (!token) {
      message.warning('请先登录');
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      message.error('当前浏览器不支持麦克风采集');
      return;
    }

    stopRequestedRef.current = false;
    audioStartedRef.current = false;
    setStatus('connecting');

    const ws = new WebSocket(buildWsUrl(meetingId, token));
    ws.binaryType = 'arraybuffer';
    resourcesRef.current = { ws };

    ws.onopen = () => setStatus('connecting');

    ws.onmessage = (event) => {
      let payload: any;
      try {
        payload = JSON.parse(String(event.data));
      } catch {
        return;
      }

      if (payload.type === 'asr.partial' && payload.data) {
        onPartialResult(payload.data);
        return;
      }

      if (payload.type === 'asr.upstream.ready' && !audioStartedRef.current) {
        audioStartedRef.current = true;
        startAudio(ws)
          .then(() => {
            setStatus('listening');
            message.success('真实语音已连接');
          })
          .catch((err) => {
            message.error(formatMicrophoneError(err), 8);
            setStatus('error');
            ws.close();
          });
        return;
      }

      if (payload.type === 'asr.final' && payload.data) {
        onFinalResult(payload.data);
        return;
      }

      if (payload.type === 'ai.analysis.started') {
        onAnalysisStarted?.();
        return;
      }

      if (payload.type === 'ai.analysis.completed' && payload.data) {
        onAnalysisCompleted?.(payload.data);
        return;
      }

      if (payload.type === 'ai.analysis.failed') {
        const errorMessage = payload.error || 'AI 分析失败';
        onAnalysisFailed?.(errorMessage, Array.isArray(payload.data?.suggestions) ? payload.data.suggestions : []);
        message.error(errorMessage);
        return;
      }

      if (payload.type === 'error') {
        message.error(payload.error || '真实语音识别失败');
        setStatus('error');
      }
    };

    ws.onerror = () => {
      setStatus('error');
      message.error('真实语音连接异常');
    };

    ws.onclose = () => {
      releaseResources(resourcesRef.current);
      resourcesRef.current = {};
      audioStartedRef.current = false;
      if (!stopRequestedRef.current) {
        setStatus((current) => (current === 'error' ? 'error' : 'idle'));
      }
    };
  }, [
    meetingId,
    onAnalysisCompleted,
    onAnalysisFailed,
    onAnalysisStarted,
    onFinalResult,
    onPartialResult,
    startAudio,
  ]);

  useEffect(() => stop, [stop]);

  const isActive = status === 'connecting' || status === 'listening';

  if (compact) {
    return (
      <div className="meeting-realtime-control rounded-2xl p-3">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="min-w-0 truncate text-[12px] text-[var(--color-text-tertiary)]">
            qwen3-asr-flash-realtime · 16k PCM
          </div>
          <Tag className="tag-pill !m-0">{statusLabel[status]}</Tag>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="primary"
            icon={status === 'connecting' ? <LoadingOutlined /> : <AudioOutlined />}
            loading={status === 'connecting'}
            disabled={!meetingId || isActive}
            onClick={start}
            className="meeting-asr-action-btn !h-12 !rounded-full !px-5 !text-[15px] !font-semibold"
          >
            开始语音
          </Button>
          <Button
            icon={<StopOutlined />}
            disabled={!isActive}
            onClick={stop}
            className="meeting-asr-action-btn !h-12 !rounded-full !px-5 !text-[15px] !font-semibold"
          >
            停止
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="meeting-realtime-asr-panel rounded-2xl p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">真实语音</h2>
          <div className="mt-1 text-[12px] text-[var(--color-text-tertiary)]">qwen3-asr-flash-realtime · 16k PCM</div>
        </div>
        <Tag className="tag-pill !m-0">{statusLabel[status]}</Tag>
      </div>

      <Space size={8} wrap>
        <Button
          type="primary"
          icon={status === 'connecting' ? <LoadingOutlined /> : <AudioOutlined />}
          loading={status === 'connecting'}
          disabled={!meetingId || isActive}
          onClick={start}
          className="!h-10 !rounded-full !px-4 !font-medium"
        >
          开始语音
        </Button>
        <Button
          icon={<StopOutlined />}
          disabled={!isActive}
          onClick={stop}
          className="!h-10 !rounded-full !px-4 !font-medium"
        >
          停止
        </Button>
      </Space>
    </div>
  );
};

export default RealtimeAsrPanel;
