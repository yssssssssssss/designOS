import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, Empty, Input, Select, Spin, Tag } from 'antd';
import {
  ArrowLeftOutlined,
  ClockCircleOutlined,
  EyeOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import api from '../utils/api';
import { getToolDisplayName } from '../utils/toolDisplay';

type ToolRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'requires_confirmation' | 'cancelled';

type ToolRun = {
  id: string;
  command: string;
  title: string;
  status: ToolRunStatus;
  memory_candidate_count?: number;
  pending_memory_candidate_count?: number;
  confirmed_memory_candidate_count?: number;
  rejected_memory_candidate_count?: number;
  input?: {
    text?: string;
    attachments?: Array<{ url: string; name: string }>;
  };
  result?: {
    summary?: string;
    memoryCandidateCount?: number;
  };
  error?: string | null;
  created_at: string;
  updated_at?: string;
};

const statusOptions = [
  { value: 'all', label: '全部状态' },
  { value: 'running', label: '运行中' },
  { value: 'completed', label: '已完成' },
  { value: 'requires_confirmation', label: '待确认' },
  { value: 'failed', label: '失败' },
  { value: 'cancelled', label: '已取消' },
];

function formatTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function statusTag(status: ToolRunStatus) {
  if (status === 'running' || status === 'queued') return <Tag color="processing" className="!m-0">运行中</Tag>;
  if (status === 'completed') return <Tag color="green" className="!m-0">已完成</Tag>;
  if (status === 'requires_confirmation') return <Tag color="gold" className="!m-0">待确认</Tag>;
  if (status === 'failed') return <Tag color="red" className="!m-0">失败</Tag>;
  return <Tag className="!m-0">{status}</Tag>;
}

function memoryCandidateTags(run: ToolRun) {
  const pending = run.pending_memory_candidate_count || 0;
  const confirmed = run.confirmed_memory_candidate_count || 0;
  const rejected = run.rejected_memory_candidate_count || 0;
  const total = run.memory_candidate_count || pending + confirmed + rejected || run.result?.memoryCandidateCount || 0;

  if (total === 0) return null;

  return (
    <>
      {pending > 0 ? <Tag color="gold" className="!m-0">待处理记忆 {pending}</Tag> : null}
      {confirmed > 0 ? <Tag color="green" className="!m-0">已写入 {confirmed}</Tag> : null}
      {rejected > 0 ? <Tag className="!m-0">已忽略 {rejected}</Tag> : null}
      {pending + confirmed + rejected === 0 ? <Tag className="!m-0">记忆候选 {total}</Tag> : null}
    </>
  );
}

const ProjectToolRunList: React.FC = () => {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [status, setStatus] = React.useState('all');
  const [search, setSearch] = React.useState('');
  const [queryText, setQueryText] = React.useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['project-tool-run-list', projectId, status, queryText],
    queryFn: async () => {
      const res = await api.get('/tools/runs', {
        params: {
          projectId,
          status,
          q: queryText || undefined,
          limit: 100,
        },
      });
      return res.data;
    },
    enabled: Boolean(projectId),
    refetchInterval: (query) => {
      const runs: ToolRun[] = query.state.data?.data || [];
      return runs.some((run) => run.status === 'running' || run.status === 'queued') ? 2000 : false;
    },
  });

  const runs: ToolRun[] = data?.data || [];
  const runningCount = runs.filter((run) => run.status === 'running' || run.status === 'queued').length;
  const completedCount = runs.filter((run) => run.status === 'completed').length;
  const failedCount = runs.filter((run) => run.status === 'failed').length;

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
          <Tag color="blue" className="!m-0">工具运行</Tag>
          <Tag className="!m-0">项目ID：{projectId}</Tag>
          {runningCount > 0 ? <Tag color="processing" className="!m-0">{runningCount} 个运行中</Tag> : null}
        </div>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="m-0 text-[26px] font-semibold text-[var(--color-text)]">工具运行中心</h1>
            <p className="m-0 mt-2 max-w-3xl text-[13px] leading-6 text-[var(--color-text-secondary)]">
              浏览当前项目所有工具任务，查看运行中状态、失败原因、分析结果和记忆候选。
            </p>
          </div>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(`/projects/${projectId}`)} className="btn-ghost">
            返回项目
          </Button>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {[
            ['运行中', runningCount],
            ['已完成', completedCount],
            ['失败', failedCount],
          ].map(([label, count]) => (
            <div key={label as string} className="rounded-lg border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-4 py-3">
              <div className="text-[12px] font-semibold text-[var(--color-text-secondary)]">{label as string}</div>
              <div className="mt-1 text-[24px] font-semibold text-[var(--color-text)]">{count as number}</div>
            </div>
          ))}
        </div>
      </section>

      {error ? (
        <Alert
          type="error"
          showIcon
          message="工具运行记录加载失败"
          description={(error as any)?.response?.data?.error || (error as Error).message}
        />
      ) : null}

      <section className="surface-panel p-4">
        <div className="flex flex-col gap-3 lg:flex-row">
          <Select value={status} options={statusOptions} onChange={setStatus} className="w-full lg:w-44" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onPressEnter={() => setQueryText(search.trim())}
            prefix={<SearchOutlined />}
            placeholder="搜索工具名、输入或结果"
            className="flex-1"
            allowClear
          />
          <Button type="primary" onClick={() => setQueryText(search.trim())} className="btn-primary">
            搜索
          </Button>
        </div>
      </section>

      <section className="surface-panel p-5">
        {runs.length === 0 ? (
          <Empty description="暂无工具运行记录" />
        ) : (
          <div className="space-y-3">
            {runs.map((run) => (
              <button
                key={run.id}
                type="button"
                onClick={() => navigate(`/projects/${projectId}/tools/runs/${run.id}`)}
                className="block w-full rounded-lg border border-[var(--color-border-secondary)] bg-[var(--color-surface)] px-4 py-3 text-left transition hover:bg-[var(--color-surface-muted)]"
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    {statusTag(run.status)}
                    <Tag className="!m-0">{getToolDisplayName(run.command, run.title)}</Tag>
                    {memoryCandidateTags(run)}
                    <span className="flex items-center gap-1 text-[12px] text-[var(--color-text-tertiary)]">
                      <ClockCircleOutlined />
                      {formatTime(run.created_at)}
                    </span>
                  </div>
                  <span className="flex items-center gap-1 text-[12px] font-medium text-[var(--color-accent)]">
                    <EyeOutlined />
                    查看
                  </span>
                </div>
                <div className="truncate text-[14px] font-semibold text-[var(--color-text)]">{run.title}</div>
                <div className="mt-1 line-clamp-2 text-[13px] leading-6 text-[var(--color-text-secondary)]">
                  {run.result?.summary || run.error || run.input?.text || '工具任务已创建，等待运行结果。'}
                </div>
                {run.input?.attachments?.length ? (
                  <div className="mt-2 text-[12px] text-[var(--color-text-tertiary)]">
                    附件 {run.input.attachments.length} 个
                  </div>
                ) : null}
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default ProjectToolRunList;
