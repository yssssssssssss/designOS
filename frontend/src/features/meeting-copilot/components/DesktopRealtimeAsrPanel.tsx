import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Space, Tag, message } from 'antd';
import { DesktopOutlined, LoadingOutlined, StopOutlined } from '@ant-design/icons';
import { useAuthStore } from '../../../store/auth';
import {
  DesktopAsrMessage,
  DesktopCaptureStatus,
  DesktopCaptureSourceStatus,
  getDesignosDesktop,
} from '../desktop';
import {
  MockAsrFrameResult,
  RealtimeAnalysisResult,
  RealtimeFinalTranscriptResult,
  SuggestionCard,
} from '../types';

type Props = {
  meetingId?: string;
  compact?: boolean;
  onPartialResult: (result: MockAsrFrameResult) => void;
  onFinalResult: (result: RealtimeFinalTranscriptResult) => void;
  onAnalysisStarted?: () => void;
  onAnalysisCompleted?: (result: RealtimeAnalysisResult) => void;
  onAnalysisFailed?: (message: string, suggestions?: SuggestionCard[]) => void;
};

const statusLabel: Record<DesktopCaptureStatus, string> = {
  idle: '未连接',
  checking_permissions: '检查权限',
  capturing: '采集中',
  permission_denied: '权限被拒',
  asr_error: '连接异常',
  stopped: '已停止',
};

const sourceLabels: Record<keyof Required<DesktopCaptureSourceStatus>, string> = {
  microphone: '麦克风',
  system: '系统音频',
  asr: 'ASR',
};

const defaultSourceStatus: Required<DesktopCaptureSourceStatus> = {
  microphone: 'idle',
  system: 'idle',
  asr: 'idle',
};

function parseDesktopMessage(raw: DesktopAsrMessage | string): DesktopAsrMessage | null {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw) as DesktopAsrMessage;
  } catch {
    return null;
  }
}

function getErrorMessage(payload: DesktopAsrMessage) {
  if ('error' in payload && payload.error) return payload.error;
  return '桌面语音识别失败';
}

