import React from 'react';
import { Button, Empty, List, Space, Tag } from 'antd';
import { CheckOutlined, CloseOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { SuggestionCard } from '../types';

type Props = {
  suggestions: SuggestionCard[];
  updatingId?: string | null;
  onUpdate: (suggestion: SuggestionCard, status: SuggestionCard['status']) => void;
};

const SuggestionRail: React.FC<Props> = ({ suggestions, updatingId, onUpdate }) => {
  return (
    <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-card">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">AI 推荐</h2>
        <Tag className="tag-pill">{suggestions.length}</Tag>
      </div>
      <List
        dataSource={suggestions}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无建议" /> }}
        renderItem={(suggestion) => (
          <List.Item className="!border-0 !px-0 !py-2">
            <div className="w-full rounded-xl border border-[var(--color-border)] p-3">
              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--color-text)]">
                  <ThunderboltOutlined className="text-[var(--color-accent)]" />
                  <span>{suggestion.title}</span>
                </div>
                <Tag className="tag-pill">{Number(suggestion.score).toFixed(1)}</Tag>
              </div>
              <div className="text-[13px] leading-6 text-[var(--color-text-secondary)]">{suggestion.body}</div>
              {suggestion.suggested_question && (
                <div className="mt-2 rounded-lg bg-[var(--color-surface-muted)] px-3 py-2 text-[12px] leading-5 text-[var(--color-text-secondary)]">
                  {suggestion.suggested_question}
                </div>
              )}
              <div className="mt-3 flex items-center justify-between gap-2">
                <Tag className="tag-pill">{suggestion.status}</Tag>
                <Space size={6}>
                  <Button
                    size="small"
                    icon={<CheckOutlined />}
                    loading={updatingId === suggestion.id}
                    onClick={() => onUpdate(suggestion, 'accepted')}
                    className="!rounded-full"
                  >
                    接受
                  </Button>
                  <Button
                    size="small"
                    icon={<CloseOutlined />}
                    loading={updatingId === suggestion.id}
                    onClick={() => onUpdate(suggestion, 'dismissed')}
                    className="!rounded-full"
                  >
                    拒绝
                  </Button>
                </Space>
              </div>
            </div>
          </List.Item>
        )}
      />
    </div>
  );
};

export default SuggestionRail;
