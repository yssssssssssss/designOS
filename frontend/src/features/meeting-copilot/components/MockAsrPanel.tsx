import React, { useState } from 'react';
import { Button, Empty, Form, Input, List, Space, Tag, message } from 'antd';
import {
  AudioOutlined,
  CheckCircleOutlined,
  PauseCircleOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { useMutation } from '@tanstack/react-query';
import {
  fetchMeetingEvents,
  sendMockAsrFrame,
  startMockAsrSession,
  stopAsrSession,
} from '../api';
import { AsrSession, MeetingEventLog, MockAsrFrameResult } from '../types';

type MockAsrFormValues = {
  text: string;
};

type Props = {
  meetingId?: string;
  onFinalResult: (result: MockAsrFrameResult) => void;
  onPartialResult?: (result: MockAsrFrameResult) => void;
};

const defaultText = '这个方向就这么定，先做实时 ASR 底座。';

const MockAsrPanel: React.FC<Props> = ({ meetingId, onFinalResult, onPartialResult }) => {
  const [form] = Form.useForm<MockAsrFormValues>();
  const [session, setSession] = useState<AsrSession | null>(null);
  const [events, setEvents] = useState<MeetingEventLog[]>([]);
  const [sequence, setSequence] = useState(1);

  const refreshEvents = async () => {
    if (!meetingId) return;
    const nextEvents = await fetchMeetingEvents(meetingId);
    setEvents(nextEvents);
  };

  const startMutation = useMutation({
    mutationFn: async () => {
      if (!meetingId) throw new Error('Meeting is not created');
      return startMockAsrSession(meetingId);
    },
    onSuccess: async (nextSession) => {
      setSession(nextSession);
      await refreshEvents();
      message.success('Mock ASR 已启动');
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '启动 Mock ASR 失败');
    },
  });

  const stopMutation = useMutation({
    mutationFn: async () => {
      if (!meetingId) throw new Error('Meeting is not created');
      return stopAsrSession(meetingId);
    },
    onSuccess: async (nextSession) => {
      setSession(nextSession);
      await refreshEvents();
      message.success('Mock ASR 已停止');
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '停止 Mock ASR 失败');
    },
  });

  const frameMutation = useMutation({
    mutationFn: async (type: 'partial' | 'final') => {
      if (!meetingId) throw new Error('Meeting is not created');
      const values = await form.validateFields();
      return sendMockAsrFrame(meetingId, {
        type,
        text: values.text,
        sequence,
      });
    },
    onSuccess: async (result) => {
      setSequence((current) => current + 1);
      await refreshEvents();
      if (result.result) {
        onFinalResult(result);
        message.success('ASR final 已进入会议状态');
      } else {
        onPartialResult?.(result);
        message.success('ASR partial 已记录');
      }
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '发送 ASR frame 失败');
    },
  });

  const running = session?.status === 'running';

  return (
    <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-card">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">Mock ASR</h2>
          <Tag className="tag-pill">V1</Tag>
        </div>
        <Tag className="tag-pill">{session?.status || 'idle'}</Tag>
      </div>

      <Space className="mb-4" wrap>
        <Button
          type="primary"
          icon={<AudioOutlined />}
          disabled={!meetingId || running}
          loading={startMutation.isPending}
          onClick={() => startMutation.mutate()}
          className="!h-9 !rounded-full !px-4 !font-medium"
        >
          启动
        </Button>
        <Button
          icon={<PauseCircleOutlined />}
          disabled={!meetingId || !running}
          loading={stopMutation.isPending}
          onClick={() => stopMutation.mutate()}
          className="!h-9 !rounded-full !px-4 !font-medium"
        >
          停止
        </Button>
      </Space>

      <Form
        form={form}
        layout="vertical"
        initialValues={{ text: defaultText }}
        disabled={!meetingId || !running}
      >
        <Form.Item name="text" label="ASR 文本" rules={[{ required: true, message: '请输入 ASR 文本' }]}>
          <Input.TextArea className="input-apple" autoSize={{ minRows: 4, maxRows: 8 }} />
        </Form.Item>
        <Space className="w-full justify-end" wrap>
          <Button
            icon={<SendOutlined />}
            disabled={!meetingId || !running}
            loading={frameMutation.isPending}
            onClick={() => frameMutation.mutate('partial')}
            className="!rounded-full"
          >
            发 partial
          </Button>
          <Button
            type="primary"
            icon={<CheckCircleOutlined />}
            disabled={!meetingId || !running}
            loading={frameMutation.isPending}
            onClick={() => frameMutation.mutate('final')}
            className="!rounded-full"
          >
            发 final
          </Button>
        </Space>
      </Form>

      <div className="mt-5 border-t border-[var(--color-border)] pt-4">
        <div className="mb-2 text-[13px] font-semibold text-[var(--color-text)]">事件日志</div>
        <List
          dataSource={events}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无事件" /> }}
          renderItem={(event) => (
            <List.Item className="!border-0 !px-0 !py-1.5">
              <div className="w-full rounded-xl bg-[var(--color-surface-muted)] px-3 py-2">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <Tag className="tag-pill">{event.type}</Tag>
                  {event.sequence !== null && event.sequence !== undefined && (
                    <span className="text-[11px] text-[var(--color-text-tertiary)]">#{event.sequence}</span>
                  )}
                </div>
                {event.payload?.text && (
                  <div className="text-[12px] leading-5 text-[var(--color-text-secondary)]">{event.payload.text}</div>
                )}
              </div>
            </List.Item>
          )}
        />
      </div>
    </div>
  );
};

export default MockAsrPanel;
