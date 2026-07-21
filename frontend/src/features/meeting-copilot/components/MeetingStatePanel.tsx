import React from 'react';
import { Empty, List, Tag } from 'antd';
import { CheckCircleOutlined, ExclamationCircleOutlined, QuestionCircleOutlined } from '@ant-design/icons';
import { MeetingState } from '../types';

type Props = {
  state?: MeetingState | null;
};

function StateList({
  title,
  icon,
  items,
}: {
  title: string;
  icon: React.ReactNode;
  items: Array<{ id: string; summary: string; owner?: string; deadline?: string }>;
}) {
  return (
    <div className="rounded-xl border border-[var(--color-border)] p-3">
      <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-[var(--color-text)]">
        {icon}
        <span>{title}</span>
        <Tag className="tag-pill">{items.length}</Tag>
      </div>
      <List
        dataSource={items}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无内容" /> }}
        renderItem={(item) => (
          <List.Item className="!border-0 !px-0 !py-2">
            <div className="text-[13px] leading-6 text-[var(--color-text-secondary)]">
              <div>{item.summary}</div>
              {(item.owner || item.deadline) && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {item.owner && <Tag className="tag-pill">owner: {item.owner}</Tag>}
                  {item.deadline && <Tag className="tag-pill">{item.deadline}</Tag>}
                </div>
              )}
            </div>
          </List.Item>
        )}
      />
    </div>
  );
}

const MeetingStatePanel: React.FC<Props> = ({ state }) => {
  return (
    <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-card">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">会议状态</h2>
        {state?.updatedAt && <Tag className="tag-pill">已更新</Tag>}
      </div>
      <div className="grid gap-3">
        <StateList
          title="决策候选"
          icon={<CheckCircleOutlined className="text-[var(--color-accent)]" />}
          items={state?.decisionCandidates || []}
        />
        <StateList
          title="行动项"
          icon={<CheckCircleOutlined className="text-[#34c759]" />}
          items={state?.actionItems || []}
        />
        <StateList
          title="风险"
          icon={<ExclamationCircleOutlined className="text-[#ff9f0a]" />}
          items={state?.risks || []}
        />
        <StateList
          title="待确认问题"
          icon={<QuestionCircleOutlined className="text-[var(--color-text-secondary)]" />}
          items={state?.openQuestions || []}
        />
      </div>
    </div>
  );
};

export default MeetingStatePanel;