const DesktopRealtimeAsrPanel: React.FC<Props> = ({
  meetingId,
  compact,
  onPartialResult,
  onFinalResult,
  onAnalysisStarted,
  onAnalysisCompleted,
  onAnalysisFailed,
}) => {
  const [status, setStatus] = useState<DesktopCaptureStatus>('idle');
  const [sourceStatus, setSourceStatus] = useState<Required<DesktopCaptureSourceStatus>>(defaultSourceStatus);
  const readyNotifiedRef = useRef(false);

  const stopDesktopCapture = useCallback(async (updateStatus: boolean) => {
    const api = getDesignosDesktop();
    if (!api?.stopDesktopCapture) {
      if (updateStatus) setStatus('stopped');
      return;
    }

    try {
      await api.stopDesktopCapture();
    } finally {
      readyNotifiedRef.current = false;
      if (updateStatus) {
        setStatus('stopped');
        setSourceStatus({ microphone: 'stopped', system: 'stopped', asr: 'stopped' });
      }
    }
  }, []);

  const stop = useCallback(() => stopDesktopCapture(true), [stopDesktopCapture]);

  const handleDesktopMessage = useCallback((raw: DesktopAsrMessage | string) => {
    const payload = parseDesktopMessage(raw);
    if (!payload) return;

    if (payload.type === 'asr.upstream.ready') {
      setStatus('capturing');
      setSourceStatus((current) => ({
        ...current,
        asr: 'capturing',
      }));
      if (!readyNotifiedRef.current) {
        readyNotifiedRef.current = true;
        message.success('桌面双路语音已连接');
      }
      return;
    }

    if (payload.type === 'asr.partial' && payload.data) {
      onPartialResult(payload.data);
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
      const errorMessage = getErrorMessage(payload);
      const audioSource = payload.data?.audioSource;
      if (audioSource === 'microphone' || audioSource === 'system') {
        setSourceStatus((current) => ({
          ...current,
          [audioSource]: errorMessage.includes('权限') || errorMessage.includes('permission')
            ? 'permission_denied'
            : 'asr_error',
        }));
      } else {
        setSourceStatus((current) => ({ ...current, asr: 'asr_error' }));
      }
      message.error(errorMessage);
      setStatus((current) => (current === 'capturing' ? current : 'asr_error'));
    }
  }, [
    onAnalysisCompleted,
    onAnalysisFailed,
    onAnalysisStarted,
    onFinalResult,
    onPartialResult,
  ]);

  useEffect(() => {
    const api = getDesignosDesktop();
    const cleanupStatus = api?.onDesktopCaptureStatus?.((nextStatus) => {
      setStatus(nextStatus);
      setSourceStatus((current) => ({
        microphone: nextStatus === 'checking_permissions' || nextStatus === 'stopped' ? nextStatus : current.microphone,
        system: nextStatus === 'checking_permissions' || nextStatus === 'stopped' ? nextStatus : current.system,
        asr: nextStatus,
      }));
      if (nextStatus !== 'capturing') {
        readyNotifiedRef.current = false;
      }
    });
    const cleanupSourceStatus = api?.onDesktopCaptureSourceStatus?.((nextStatus) => {
      setSourceStatus((current) => ({ ...current, ...nextStatus }));
    });
    const cleanupMessages = api?.onDesktopAsrMessage?.(handleDesktopMessage);

    return () => {
      cleanupMessages?.();
      cleanupSourceStatus?.();
      cleanupStatus?.();
    };
  }, [handleDesktopMessage]);

  useEffect(() => () => {
    void stopDesktopCapture(false);
  }, [stopDesktopCapture]);

  const start = useCallback(async () => {
    const api = getDesignosDesktop();

    if (!meetingId) {
      message.warning('请先创建会议');
      return;
    }

    const token = useAuthStore.getState().token;
    if (!token) {
      message.warning('请先登录');
      return;
    }

    if (!api?.startDesktopCapture || !api.stopDesktopCapture) {
      message.error('当前环境未提供桌面音频采集能力');
      return;
    }

    if (!api.onDesktopAsrMessage) {
      message.error('桌面端 ASR 事件通道未就绪');
      return;
    }

    readyNotifiedRef.current = false;
    setStatus('checking_permissions');
    setSourceStatus({
      microphone: 'checking_permissions',
      system: 'checking_permissions',
      asr: 'checking_permissions',
    });

    try {
      await api.startDesktopCapture({
        meetingId,
        token,
        sources: ['microphone', 'system'],
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : '无法启动桌面音频采集';
      setStatus(errorMessage.includes('权限') ? 'permission_denied' : 'asr_error');
      setSourceStatus((current) => ({
        ...current,
        asr: 'asr_error',
        microphone: errorMessage.includes('麦克风') ? 'permission_denied' : current.microphone,
        system: errorMessage.includes('系统') ? 'permission_denied' : current.system,
      }));
      message.error(errorMessage, 8);
    }
  }, [meetingId]);

  const isActive = status === 'checking_permissions' || status === 'capturing';
  const canStart = Boolean(meetingId) && !isActive;
  const statusTags = (
    <div className="flex flex-wrap gap-1.5">
      {Object.entries(sourceLabels).map(([source, label]) => (
        <Tag key={source} className="tag-pill !m-0">
          {label} · {statusLabel[sourceStatus[source as keyof Required<DesktopCaptureSourceStatus>]]}
        </Tag>
      ))}
    </div>
  );

  if (compact) {
    return (
      <div className="meeting-realtime-control rounded-2xl p-3">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="min-w-0 truncate text-[12px] text-[var(--color-text-tertiary)]">
            桌面双路 · 麦克风 + 系统音频
          </div>
          <Tag className="tag-pill !m-0">{statusLabel[status]}</Tag>
        </div>
        <div className="mb-3">{statusTags}</div>
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="primary"
            icon={status === 'checking_permissions' ? <LoadingOutlined /> : <DesktopOutlined />}
            loading={status === 'checking_permissions'}
            disabled={!canStart}
            onClick={start}
            className="meeting-asr-action-btn !h-12 !rounded-full !px-5 !text-[15px] !font-semibold"
          >
            开始桌面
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
          <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">桌面语音</h2>
          <div className="mt-1 text-[12px] text-[var(--color-text-tertiary)]">
            麦克风 + 系统音频 · 16k PCM
          </div>
        </div>
      </div>
      <div className="mb-3">{statusTags}</div>

      <Space size={8} wrap>
        <Button
          type="primary"
          icon={status === 'checking_permissions' ? <LoadingOutlined /> : <DesktopOutlined />}
          loading={status === 'checking_permissions'}
          disabled={!canStart}
          onClick={start}
          className="!h-10 !rounded-full !px-4 !font-medium"
        >
          开始桌面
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

export default DesktopRealtimeAsrPanel;
