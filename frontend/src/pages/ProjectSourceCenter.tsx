import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, Empty, Input, Modal, Select, Spin, Tag, message } from 'antd';
import {
  ArrowLeftOutlined,
  DatabaseOutlined,
  LinkOutlined,
  PlusOutlined,
  RollbackOutlined,
  SearchOutlined,
  StopOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';
import { getToolDisplayName } from '../utils/toolDisplay';

type ProjectSource = {
  id: string;
  source_kind: string;
  source_title: string;
  summary?: string | null;
  content?: string | null;
  source_url?: string | null;
  tool_run_id?: string | null;
  tool_command?: string | null;
  tool_title?: string | null;
  payload?: Record<string, unknown>;
  memoryCandidates?: MemoryCandidate[];
  status: 'active' | 'archived';
  created_at: string;
};

type MemoryCandidate = {
  id: string;
  target: 'personal' | 'project';
  type: string;
  title: string;
  content: string;
  confidence?: number;
  status: 'pending' | 'confirmed' | 'rejected';
};

const kindOptions = [
  { value: 'all', label: '全部资料' },
  { value: 'joyspace', label: 'JoySpace' },
  { value: 'oxygen_metasearch', label: 'Oxygen 商品' },
  { value: 'oxygen_kb', label: 'Oxygen 知识库' },
  { value: 'oxygen_comment', label: 'Oxygen 评论' },
  { value: 'document', label: '上传文档' },
  { value: 'tool', label: '工具' },
  { value: 'manual', label: '手动' },
];

const statusOptions = [
  { value: 'active', label: '当前资料' },
  { value: 'archived', label: '已归档' },
  { value: 'all', label: '全部状态' },
];

const kindMeta: Record<string, { label: string; color?: string }> = {
  joyspace: { label: 'JoySpace', color: 'purple' },
  oxygen_metasearch: { label: 'Oxygen 商品', color: 'blue' },
  oxygen_kb: { label: 'Oxygen 知识库', color: 'cyan' },
  oxygen_comment: { label: 'Oxygen 评论', color: 'geekblue' },
  document: { label: '文档', color: 'green' },
  tool: { label: '工具', color: 'gold' },
  manual: { label: '手动' },
};

function formatTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function sourceSummary(source: ProjectSource) {
  return source.summary || source.content || '暂无摘要';
}

function formatPayload(value: unknown) {
  if (!value || typeof value !== 'object') return '暂无结构化载荷';
  return JSON.stringify(value, null, 2);
}

const ProjectSourceCenter: React.FC = () => {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [kind, setKind] = React.useState('all');
  const [status, setStatus] = React.useState<'active' | 'archived' | 'all'>('active');
  const [search, setSearch] = React.useState('');
  const [queryText, setQueryText] = React.useState('');
  const [selectedSourceId, setSelectedSourceId] = React.useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['project-sources', projectId, kind, status, queryText],
    queryFn: async () => {
      const res = await api.get(`/design-projects/${projectId}/sources`, {
        params: {
          kind,
          status,
          q: queryText || undefined,
          limit: 100,
        },
      });
      return res.data;
    },
    enabled: Boolean(projectId),
  });

  const sources: ProjectSource[] = data?.data || [];
  const { data: selectedSourceResponse, isLoading: isLoadingSource } = useQuery({
    queryKey: ['project-source-detail', projectId, selectedSourceId],
    queryFn: async () => {
      const res = await api.get(`/design-projects/${projectId}/sources/${selectedSourceId}`);
      return res.data;
    },
    enabled: Boolean(projectId && selectedSourceId),
  });
  const selectedSource: ProjectSource | undefined = selectedSourceResponse?.data;
  const selectedCandidates = selectedSource?.memoryCandidates || [];
  const pendingCandidateCount = selectedCandidates.filter((candidate) => candidate.status === 'pending').length;
  const canCreateMemoryCandidate = Boolean(selectedSource?.tool_run_id);

  const createCandidateMutation = useMutation({
    mutationFn: async (source: ProjectSource) => {
      const res = await api.post(`/design-projects/${projectId}/sources/${source.id}/memory-candidates`, {
        target: 'project',
        type: 'insight',
      });
      return res.data.data as MemoryCandidate;
    },
    onSuccess: async () => {
      message.success('已生成候选项目记忆');
      await queryClient.invalidateQueries({ queryKey: ['project-source-detail', projectId, selectedSourceId] });
      await queryClient.invalidateQueries({ queryKey: ['project-sources', projectId] });
      await queryClient.invalidateQueries({ queryKey: ['design-project', projectId] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '生成候选记忆失败');
    },
  });

  const refreshSelectedSource = async () => {
    await queryClient.invalidateQueries({ queryKey: ['project-source-detail', projectId, selectedSourceId] });
    await queryClient.invalidateQueries({ queryKey: ['project-sources', projectId] });
    await queryClient.invalidateQueries({ queryKey: ['design-project', projectId] });
  };

  const confirmCandidateMutation = useMutation({
    mutationFn: async (candidateId: string) => {
      const res = await api.post(`/tools/memory-candidates/${candidateId}/confirm`, {
        target: 'project',
      });
      return res.data.data;
    },
    onSuccess: async () => {
      message.success('已写入项目记忆');
      await refreshSelectedSource();
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '写入项目记忆失败');
    },
  });

  const rejectCandidateMutation = useMutation({
    mutationFn: async (candidateId: string) => {
      const res = await api.post(`/tools/memory-candidates/${candidateId}/reject`);
      return res.data.data;
    },
    onSuccess: async () => {
      message.success('已忽略候选记忆');
      await refreshSelectedSource();
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '忽略候选记忆失败');
    },
  });

  const updateSourceStatusMutation = useMutation({
    mutationFn: async ({ sourceId, nextStatus }: { sourceId: string; nextStatus: 'active' | 'archived' }) => {
      const res = await api.patch(`/design-projects/${projectId}/sources/${sourceId}/status`, {
        status: nextStatus,
      });
      return res.data.data as ProjectSource;
    },
    onSuccess: async (source) => {
      message.success(source.status === 'archived' ? '资料已归档' : '资料已恢复');
      if (source.status === 'archived') {
        setSelectedSourceId(null);
      }
      await queryClient.invalidateQueries({ queryKey: ['project-sources', projectId] });
      await queryClient.invalidateQueries({ queryKey: ['project-source-detail', projectId, selectedSourceId] });
      await queryClient.invalidateQueries({ queryKey: ['design-project', projectId] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '更新资料状态失败');
    },
  });

  const joyspaceCount = sources.filter((source) => source.source_kind === 'joyspace').length;
  const oxygenCount = sources.filter((source) => source.source_kind.startsWith('oxygen_')).length;
  const toolCount = sources.filter((source) => source.tool_run_id).length;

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
          <Tag color="blue" className="!m-0">项目资料</Tag>
          <Tag className="!m-0">项目ID：{projectId}</Tag>
          {sources.length > 0 ? <Tag color="green" className="!m-0">{sources.length} 条资料</Tag> : null}
          {status === 'archived' ? <Tag className="!m-0">归档视图</Tag> : null}
        </div>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="m-0 text-[26px] font-semibold text-[var(--color-text)]">项目资料中心</h1>
            <p className="m-0 mt-2 max-w-3xl text-[13px] leading-6 text-[var(--color-text-secondary)]">
              汇总工具、JoySpace、Oxygen、文档和手动资料，作为项目记忆和 AI 问答的证据来源。
            </p>
          </div>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(`/projects?projectId=${projectId}`)} className="btn-ghost">
            返回项目中心
          </Button>
        </div>
      </section>

      <section className="grid gap-3 md:grid-cols-3">
        <div className="surface-panel px-4 py-3">
          <div className="text-[12px] font-semibold text-[var(--color-text-tertiary)]">JoySpace</div>
          <div className="mt-1 text-[24px] font-semibold text-[var(--color-text)]">{joyspaceCount}</div>
        </div>
        <div className="surface-panel px-4 py-3">
          <div className="text-[12px] font-semibold text-[var(--color-text-tertiary)]">Oxygen</div>
          <div className="mt-1 text-[24px] font-semibold text-[var(--color-text)]">{oxygenCount}</div>
        </div>
        <div className="surface-panel px-4 py-3">
          <div className="text-[12px] font-semibold text-[var(--color-text-tertiary)]">关联工具</div>
          <div className="mt-1 text-[24px] font-semibold text-[var(--color-text)]">{toolCount}</div>
        </div>
      </section>

      <section className="surface-panel p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={kind} onChange={setKind} options={kindOptions} className="min-w-[160px]" />
          <Select value={status} onChange={setStatus} options={statusOptions} className="min-w-[132px]" />
          <Input
            allowClear
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onPressEnter={() => setQueryText(search.trim())}
            placeholder="搜索资料标题、摘要或内容"
            prefix={<SearchOutlined />}
            className="min-w-[220px] flex-1"
          />
          <Button type="primary" onClick={() => setQueryText(search.trim())} className="btn-primary">
            搜索
          </Button>
        </div>
      </section>

      {error ? (
        <Alert
          type="error"
          showIcon
          message="资料加载失败"
          description={(error as any)?.response?.data?.error || (error as Error).message}
        />
      ) : null}

      <section className="space-y-3">
        {sources.length === 0 ? (
          <div className="surface-panel p-8">
            <Empty description="暂无项目资料。运行 JoySpace、Oxygen 或会议总结后会在这里沉淀。" />
          </div>
        ) : sources.map((source) => {
          const meta = kindMeta[source.source_kind] || { label: source.source_kind };
          return (
            <article key={source.id} className="surface-panel p-4 transition hover:shadow-[var(--shadow-card-hover-color)]">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <Tag color={meta.color} className="!m-0">{meta.label}</Tag>
                    {source.status === 'archived' ? <Tag className="!m-0">已归档</Tag> : null}
                    {source.tool_command ? (
                      <Tag className="!m-0">{getToolDisplayName(source.tool_command, source.tool_title)}</Tag>
                    ) : null}
                    <span className="text-[12px] text-[var(--color-text-tertiary)]">{formatTime(source.created_at)}</span>
                  </div>
                  <h2 className="m-0 truncate text-[16px] font-semibold text-[var(--color-text)]">{source.source_title}</h2>
                  <p className="m-0 mt-2 line-clamp-3 text-[13px] leading-6 text-[var(--color-text-secondary)]">
                    {sourceSummary(source)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button
                    onClick={() => setSelectedSourceId(source.id)}
                    className="btn-ghost !h-8"
                  >
                    详情
                  </Button>
                  {source.source_url ? (
                    <Button
                      icon={<LinkOutlined />}
                      href={source.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-ghost !h-8"
                    >
                      原文
                    </Button>
                  ) : null}
                  {source.tool_run_id ? (
                    <Button
                      icon={<DatabaseOutlined />}
                      onClick={() => navigate(`/projects/${projectId}/tools/runs/${source.tool_run_id}`)}
                      className="btn-ghost !h-8"
                    >
                      工具结果
                    </Button>
                  ) : null}
                  <Button
                    icon={source.status === 'archived' ? <RollbackOutlined /> : <StopOutlined />}
                    loading={updateSourceStatusMutation.isPending}
                    onClick={() => updateSourceStatusMutation.mutate({
                      sourceId: source.id,
                      nextStatus: source.status === 'archived' ? 'active' : 'archived',
                    })}
                    className="btn-ghost !h-8"
                  >
                    {source.status === 'archived' ? '恢复' : '归档'}
                  </Button>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      <Modal
        open={Boolean(selectedSourceId)}
        onCancel={() => setSelectedSourceId(null)}
        footer={null}
        width={880}
        title="项目资料详情"
      >
        {isLoadingSource || !selectedSource ? (
          <div className="flex h-48 items-center justify-center">
            <Spin />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Tag color={kindMeta[selectedSource.source_kind]?.color} className="!m-0">
                {kindMeta[selectedSource.source_kind]?.label || selectedSource.source_kind}
              </Tag>
              {selectedSource.tool_command ? (
                <Tag className="!m-0">{getToolDisplayName(selectedSource.tool_command, selectedSource.tool_title)}</Tag>
              ) : null}
              <Tag className="!m-0">{formatTime(selectedSource.created_at)}</Tag>
              {selectedSource.status === 'archived' ? <Tag className="!m-0">已归档</Tag> : null}
              {pendingCandidateCount > 0 ? <Tag color="gold" className="!m-0">待确认记忆 {pendingCandidateCount}</Tag> : null}
            </div>

            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="m-0 text-[20px] font-semibold text-[var(--color-text)]">{selectedSource.source_title}</h2>
                {selectedSource.source_url ? (
                  <a href={selectedSource.source_url} target="_blank" rel="noreferrer" className="mt-2 inline-block text-[13px]">
                    打开原始资料
                  </a>
                ) : null}
              </div>
              <Button
                icon={selectedSource.status === 'archived' ? <RollbackOutlined /> : <StopOutlined />}
                loading={updateSourceStatusMutation.isPending}
                onClick={() => updateSourceStatusMutation.mutate({
                  sourceId: selectedSource.id,
                  nextStatus: selectedSource.status === 'archived' ? 'active' : 'archived',
                })}
                className="btn-ghost"
              >
                {selectedSource.status === 'archived' ? '恢复资料' : '归档资料'}
              </Button>
            </div>

            <section className="rounded-2xl bg-[var(--color-surface-muted)] px-4 py-3">
              <div className="mb-2 text-[12px] font-semibold text-[var(--color-text-tertiary)]">摘要</div>
              <p className="m-0 whitespace-pre-wrap text-[13px] leading-6 text-[var(--color-text-secondary)]">
                {sourceSummary(selectedSource)}
              </p>
            </section>

            {selectedSource.content && selectedSource.content !== selectedSource.summary ? (
              <section className="rounded-2xl bg-[var(--color-surface-muted)] px-4 py-3">
                <div className="mb-2 text-[12px] font-semibold text-[var(--color-text-tertiary)]">内容</div>
                <p className="m-0 max-h-60 overflow-y-auto whitespace-pre-wrap text-[13px] leading-6 text-[var(--color-text-secondary)]">
                  {selectedSource.content}
                </p>
              </section>
            ) : null}

            <section className="rounded-2xl bg-[var(--color-surface-muted)] px-4 py-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <div className="text-[12px] font-semibold text-[var(--color-text-tertiary)]">候选记忆</div>
                <Button
                  size="small"
                  type="primary"
                  icon={<PlusOutlined />}
                  disabled={!canCreateMemoryCandidate}
                  loading={createCandidateMutation.isPending}
                  onClick={() => createCandidateMutation.mutate(selectedSource)}
                  className="btn-primary !h-8"
                >
                  生成候选记忆
                </Button>
              </div>
              {!canCreateMemoryCandidate ? (
                <p className="m-0 text-[12px] leading-5 text-[var(--color-text-secondary)]">
                  当前版本仅支持从工具产生的项目资料生成候选记忆。
                </p>
              ) : selectedCandidates.length === 0 ? (
                <p className="m-0 text-[12px] leading-5 text-[var(--color-text-secondary)]">
                  还没有候选记忆。生成后可在记忆管理中确认写入项目记忆。
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedCandidates.map((candidate) => (
                    <div key={candidate.id} className="rounded-xl bg-[var(--color-surface)] px-3 py-2">
                      <div className="mb-1 flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex flex-1 flex-wrap items-center gap-2">
                          <span className="text-[13px] font-semibold text-[var(--color-text)]">{candidate.title}</span>
                          <Tag color={candidate.status === 'pending' ? 'gold' : candidate.status === 'confirmed' ? 'green' : undefined} className="!m-0">
                            {candidate.status === 'pending' ? '待确认' : candidate.status === 'confirmed' ? '已确认' : '已忽略'}
                          </Tag>
                        </div>
                        {candidate.status === 'pending' ? (
                          <div className="flex shrink-0 gap-2">
                            <Button
                              size="small"
                              type="primary"
                              loading={confirmCandidateMutation.isPending}
                              onClick={() => confirmCandidateMutation.mutate(candidate.id)}
                              className="btn-primary !h-7"
                            >
                              确认写入
                            </Button>
                            <Button
                              size="small"
                              loading={rejectCandidateMutation.isPending}
                              onClick={() => rejectCandidateMutation.mutate(candidate.id)}
                              className="btn-ghost !h-7"
                            >
                              忽略
                            </Button>
                          </div>
                        ) : null}
                      </div>
                      <p className="m-0 line-clamp-3 text-[12px] leading-5 text-[var(--color-text-secondary)]">{candidate.content}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl bg-[var(--color-surface-muted)] px-4 py-3">
              <div className="mb-2 text-[12px] font-semibold text-[var(--color-text-tertiary)]">结构化数据</div>
              <pre className="m-0 max-h-72 overflow-auto whitespace-pre-wrap text-[12px] leading-5 text-[var(--color-text-secondary)]">
                {formatPayload(selectedSource.payload)}
              </pre>
            </section>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default ProjectSourceCenter;
