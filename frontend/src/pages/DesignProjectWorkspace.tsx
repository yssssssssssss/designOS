import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Empty, Input, Modal, Select, Spin, Tag, message } from 'antd';
import {
  AppstoreOutlined,
  BookOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  DatabaseOutlined,
  FileTextOutlined,
  BarChartOutlined,
  PictureOutlined,
  ProjectOutlined,
  RobotOutlined,
  SearchOutlined,
  SendOutlined,
  SoundOutlined,
  ThunderboltOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';
import { getToolDisplayName } from '../utils/toolDisplay';
import ResearchWorkbench from '../features/research/ResearchWorkbench';

type ProjectStage = 'before_design' | 'designing' | 'after_design';

type ProjectDetail = {
  id: string;
  name: string;
  description?: string | null;
  status: string;
  stage: ProjectStage;
  owner_name?: string | null;
  team_name?: string | null;
  requirements: Array<{
    id: string;
    title: string;
    status: string;
    priority: string;
    updated_at: string;
    requester_name?: string | null;
    designer_name?: string | null;
  }>;
  stakeholders: Array<{
    id: string;
    stakeholder_id: string;
    name: string;
    department?: string | null;
    relation_type: string;
  }>;
  timeline: Array<{
    type: string;
    title: string;
    description: string;
    occurred_at: string;
    source_id: string;
    source_type: string;
    action_url?: string | null;
  }>;
  memorySummary: {
    personal: { confirmed: number; pending: number };
    project: { confirmed: number; pending: number };
    team: { confirmed: number; pending: number };
  };
  reviewItems: unknown[];
};

type ProjectTimelineEvent = ProjectDetail['timeline'][number];

type ProjectWorkRun = {
  id: string;
  sourceId: string;
  kind: 'tool_run' | 'research_run' | 'meeting_candidate';
  title: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'superseded' | 'waiting_confirmation' | 'waiting_approval';
  createdAt?: string;
  capabilityKey?: string;
  input?: { text?: string };
  output?: { summary?: string; content?: string };
  error?: string;
  actions: { detail: string; confirm?: string };
};

const stageOptions = [
  { value: 'before_design', label: '设计前' },
  { value: 'designing', label: '设计中' },
  { value: 'after_design', label: '设计后' },
];

const stageMeta: Record<ProjectStage, { title: string; subtitle: string; color: string }> = {
  before_design: {
    title: '设计前',
    subtitle: '分析 / 策略',
    color: '#5e5ce6',
  },
  designing: {
    title: '设计中',
    subtitle: '协作 / 验证',
    color: '#0f766e',
  },
  after_design: {
    title: '设计后',
    subtitle: '审核 / 回收',
    color: '#b45309',
  },
};

const researchTools = [
  { key: 'persona', label: '模拟用户', icon: <TeamOutlined /> },
  { key: 'aesthetic', label: '美学量化', icon: <BarChartOutlined /> },
  { key: 'vision', label: '视觉评审', icon: <PictureOutlined /> },
  { key: 'experience', label: '体验模型', icon: <ThunderboltOutlined /> },
];

function workRunStatusTag(status: ProjectWorkRun['status']) {
  if (status === 'running' || status === 'queued') return <Tag color="processing" className="!m-0">运行中</Tag>;
  if (status === 'completed') return <Tag color="green" className="!m-0">已完成</Tag>;
  if (status === 'waiting_confirmation' || status === 'waiting_approval') return <Tag color="gold" className="!m-0">待确认</Tag>;
  if (status === 'failed') return <Tag color="red" className="!m-0">失败</Tag>;
  if (status === 'superseded') return <Tag color="default" className="!m-0">已替代</Tag>;
  return <Tag className="!m-0">{status}</Tag>;
}

function workRunKindLabel(run: ProjectWorkRun) {
  if (run.kind === 'tool_run') return run.capabilityKey ? getToolDisplayName(run.capabilityKey, '工具运行') : '工具运行';
  if (run.kind === 'research_run') return '研究任务';
  return '会议候选';
}

const sourceIcon: Record<string, React.ReactNode> = {
  project: <ProjectOutlined />,
  requirement: <FileTextOutlined />,
  meeting: <SoundOutlined />,
  tool: <ThunderboltOutlined />,
  memory: <DatabaseOutlined />,
};

const processTypeMeta: Record<string, { label: string; tone: string }> = {
  project: { label: '项目', tone: '#5e5ce6' },
  requirement: { label: '需求', tone: '#0f766e' },
  meeting: { label: '会议', tone: '#b45309' },
  tool: { label: '工具', tone: '#2563eb' },
  memory: { label: '记忆', tone: '#7c3aed' },
};

const resourceLinks = [
  { label: '需求管理', path: '/requirements', icon: <FileTextOutlined /> },
  { label: '会议', path: '/meetings', icon: <SoundOutlined /> },
  { label: '任务看板', path: '/kanban', icon: <AppstoreOutlined /> },
  { label: '工具运行', path: 'tool-runs', icon: <ThunderboltOutlined /> },
  { label: '竞品库', path: '/competitors', icon: <SearchOutlined /> },
  { label: '资产库', path: '/assets', icon: <DatabaseOutlined /> },
  { label: '需求定义', path: '/requirement-definitions', icon: <BookOutlined /> },
];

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

const DesignProjectWorkspace: React.FC = () => {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isLinkRequirementOpen, setIsLinkRequirementOpen] = React.useState(false);
  const [selectedRequirementIds, setSelectedRequirementIds] = React.useState<string[]>([]);

  const { data: projectResponse, isLoading } = useQuery({
    queryKey: ['design-project', projectId],
    queryFn: async () => {
      const res = await api.get(`/design-projects/${projectId}`);
      return res.data;
    },
    enabled: Boolean(projectId),
  });

  const project: ProjectDetail | undefined = projectResponse?.data;
  const activeStage = project ? stageMeta[project.stage] : stageMeta.before_design;
  const timelineGroups = React.useMemo(() => {
    const groups = new Map<string, { key: string; label: string; weekday: string; events: ProjectTimelineEvent[] }>();

    (project?.timeline || []).forEach((event) => {
      const key = getTimelineDayKey(event.occurred_at);
      const group = groups.get(key);
      if (group) {
        group.events.push(event);
        return;
      }

      groups.set(key, {
        key,
        label: formatTimelineDay(event.occurred_at),
        weekday: formatTimelineWeekday(event.occurred_at),
        events: [event],
      });
    });

    return Array.from(groups.values());
  }, [project?.timeline]);

  const { data: workRunsResponse } = useQuery({
    queryKey: ['project-work-runs', projectId],
    queryFn: async () => {
      const res = await api.get(`/design-projects/${projectId}/work-runs`, {
        params: { limit: 5 },
      });
      return res.data;
    },
    enabled: Boolean(projectId),
    refetchInterval: (query) => {
      const runs: ProjectWorkRun[] = query.state.data?.data?.items || [];
      return runs.some((run) => run.status === 'running' || run.status === 'queued') ? 2000 : false;
    },
  });

  const workRuns: ProjectWorkRun[] = workRunsResponse?.data?.items || [];

  const { data: attentionResponse } = useQuery({
    queryKey: ['project-meeting-attention', projectId],
    queryFn: async () => {
      const res = await api.get(`/design-projects/${projectId}/meeting-attention`);
      return res.data;
    },
    enabled: Boolean(projectId),
  });
  const attention = attentionResponse?.data as {
    scheduledMeetings: Array<{ meetingId: string | null; goalId: string; title: string; scheduledAt: string }>;
    pendingCandidates: Array<{ id: string; meetingId: string; title: string; type: string }>;
    overdueActions: Array<{ id: string; meetingId: string; title: string; owner: string | null; dueAt: string | null }>;
    incompleteActions: Array<{ id: string; meetingId: string; title: string; missing: string[] }>;
    unresolvedRisks: Array<{ id: string; meetingId: string; title: string }>;
  } | undefined;
  const attentionTotal = attention
    ? attention.scheduledMeetings.length
      + attention.pendingCandidates.length
      + attention.overdueActions.length
      + attention.incompleteActions.length
      + attention.unresolvedRisks.length
    : 0;

  const { data: metricsResponse } = useQuery({
    queryKey: ['project-meeting-metrics', projectId],
    queryFn: async () => {
      const res = await api.get(`/design-projects/${projectId}/meeting-metrics`);
      return res.data;
    },
    enabled: Boolean(projectId),
  });
  const metrics = metricsResponse?.data as {
    presets: Array<{ presetKey: string | null; count: number }>;
    candidates: { pending: number; confirmed: number; rejected: number };
    actionItems: { totalOpen: number; done: number; withOwner: number; withDueAt: number; overdue: number; ownerCompletionRate: number | null; dueCompletionRate: number | null };
    supersededDecisions: number;
  } | undefined;

  const { data: requirementsResponse, isLoading: loadingRequirements } = useQuery({
    queryKey: ['project-linkable-requirements'],
    queryFn: async () => {
      const res = await api.get('/requirements', {
        params: { page: 1, limit: 100 },
      });
      return res.data;
    },
  });

  const linkableRequirements = React.useMemo(() => {
    const linked = new Set(project?.requirements.map((item) => item.id) || []);
    return (requirementsResponse?.data || []).filter((item: any) => !linked.has(item.id));
  }, [project?.requirements, requirementsResponse?.data]);

  const updateStageMutation = useMutation({
    mutationFn: async (stage: ProjectStage) => {
      const res = await api.patch(`/design-projects/${projectId}`, { stage });
      return res.data.data;
    },
    onSuccess: () => {
      message.success('项目阶段已更新');
      queryClient.invalidateQueries({ queryKey: ['design-project', projectId] });
      queryClient.invalidateQueries({ queryKey: ['design-projects'] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '更新阶段失败');
    },
  });

  const linkRequirementsMutation = useMutation({
    mutationFn: async (requirementIds: string[]) => {
      const res = await api.post(`/design-projects/${projectId}/requirements`, { requirementIds });
      return res.data.data;
    },
    onSuccess: () => {
      message.success('需求已关联到项目');
      setIsLinkRequirementOpen(false);
      setSelectedRequirementIds([]);
      queryClient.invalidateQueries({ queryKey: ['design-project', projectId] });
      queryClient.invalidateQueries({ queryKey: ['design-projects'] });
      queryClient.invalidateQueries({ queryKey: ['project-linkable-requirements'] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '关联需求失败');
    },
  });

  const renderProcessTimelineGroup = (
    group: { key: string; label: string; weekday: string; events: ProjectTimelineEvent[] },
    isLast: boolean
  ) => (
    <div key={group.key} className="grid grid-cols-[92px_minmax(0,1fr)] gap-4">
      <div className="relative flex justify-end pt-1">
        {!isLast ? (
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
          {group.events.map((event) => {
            const meta = processTypeMeta[event.source_type] || processTypeMeta.project;
            return (
              <button
                key={`${event.source_type}-${event.source_id}-${event.occurred_at}`}
                type="button"
                onClick={() => event.action_url && navigate(event.action_url)}
                className="group flex min-h-10 w-full items-center gap-2 rounded-full border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-3 py-2 text-left transition hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-muted)]"
                title={`${event.title}：${event.description}`}
              >
                <span
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px]"
                  style={{ backgroundColor: `${meta.tone}14`, color: meta.tone }}
                >
                  {sourceIcon[event.source_type] || <CalendarOutlined />}
                </span>
                <span
                  className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{ backgroundColor: `${meta.tone}12`, color: meta.tone }}
                >
                  {meta.label}
                </span>
                <span className="min-w-0 truncate text-[12px] font-semibold text-[var(--color-text)]">
                  {event.description || event.title}
                </span>
                <span className="shrink-0 text-[10px] text-[var(--color-text-tertiary)]">
                  {formatTime(event.occurred_at)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Spin />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="surface-panel flex h-96 items-center justify-center">
        <Empty description="项目不存在" />
      </div>
    );
  }

  return (
    <div className="animate-fade-in space-y-5 pb-36">
      <section className="surface-panel overflow-hidden">
        <div className="grid gap-0 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="p-6">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Tag color="green" className="!m-0">项目工作台</Tag>
              <span
                className="rounded-full px-2.5 py-1 text-[12px] font-semibold"
                style={{ backgroundColor: `${activeStage.color}18`, color: activeStage.color }}
              >
                {activeStage.title} · {activeStage.subtitle}
              </span>
            </div>
            <h1 className="m-0 text-[26px] font-semibold text-[var(--color-text)]">{project.name}</h1>
            <p className="mt-2 max-w-3xl text-[13px] text-[var(--color-text-secondary)]">
              {project.description || '暂无项目描述。'}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3 text-[12px] text-[var(--color-text-secondary)]">
              <span className="inline-flex items-center gap-1">
                <TeamOutlined />
                {project.team_name || '未绑定团队'}
              </span>
              <span>负责人：{project.owner_name || '未设置'}</span>
              <span>业务方：{project.stakeholders.length} 位</span>
              <span>需求：{project.requirements.length} 条</span>
            </div>
          </div>
          <div className="border-t border-[var(--color-border)] bg-[var(--color-surface-muted)] p-5 xl:border-l xl:border-t-0">
            <div className="mb-2 text-[12px] font-semibold text-[var(--color-text-secondary)]">当前阶段</div>
            <Select
              value={project.stage}
              options={stageOptions}
              onChange={(value) => updateStageMutation.mutate(value)}
              loading={updateStageMutation.isPending}
              className="w-full"
            />
            <div className="mt-4 grid grid-cols-3 gap-2">
              {stageOptions.map((option) => {
                const meta = stageMeta[option.value as ProjectStage];
                const active = option.value === project.stage;
                return (
                  <div
                    key={option.value}
                    className="rounded-xl border px-3 py-2"
                    style={{
                      borderColor: active ? meta.color : 'var(--color-border)',
                      backgroundColor: active ? `${meta.color}10` : 'var(--color-surface)',
                    }}
                  >
                    <div className="text-[12px] font-semibold" style={{ color: active ? meta.color : 'var(--color-text)' }}>
                      {meta.title}
                    </div>
                    <div className="mt-0.5 text-[10px] text-[var(--color-text-secondary)]">{meta.subtitle}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_340px]">
        <main className="space-y-5">
          <section className="surface-panel p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">项目过程</h2>
                <p className="m-0 mt-0.5 text-[12px] text-[var(--color-text-secondary)]">
                  需求、会议、工具运行和阶段事件会在这里汇总，不混入对话。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="small" onClick={() => setIsLinkRequirementOpen(true)} className="btn-ghost !h-8">
                  关联需求
                </Button>
                <Button size="small" onClick={() => navigate('/meetings')} className="btn-ghost !h-8">
                  新建会议
                </Button>
              </div>
            </div>
            {project.timeline.length === 0 ? (
              <Empty description="暂无项目过程" />
            ) : (
              <div className="max-h-[560px] overflow-y-auto pr-1">
                <div className="space-y-1">
                  {timelineGroups.map((group, index) => (
                    renderProcessTimelineGroup(group, index === timelineGroups.length - 1)
                  ))}
                </div>
              </div>
            )}
          </section>

          <ResearchWorkbench projectId={project.id} />

          <section className="surface-panel p-4">
            <div className="mb-3">
              <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">项目对话</h2>
              <p className="m-0 mt-0.5 text-[12px] text-[var(--color-text-secondary)]">
                用于查询记忆、查询项目历史、修改工具结果；工具由底部输入框主动调用。
              </p>
            </div>
            <div className="rounded-2xl border border-dashed border-[var(--color-border-strong)] bg-[var(--color-surface-muted)] p-5">
              <div className="mb-3 flex items-center gap-2 text-[13px] font-medium text-[var(--color-text)]">
                <RobotOutlined />
                记忆问答
              </div>
              <div className="min-h-[120px] rounded-xl bg-[var(--color-surface)] px-4 py-3 text-[13px] text-[var(--color-text-secondary)]">
                暂无对话。你可以在底部输入框查询个人、项目、团队记忆，或通过工具 tab 主动打开外部工具。
              </div>
            </div>
          </section>
        </main>

        <aside className="space-y-5">
          {attention && attentionTotal > 0 && (
            <section className="surface-panel p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">会议注意事项</h2>
                <Tag className="!m-0">{attentionTotal}</Tag>
              </div>
              <div className="space-y-2 text-[13px]">
                {attention.overdueActions.slice(0, 3).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => item.meetingId && navigate(`/meetings/${item.meetingId}`)}
                    className="block w-full rounded-xl border border-[var(--color-border-secondary)] px-3 py-2 text-left transition hover:bg-[var(--color-surface-muted)]"
                  >
                    <div className="flex items-center gap-2">
                      <Tag color="red" className="!m-0">逾期</Tag>
                      <span className="truncate font-medium text-[var(--color-text)]">{item.title}</span>
                    </div>
                    <div className="mt-1 text-[12px] text-[var(--color-text-secondary)]">
                      {item.owner || '缺负责人'} · 截止 {item.dueAt ? formatTime(item.dueAt) : '未设置'}
                    </div>
                  </button>
                ))}
                {attention.incompleteActions.slice(0, 3).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => item.meetingId && navigate(`/meetings/${item.meetingId}`)}
                    className="block w-full rounded-xl border border-[var(--color-border-secondary)] px-3 py-2 text-left transition hover:bg-[var(--color-surface-muted)]"
                  >
                    <div className="flex items-center gap-2">
                      <Tag color="orange" className="!m-0">缺字段</Tag>
                      <span className="truncate font-medium text-[var(--color-text)]">{item.title}</span>
                    </div>
                    <div className="mt-1 text-[12px] text-[var(--color-text-secondary)]">
                      缺少：{item.missing.join(' / ')}
                    </div>
                  </button>
                ))}
                {attention.pendingCandidates.slice(0, 3).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(`/meetings/${item.meetingId}`)}
                    className="block w-full rounded-xl border border-[var(--color-border-secondary)] px-3 py-2 text-left transition hover:bg-[var(--color-surface-muted)]"
                  >
                    <div className="flex items-center gap-2">
                      <Tag className="!m-0">待确认</Tag>
                      <span className="truncate font-medium text-[var(--color-text)]">{item.title}</span>
                    </div>
                  </button>
                ))}
                {attention.scheduledMeetings.slice(0, 2).map((item) => (
                  <button
                    key={item.goalId}
                    type="button"
                    onClick={() => item.meetingId && navigate(`/meetings/${item.meetingId}`)}
                    className="block w-full rounded-xl border border-[var(--color-border-secondary)] px-3 py-2 text-left transition hover:bg-[var(--color-surface-muted)]"
                  >
                    <div className="flex items-center gap-2">
                      <Tag color="blue" className="!m-0">临近会议</Tag>
                      <span className="truncate font-medium text-[var(--color-text)]">{item.title}</span>
                    </div>
                    <div className="mt-1 text-[12px] text-[var(--color-text-secondary)]">{formatTime(item.scheduledAt)}</div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {metrics && (
            <section className="surface-panel p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">会议闭环统计</h2>
                <Button
                  size="small"
                  onClick={() => navigate(`/meetings?requirementId=`)}
                  className="btn-ghost !h-8"
                >
                  查看会议
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[13px]">
                <div className="rounded-xl border border-[var(--color-border-secondary)] px-3 py-2">
                  <div className="text-[12px] text-[var(--color-text-secondary)]">待确认候选</div>
                  <div className="mt-1 text-[16px] font-semibold text-[var(--color-text)]">{metrics.candidates.pending}</div>
                </div>
                <div className="rounded-xl border border-[var(--color-border-secondary)] px-3 py-2">
                  <div className="text-[12px] text-[var(--color-text-secondary)]">已确认候选</div>
                  <div className="mt-1 text-[16px] font-semibold text-[var(--color-text)]">{metrics.candidates.confirmed}</div>
                </div>
                <div className="rounded-xl border border-[var(--color-border-secondary)] px-3 py-2">
                  <div className="text-[12px] text-[var(--color-text-secondary)]">进行中行动</div>
                  <div className="mt-1 text-[16px] font-semibold text-[var(--color-text)]">{metrics.actionItems.totalOpen}</div>
                </div>
                <div className="rounded-xl border border-[var(--color-border-secondary)] px-3 py-2">
                  <div className="text-[12px] text-[var(--color-text-secondary)]">已完成行动</div>
                  <div className="mt-1 text-[16px] font-semibold text-[var(--color-text)]">{metrics.actionItems.done}</div>
                </div>
                <div className="rounded-xl border border-[var(--color-border-secondary)] px-3 py-2">
                  <div className="text-[12px] text-[var(--color-text-secondary)]">逾期行动</div>
                  <div className="mt-1 text-[16px] font-semibold text-[var(--color-text)]">{metrics.actionItems.overdue}</div>
                </div>
                <div className="rounded-xl border border-[var(--color-border-secondary)] px-3 py-2">
                  <div className="text-[12px] text-[var(--color-text-secondary)]">已替代决策</div>
                  <div className="mt-1 text-[16px] font-semibold text-[var(--color-text)]">{metrics.supersededDecisions}</div>
                </div>
              </div>
              {(metrics.actionItems.ownerCompletionRate !== null || metrics.actionItems.dueCompletionRate !== null) && (
                <div className="mt-3 flex flex-wrap gap-2 text-[12px] text-[var(--color-text-secondary)]">
                  {metrics.actionItems.ownerCompletionRate !== null && (
                    <Tag className="!m-0">负责人完整率 {metrics.actionItems.ownerCompletionRate}%</Tag>
                  )}
                  {metrics.actionItems.dueCompletionRate !== null && (
                    <Tag className="!m-0">截止完整率 {metrics.actionItems.dueCompletionRate}%</Tag>
                  )}
                </div>
              )}
              {metrics.presets.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {metrics.presets.slice(0, 4).map((preset) => (
                    <Tag key={preset.presetKey || 'custom'} className="!m-0">
                      {preset.presetKey || '自定义'} · {preset.count}
                    </Tag>
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="surface-panel p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">关联需求</h2>
              <Button size="small" onClick={() => setIsLinkRequirementOpen(true)} className="btn-ghost !h-8">
                添加
              </Button>
            </div>
            {project.requirements.length === 0 ? (
              <div className="mb-4 rounded-xl border border-dashed border-[var(--color-border-strong)] px-3 py-3 text-[12px] text-[var(--color-text-secondary)]">
                暂无关联需求。
              </div>
            ) : (
              <div className="mb-4 space-y-2">
                {project.requirements.slice(0, 4).map((requirement) => (
                  <button
                    key={requirement.id}
                    type="button"
                    onClick={() => navigate(`/requirements/${requirement.id}`)}
                    className="block w-full rounded-xl border border-[var(--color-border-secondary)] px-3 py-2 text-left transition hover:bg-[var(--color-surface-muted)]"
                  >
                    <div className="truncate text-[13px] font-semibold text-[var(--color-text)]">{requirement.title}</div>
                    <div className="mt-1 text-[12px] text-[var(--color-text-secondary)]">
                      {requirement.status} · {formatTime(requirement.updated_at)}
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">记忆</h2>
              <Button size="small" onClick={() => navigate(`/projects/${project.id}/memories`)} className="btn-ghost !h-8">
                管理
              </Button>
            </div>
            {[
              ['个人记忆', project.memorySummary.personal],
              ['项目记忆', project.memorySummary.project],
              ['团队记忆', project.memorySummary.team],
            ].map(([label, value]) => {
              const item = value as { confirmed: number; pending: number };
              return (
                <div key={label as string} className="mb-2 rounded-xl border border-[var(--color-border-secondary)] px-3 py-2 last:mb-0">
                  <div className="text-[13px] font-semibold text-[var(--color-text)]">{label as string}</div>
                  <div className="mt-1 text-[12px] text-[var(--color-text-secondary)]">
                    {item.confirmed} 已确认 · {item.pending} 待确认
                  </div>
                </div>
              );
            })}
          </section>

          <section className="surface-panel p-4">
            <h2 className="m-0 mb-3 text-[16px] font-semibold text-[var(--color-text)]">项目资料入口</h2>
            <div className="grid grid-cols-2 gap-2">
              {resourceLinks.map((link) => (
                <button
                  key={link.path}
                  type="button"
                  onClick={() => navigate(link.path === 'tool-runs' ? `/projects/${project.id}/tools/runs` : link.path)}
                  className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-3 py-3 text-left transition hover:bg-[var(--color-surface-muted)]"
                >
                  <span className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--color-surface-muted)] text-[var(--color-text)]">
                    {link.icon}
                  </span>
                  <span className="text-[13px] font-semibold text-[var(--color-text)]">{link.label}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="surface-panel p-4">
            <h2 className="m-0 mb-3 text-[16px] font-semibold text-[var(--color-text)]">待确认事项</h2>
            <div className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-3 py-3">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--color-text)]">
                <CheckCircleOutlined />
                暂无待确认事项
              </div>
              <p className="m-0 mt-1 text-[12px] text-[var(--color-text-secondary)]">
                后续会议、群聊、工具和 Skill 产出的候选记忆会进入这里。
              </p>
            </div>
          </section>

          <section className="surface-panel p-4">
            <h2 className="m-0 mb-3 text-[16px] font-semibold text-[var(--color-text)]">业务方画像</h2>
            {project.stakeholders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--color-border-strong)] px-3 py-3 text-[12px] text-[var(--color-text-secondary)]">
                暂无业务方数据。后续可由需求、会议和群聊沉淀。
              </div>
            ) : (
              <div className="space-y-2">
                {project.stakeholders.map((stakeholder) => (
                  <div key={stakeholder.id} className="rounded-xl border border-[var(--color-border-secondary)] px-3 py-2">
                    <div className="text-[13px] font-semibold text-[var(--color-text)]">{stakeholder.name}</div>
                    <div className="mt-1 text-[12px] text-[var(--color-text-secondary)]">
                      {stakeholder.department || '未设置部门'} · {stakeholder.relation_type}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>

      <section className="surface-panel p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">执行记录</h2>
            <p className="m-0 mt-0.5 text-[12px] text-[var(--color-text-secondary)]">
              汇总当前项目的工具运行、研究任务和会议候选，不改变原有确认入口。
            </p>
          </div>
          <Button size="small" onClick={() => navigate(`/projects/${project.id}/tools/runs`)} className="btn-ghost !h-8">
            查看工具运行
          </Button>
        </div>
        {workRuns.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--color-border-strong)] px-3 py-4 text-[12px] text-[var(--color-text-secondary)]">
            暂无执行记录。后续工具运行、研究任务和会议候选会在这里统一展示。
          </div>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {workRuns.slice(0, 4).map((run) => (
              <button
                key={run.id}
                type="button"
                onClick={() => navigate(run.actions.detail)}
                className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-4 py-3 text-left transition hover:bg-[var(--color-surface-muted)]"
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <Tag className="!m-0">{workRunKindLabel(run)}</Tag>
                  {workRunStatusTag(run.status)}
                </div>
                <div className="truncate text-[13px] font-semibold text-[var(--color-text)]">{run.title}</div>
                <div className="mt-1 line-clamp-2 text-[12px] leading-5 text-[var(--color-text-secondary)]">
                  {run.output?.summary || run.output?.content || run.error || run.input?.text || '执行记录正在等待产出。'}
                </div>
                <div className="mt-2 text-[11px] text-[var(--color-text-tertiary)]">
                  {run.createdAt ? formatTime(run.createdAt) : '时间未知'}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="sticky bottom-4 z-30 mx-auto max-w-5xl">
        <div className="rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-glass)] p-3 shadow-[var(--shadow-panel-color)] backdrop-blur-2xl">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[12px] font-semibold text-[var(--color-text)]">工具入口</div>
              <div className="text-[11px] text-[var(--color-text-secondary)]">
                当前阶段：{activeStage.title} · {activeStage.subtitle}
              </div>
            </div>
            <div className="flex min-w-0 flex-1 justify-end gap-2 overflow-x-auto">
              {researchTools.map((tool) => (
                <Button
                  key={tool.key}
                  size="small"
                  className="btn-ghost !h-8 !shrink-0 !px-3 !text-[12px]"
                  icon={tool.icon}
                  onClick={() => navigate(`/projects/${project.id}/tools/${tool.key}/new`)}
                >
                  {tool.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="flex items-end gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2">
            <Input.TextArea
              autoSize={{ minRows: 1, maxRows: 4 }}
              bordered={false}
              placeholder="查询项目记忆，或输入 $ 调用 Skill"
              className="!text-[14px]"
            />
            <Button
              type="primary"
              shape="circle"
              aria-label="发送"
              icon={<SendOutlined />}
              className="btn-primary !h-9 !w-9 !min-w-9 !p-0"
              onClick={() => message.info('项目 Chat 待接入')}
            />
          </div>
        </div>
      </div>

      <Modal
        title="关联已有需求"
        open={isLinkRequirementOpen}
        onCancel={() => {
          setIsLinkRequirementOpen(false);
          setSelectedRequirementIds([]);
        }}
        onOk={() => linkRequirementsMutation.mutate(selectedRequirementIds)}
        okButtonProps={{ disabled: selectedRequirementIds.length === 0 }}
        confirmLoading={linkRequirementsMutation.isPending}
      >
        <div className="mt-4">
          <Select
            mode="multiple"
            value={selectedRequirementIds}
            loading={loadingRequirements}
            onChange={setSelectedRequirementIds}
            placeholder="选择要绑定到当前项目的需求"
            className="w-full"
            optionFilterProp="label"
            options={linkableRequirements.map((item: any) => ({
              value: item.id,
              label: item.title,
            }))}
          />
          <p className="m-0 mt-3 text-[12px] text-[var(--color-text-secondary)]">
            关联后，该需求会进入项目过程和项目资料入口；原需求管理页面仍然保留。
          </p>
        </div>
      </Modal>
    </div>
  );
};

export default DesignProjectWorkspace;
