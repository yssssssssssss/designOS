import React from 'react';
import { Button, Collapse, Empty, Form, Input, Space, Tag } from 'antd';
import { FileTextOutlined, SendOutlined, SoundOutlined } from '@ant-design/icons';
import { AudioSource, TranscriptUtterance } from '../types';

type TranscriptFormValues = {
  text: string;
};

export type LiveCaptionLine = {
  id: string;
  text: string;
  active?: boolean;
  updatedAt: number;
};

type Props = {
  disabled?: boolean;
  liveCaptionLines?: LiveCaptionLine[];
  loading?: boolean;
  realtimeControls?: React.ReactNode;
  utterances: TranscriptUtterance[];
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onSubmit: (values: TranscriptFormValues) => void;
};

const sampleText = [
  '这个方向就这么定，先做离线文本 Lab。',
  '张三负责下周五前完成 transcript 输入。',
  '风险是建议太多会打断会议。',
].join('\n');

function getAudioSource(item: TranscriptUtterance): AudioSource {
  return item.audioSource || item.audio_source || 'unknown';
}

function getAudioSourceLabel(source: AudioSource) {
  if (source === 'microphone') return '我';
  if (source === 'system') return '电脑音频';
  return null;
}

function LiveCaptionBox({ lines }: { lines: LiveCaptionLine[] }) {
  return (
    <div className="mt-5">
      <div className="mb-2 flex items-center justify-between gap-2 text-[13px] font-semibold text-[var(--color-text)]">
        <span className="flex items-center gap-2">
          <SoundOutlined />
          <span>实时字幕</span>
        </span>
        <Tag className="tag-pill !m-0">partial</Tag>
      </div>
      <div className="meeting-caption-box h-[88px] overflow-hidden rounded-xl px-3 py-2">
        {lines.length === 0 ? (
          <div className="flex h-full items-center text-[13px] text-[var(--color-text-tertiary)]">
            等待语音输入
          </div>
        ) : (
          <div className="flex h-full flex-col justify-end gap-1.5">
            {lines.slice(-3).map((line) => (
              <div
                key={line.id}
                className={[
                  'truncate text-[13px] leading-6',
                  line.active ? 'font-medium text-[var(--color-text)]' : 'text-[var(--color-text-tertiary)]',
                ].join(' ')}
              >
                {line.text}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const TranscriptPanel: React.FC<Props> = ({
  disabled,
  liveCaptionLines = [],
  loading,
  realtimeControls,
  utterances,
  hasMore,
  loadingMore,
  onLoadMore,
  onSubmit,
}) => {
  const [form] = Form.useForm<TranscriptFormValues>();
  const manualTranscriptForm = (
    <Form
      form={form}
      layout="vertical"
      initialValues={{ text: sampleText }}
      onFinish={onSubmit}
      disabled={disabled}
    >
      <Form.Item name="text" label="会议文本" rules={[{ required: true, message: '请输入会议文本' }]}>
        <Input.TextArea className="input-apple" autoSize={{ minRows: 6, maxRows: 12 }} />
      </Form.Item>
      <Space className="w-full justify-end">
        <Button
          type="primary"
          htmlType="submit"
          disabled={disabled}
          loading={loading}
          icon={<SendOutlined />}
          className="!h-10 !rounded-full !px-5 !font-medium"
        >
          分析文本
        </Button>
      </Space>
    </Form>
  );

  return (
    <div className="meeting-transcript-panel rounded-2xl p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">语音记录</h2>
        <Tag className="tag-pill">ASR</Tag>
      </div>

      {realtimeControls && <div className="mb-4">{realtimeControls}</div>}

      <LiveCaptionBox lines={liveCaptionLines} />

      <div className="mt-5 border-t border-[var(--color-border)] pt-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--color-text)]">
            <FileTextOutlined />
            <span>会议记录</span>
          </div>
          <Tag className="tag-pill !m-0">final {utterances.length}</Tag>
        </div>
        <div className="meeting-record-box h-[260px] overflow-y-auto rounded-xl p-3">
          {utterances.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无会议记录" />
            </div>
          ) : (
            <div className="space-y-2">
              {hasMore && (
                <div className="flex justify-center pb-1">
                  <Button
                    size="small"
                    type="link"
                    loading={loadingMore}
                    onClick={onLoadMore}
                    className="!text-[12px]"
                  >
                    加载更早记录
                  </Button>
                </div>
              )}
              {utterances.map((item) => {
                const sourceLabel = getAudioSourceLabel(getAudioSource(item));
                return (
                  <div key={item.id} className="meeting-record-item rounded-lg px-3 py-2">
                    {sourceLabel && (
                      <div className="mb-1">
                        <Tag className="tag-pill !m-0 !text-[11px]">{sourceLabel}</Tag>
                      </div>
                    )}
                    <div className="text-[13px] leading-6 text-[var(--color-text)]">{item.text}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <Collapse
        bordered={false}
        className="meeting-manual-text-collapse mt-4 !bg-transparent"
        items={[
          {
            key: 'manual-text',
            label: (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-[var(--color-text)]">会议文本</span>
                <Tag className="tag-pill !m-0">备用输入</Tag>
              </div>
            ),
            children: manualTranscriptForm,
          },
        ]}
      />
    </div>
  );
};

export default TranscriptPanel;
