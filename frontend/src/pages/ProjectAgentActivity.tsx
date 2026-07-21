import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, Empty, Spin, Tabs, Tag } from 'antd';
import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  DatabaseOutlined,
  MessageOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import api from '../utils/api';

type ToolRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'requires_confirmation' | 'cancelled';

type ActivityKind = 'tool' | 'memory' | 'source';

type AgentActivityApiItem = {
  id: string;
  kind: ActivityKind;
  type: string;
  title: string;
  description: string;
  status?: string | null;
  occurred_at: string;
  action_url?: string;
};

type AgentActivitySummary = {
  all?: number;
  tool?: number;
  memory?: number;
  source?: number;
};

type AgentActivityItem = {
  id: string;
  kind: ActivityKind;
  title: string;
  description: string;
  status?: ToolRunStatus;
  occurredAt: string;
  actionUrl?: string;
};

type ActivityGroup = {
  key: string;
  label: string;
  weekday: string;
  items: AgentActivityItem[];
};

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value : [];
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatTimelineDay(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}

function formatTimelineWeekday(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    weekday: 'short',
  }).format(new Date(value));
}

function getTimelineDayKey(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'unknown';
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function toolStatusLabel(status: ToolRunStatus) {
  if (status === 'running' || status === 'queued') return '运行中';
  if (status === 'completed') return '已完成';
  if (status === 'requires_confirmation') return '待确认';
  if (status === 'failed') return '失败';
  if (status === 'cancelled') return '已取消';
  return status;
}

function toolStatusColor(status: ToolRunStatus) {
  if (status === 'running' || status === 'queued') return 'processing';
  if (status === 'completed') return 'green';
  if (status === 'requires_confirmation') return 'gold';
  if (status === 'failed') return 'red';
  return undefined;
}

function memoryEventLabel(eventType: string) {
  if (eventType === 'candidate_created') return '候选生成';
  if (eventType === 'candidate_edited') return '候选编辑';
  if (eventType === 'candidate_confirmed') return '候选确认';
  if (eventType === 'candidate_rejected') return '候选忽略';
  if (eventType === 'memory_referenced') return '记忆引用';
  if (eventType === 'memory_auto_written') return '自动写入';
  if (eventType === 'memory_archived') return '记忆归档';
  if (eventType === 'memory_restored') return '记忆恢复';
  if (eventType === 'memory_superseded') return '记忆替代';
  if (eventType === 'short_term_updated') return '短期更新';
  return eventType;
}

function activityMeta(kind: ActivityKind) {
  if (kind === 'tool') {
    return { label: '工具', tone: '#2563eb', icon: <ThunderboltOutlined /> };
  }
  if (kind === 'memory') {
    return { label: '记忆', tone: '#7c3aed', icon: <DatabaseOutlined /> };
  }
  return { label: '来源', tone: '#0f766e', icon: <MessageOutlined /> };
}

function buildActivityGroups(items: AgentActivityItem[]) {
  const groups = new Map<string, ActivityGroup>();

  items.forEach((item) => {
    const key = getTimelineDayKey(item.occurredAt);
    const group = groups.get(key);
    if (group) {
      group.items.push(item);
      return;
    }

    groups.set(key, {
      key,
      label: formatTimelineDay(item.occurredAt),
      weekday: formatTimelineWeekday(item.occurredAt),
      items: [item],
    });
  });

  return Array.from(groups.values());
}

const ProjectAgentActivity: React.FC = () => {
  const { projectId } = useParams();
  const navigate = useNavigate();

  const { data: activityResponse, error, isLoading } = useQuery({
    queryKey: ['agent-activity', projectId],
    queryFn: async () => {
      const res = await api.get(`/design-projects/${projectId}/agent-activity`, {
        params: { kind: 'all', limit: 100 },
      });
      return res.data;
    },
    enabled: Boolean(projectId),
    refetchInterval: (query) => {
      const items: AgentActivityApiItem[] = query.state.data?.data?.items || [];
      return items.some((item) => item.status === 'running' || item.status === 'queued') ? 2000 : false;
    },
  });

  const projectName = activityResponse?.data?.project?.name as string | undefined;
  const rawActivities = asArray<AgentActivityApiItem>(activityResponse?.data?.items);
  const summary = (activityResponse?.data?.summary || {}) as AgentActivitySummary;

  const activities = React.useMemo(() => {
    return rawActivities.map((item) => ({
      id: `${item.kind}-${item.id}`,
      kind: item.kind,
      title: item.kind === 'memory' ? memoryEventLabel(item.type) : item.title,
      description: item.description || item.title,
      status: item.kind === 'tool' ? item.status as ToolRunStatus : undefined,
      occurredAt: item.occurred_at,
      actionUrl: item.action_url,
    })).sort((a, b) =>
      new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()
    );
  }, [rawActivities]);

  const toolActivities = activities.filter((item) => item.kind === 'tool');
  const memoryActivities = activities.filter((item) => item.kind === 'memory');
  const sourceActivities = activities.filter((item) => item.kind === 'source');

  const renderTimeline = (items: AgentActivityItem[]) => {
    const groups = buildActivityGroups(items);

    if (items.length === 0) {
      return <Empty description="暂无 Agent 活动" />;
    }

    return (
      <div className="max-h-[640px] overflow-y-auto pr-1">
        <div className="space-y-1">
          {groups.map((group, index) => (
            <div key={group.key} className="grid grid-cols-[92px_minmax(0,1fr)] gap-4">
              <div className="relative flex justify-end pt-1">
                {index !== groups.length - 1 ? (
                  <span className="absolute right-[9px] top-7 h-[calc(100%+18px)] w-[3px] rounded-full bg-[var(--color-border-strong)]" />
                ) : null}
                <div className="relative z-10 flex items-start justify-end">
                  <div className="absolute right-8 top-0 w-12 text-right">
                    <div className="text-[12px] font-semibold leading-4 text-[var(--color-text)]">{group.label}</div>
                    <div className="mt-0.5 text-[10px] text-[var(--color-text-tertiary)]">{group.weekday}</div>
                  </div>
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--color-surface)] ring-4 ring-[var(--color-accent-soft)]">
                    <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-accent-fill)]" />
                  </span>
                </div>
              </div>
              <div className="min-w-0 pb-4">
                <div className="space-y-2">
                  {group.items.map((item) => {
                    const meta = activityMeta(item.kind);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => item.actionUrl && navigate(item.actionUrl)}
                        className="group flex min-h-11 w-full items-center gap-2 rounded-full border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-3 py-2 text-left transition hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-muted)]"
                        title={`${item.title}：${item.description}`}
                      >
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px]"
                          style={{ backgroundColor: `${meta.tone}14`, color: meta.tone }}
                        >
                          {meta.icon}
                        </span>
                        <span
                          className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                          style={{ backgroundColor: `${meta.tone}12`, color: meta.tone }}
                        >
                          {meta.label}
                        </span>
                        {item.status ? <Tag color={toolStatusColor(item.status)} className="!m-0">{toolStatusLabel(item.status)}</Tag> : null}
                        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--color-text)]">
                          {item.description || item.title}
                        </span>
                        <span className="shrink-0 text-[11px] text-[var(--color-text-tertiary)]">
                          {formatTime(item.occurredAt)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Spin />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl animate-fade-in space-y-5 pb-10">
      <section className="surface-panel p-6">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Tag color="blue" className="!m-0">Agent 活动</Tag>
          <Tag className="!m-0">项目ID：{projectId}</Tag>
          {projectName ? <Tag className="!m-0">{projectName}</Tag> : null}
        </div>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="m-0 text-[26px] font-semibold text-[var(--color-text)]">Agent 活动</h1>
            <p className="m-0 mt-2 max-w-3xl text-[13px] leading-6 text-[var(--color-text-secondary)]">
              按时间追踪 Agent 的工具调用、记忆治理和后续可审计动作；工具结果仍保留在工具运行中心。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => navigate(`/projects/${projectId}/tools/runs`)} className="btn-ghost">
              工具运行中心
            </Button>
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(`/projects/${projectId}`)} className="btn-ghost">
              返回项目
            </Button>
          </div>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          {[
            ['全部活动', summary.all ?? activities.length, <ClockCircleOutlined />],
            ['工具调用', summary.tool ?? toolActivities.length, <ThunderboltOutlined />],
            ['记忆治理', summary.memory ?? memoryActivities.length, <CheckCircleOutlined />],
            ['来源引用', summary.source ?? sourceActivities.length, <MessageOutlined />],
          ].map(([label, count, icon]) => (
            <div key={label as string} className="rounded-lg border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-4 py-3">
              <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--color-text-secondary)]">
                {icon as React.ReactNode}
                {label as string}
              </div>
              <div className="mt-1 text-[24px] font-semibold text-[var(--color-text)]">{count as number}</div>
            </div>
          ))}
        </div>
      </section>

      {error ? (
        <Alert
          type="error"
          showIcon
          message="Agent 活动加载失败"
          description={(error as any)?.response?.data?.error || (error as Error).message}
        />
      ) : null}

      <section className="surface-panel p-5">
        <Tabs
          items={[
            {
              key: 'all',
              label: `全部活动 ${activities.length}`,
              children: renderTimeline(activities),
            },
            {
              key: 'tools',
              label: `工具调用 ${toolActivities.length}`,
              children: renderTimeline(toolActivities),
            },
            {
              key: 'memory',
              label: `记忆治理 ${memoryActivities.length}`,
              children: renderTimeline(memoryActivities),
            },
            {
              key: 'source',
              label: `来源引用 ${sourceActivities.length}`,
              children: renderTimeline(sourceActivities),
            },
          ]}
        />
      </section>
    </div>
  );
};

export default ProjectAgentActivity;
