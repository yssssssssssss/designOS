import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, Checkbox, Empty, Form, Input, Modal, Select, Spin, Tabs, Tag, message } from 'antd';
import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  DatabaseOutlined,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
  SearchOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  confirmProjectMemoryCandidate,
  createManualProjectMemory,
  createProjectRetrospective,
  createTeamMemoryCandidate,
  getProjectMemories,
  getProjectMemoryOverview,
  getProjectMemoryRelations,
  getProjectRetrospectives,
  getTeamMemoryCandidates,
  rejectProjectMemoryCandidate,
  restoreToolMemoryCandidate,
  updateProjectMemoryStatus,
  updateProjectRetrospective,
  updateTeamMemoryCandidate,
  updateToolMemoryCandidate,
} from '../features/project-memory/api';

type MemoryTarget = 'all' | 'personal' | 'project' | 'team' | 'candidate';
type CandidateSource = 'all' | 'tool' | 'meeting' | 'chat' | 'document' | 'oxygen';
type CandidateStatus = 'all' | 'pending' | 'confirmed' | 'rejected';
type MemoryKind = 'project' | 'personal' | 'team';
type ManualMemoryTarget = 'personal' | 'project' | 'team';

type MemoryCandidate = {
  id: string;
  source_kind?: 'tool' | 'meeting' | 'chat' | 'document';
  tool_run_id?: string | null;
  meeting_id?: string | null;
  requirement_id?: string | null;
  target: 'personal' | 'project';
  type: string;
  title: string;
  content: string;
  confidence?: number;
  status: 'pending' | 'confirmed' | 'rejected';
  source_title?: string | null;
  source_command?: string | null;
  created_at: string;
};

type ConfirmedMemory = {
  id: string;
  type: string;
  title: string;
  content: string;
  requirement_id?: string | null;
  meeting_id?: string | null;
  source_title?: string | null;
  source_command?: string | null;
  tool_run_id?: string | null;
  source_candidate_id?: string | null;
  source_kind?: 'chat' | 'tool' | 'meeting' | 'oxygen' | 'document' | 'manual' | null;
  source_event_id?: string | null;
  status?: 'active' | 'archived' | 'superseded' | 'deleted';
  confidence?: number;
  metadata?: Record<string, unknown>;
  created_at: string;
};

type MemoryEvent = {
  id: string;
  source_type: 'tool_candidate' | 'meeting_candidate' | 'project_memory' | 'user_memory' | 'team_memory' | 'team_candidate' | 'retrospective_candidate';
  source_id: string;
  event_type: string;
  actor_id?: string | null;
  payload?: Record<string, unknown>;
  created_at: string;
};

type MemoryRelation = {
  id: string;
  source_memory_type: MemoryKind;
  source_memory_id: string;
  target_memory_type: MemoryKind;
  target_memory_id: string;
  relation_type: 'derived_from' | 'supports' | 'contradicts' | 'updates' | 'replaces';
  source_memory?: ConfirmedMemory | null;
  target_memory?: ConfirmedMemory | null;
  created_at: string;
};

type TeamMemoryCandidate = {
  id: string;
  project_id?: string | null;
  source_memory_type: 'project' | 'personal';
  source_memory_id: string;
  type: string;
  title: string;
  content: string;
  status: 'pending' | 'confirmed' | 'rejected';
  created_at: string;
};

type ProjectRetrospective = {
  id: string;
  title: string;
  content: string;
  decisions: Array<{ title?: string; content?: string }>;
  risks: Array<{ title?: string; content?: string }>;
  reusable_learnings: Array<{ title?: string; content?: string }>;
  next_project_suggestions: string[];
  timeline_events?: Array<{ id?: string; label?: string; title?: string; sourceType?: string; occurredAt?: string }>;
  timeline_narrative?: string;
  memory_evolution_summary?: string;
  status: 'pending' | 'confirmed' | 'rejected';
  created_at: string;
};

type ProjectMemoryResponse = {
  candidates: MemoryCandidate[];
  projectMemories: ConfirmedMemory[];
  personalMemories: ConfirmedMemory[];
  teamMemories: ConfirmedMemory[];
  events: MemoryEvent[];
  summary: {
    candidates: number;
    projectMemories: number;
    personalMemories: number;
    teamMemories?: number;
  };
};

type ProjectResponse = {
  name?: string;
};

const emptyMemoryResponse: ProjectMemoryResponse = {
  candidates: [],
  projectMemories: [],
  personalMemories: [],
  teamMemories: [],
  events: [],
  summary: { candidates: 0, projectMemories: 0, personalMemories: 0, teamMemories: 0 },
};

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value : [];
}

function normalizeMemoryResponse(value: Partial<ProjectMemoryResponse> | undefined): ProjectMemoryResponse {
  const candidates = asArray<MemoryCandidate>(value?.candidates);
  const projectMemories = asArray<ConfirmedMemory>(value?.projectMemories);
  const personalMemories = asArray<ConfirmedMemory>(value?.personalMemories);
  const teamMemories = asArray<ConfirmedMemory>(value?.teamMemories);
  const events = asArray<MemoryEvent>(value?.events);

  return {
    candidates,
    projectMemories,
    personalMemories,
    teamMemories,
    events,
    summary: {
      candidates: value?.summary?.candidates ?? candidates.length,
      projectMemories: value?.summary?.projectMemories ?? projectMemories.length,
      personalMemories: value?.summary?.personalMemories ?? personalMemories.length,
      teamMemories: value?.summary?.teamMemories ?? teamMemories.length,
    },
  };
}

const targetOptions = [
  { value: 'all', label: '全部' },
  { value: 'candidate', label: '候选记忆' },
  { value: 'project', label: '项目记忆' },
  { value: 'personal', label: '个人记忆' },
  { value: 'team', label: '团队记忆' },
];

const sourceOptions = [
  { value: 'all', label: '全部来源' },
  { value: 'tool', label: '工具' },
  { value: 'meeting', label: '会议' },
  { value: 'chat', label: '对话' },
  { value: 'document', label: '文档' },
  { value: 'oxygen', label: 'Oxygen' },
];

const statusOptions = [
  { value: 'all', label: '全部状态' },
  { value: 'pending', label: '待确认' },
  { value: 'confirmed', label: '已确认' },
  { value: 'rejected', label: '已忽略' },
];

const candidateTargetOptions = [
  { value: 'project', label: '项目记忆' },
  { value: 'personal', label: '个人记忆' },
];

const memoryTypeOptions = [
  { value: 'preference', label: 'preference' },
  { value: 'workflow', label: 'workflow' },
  { value: 'decision', label: 'decision' },
  { value: 'risk', label: 'risk' },
  { value: 'insight', label: 'insight' },
  { value: 'recommendation', label: 'recommendation' },
  { value: 'evaluation', label: 'evaluation' },
];

const manualTargetOptions = [
  { value: 'personal', label: '个人记忆' },
  { value: 'project', label: '项目记忆' },
  { value: 'team', label: '团队记忆' },
];

const manualProjectTypeOptions = [
  { value: 'decision', label: 'decision' },
  { value: 'action_item', label: 'action_item' },
  { value: 'risk', label: 'risk' },
  { value: 'insight', label: 'insight' },
  { value: 'recommendation', label: 'recommendation' },
  { value: 'evaluation', label: 'evaluation' },
];

const manualMemoryTypeOptions: Record<ManualMemoryTarget, Array<{ value: string; label: string }>> = {
  personal: memoryTypeOptions,
  project: manualProjectTypeOptions,
  team: memoryTypeOptions,
};

const typeColor: Record<string, string> = {
  preference: 'purple',
  workflow: 'cyan',
  decision: 'blue',
  risk: 'red',
  insight: 'geekblue',
  recommendation: 'green',
  evaluation: 'gold',
};

function memoryTargetLabel(target: 'personal' | 'project') {
  return target === 'personal' ? '个人记忆' : '项目记忆';
}

function candidateActionSourceKind(sourceKind?: MemoryCandidate['source_kind']): 'tool' | 'meeting' | undefined {
  return sourceKind === 'meeting' ? 'meeting' : 'tool';
}

function candidateStatusLabel(status: 'pending' | 'confirmed' | 'rejected') {
  if (status === 'pending') return '待确认';
  if (status === 'confirmed') return '已写入';
  return '已忽略';
}

function candidateStatusColor(status: 'pending' | 'confirmed' | 'rejected') {
  if (status === 'pending') return 'gold';
  if (status === 'confirmed') return 'green';
  return 'default';
}

function memoryStatusLabel(status?: string) {
  if (!status || status === 'active') return '生效中';
  if (status === 'archived') return '已归档';
  if (status === 'superseded') return '已替代';
  if (status === 'deleted') return '已删除';
  return status;
}

function memoryStatusColor(status?: string) {
  if (!status || status === 'active') return 'green';
  if (status === 'archived') return 'default';
  if (status === 'superseded') return 'orange';
  return 'red';
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

const SourceTag: React.FC<{ title?: string | null; command?: string | null }> = ({ title, command }) => {
  if (!title && !command) return null;

  return (
    <Tag className="!m-0">
      {title || command}
    </Tag>
  );
};

const MemoryText: React.FC<{ title: string; content: string }> = ({ title, content }) => (
  <div className="min-w-0">
    <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">{title}</h3>
    <p className="m-0 mt-1 text-[13px] leading-6 text-[var(--color-text-secondary)]">{content}</p>
  </div>
);

const ProjectMemoryManager: React.FC = () => {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const [manualForm] = Form.useForm();
  const [target, setTarget] = React.useState<MemoryTarget>('all');
  const [source, setSource] = React.useState<CandidateSource>('all');
  const [status, setStatus] = React.useState<CandidateStatus>('all');
  const [search, setSearch] = React.useState('');
  const [queryText, setQueryText] = React.useState('');
  const [selectedCandidateIds, setSelectedCandidateIds] = React.useState<string[]>([]);
  const [editingCandidate, setEditingCandidate] = React.useState<MemoryCandidate | null>(null);
  const [manualModalOpen, setManualModalOpen] = React.useState(false);
  const [viewingMemory, setViewingMemory] = React.useState<{ memory: ConfirmedMemory; kind: MemoryKind } | null>(null);
  const manualTarget = (Form.useWatch('target', manualForm) || 'project') as ManualMemoryTarget;
  const currentManualTypeOptions = manualMemoryTypeOptions[manualTarget] || manualProjectTypeOptions;

  const { data: memoriesResponse, error: memoriesError, isLoading } = useQuery({
    queryKey: ['project-memories', projectId, target, source, status, queryText],
    queryFn: () => getProjectMemories(projectId!, { target, source, status, query: queryText }),
    enabled: Boolean(projectId),
  });

  const { data: projectResponse } = useQuery({
    queryKey: ['design-project', projectId],
    queryFn: () => getProjectMemoryOverview(projectId!),
    enabled: Boolean(projectId),
  });

  const { data: relationsResponse } = useQuery({
    queryKey: ['project-memory-relations', projectId],
    queryFn: () => getProjectMemoryRelations(projectId!),
    enabled: Boolean(projectId),
  });

  const { data: teamCandidatesResponse } = useQuery({
    queryKey: ['project-team-memory-candidates', projectId],
    queryFn: () => getTeamMemoryCandidates(projectId!),
    enabled: Boolean(projectId),
  });

  const { data: retrospectivesResponse } = useQuery({
    queryKey: ['project-retrospectives', projectId],
    queryFn: () => getProjectRetrospectives(projectId!),
    enabled: Boolean(projectId),
  });

  const project: ProjectResponse | undefined = projectResponse?.data;
  const relations = asArray<MemoryRelation>(relationsResponse?.data);
  const teamCandidates = asArray<TeamMemoryCandidate>(teamCandidatesResponse?.data);
  const retrospectives = asArray<ProjectRetrospective>(retrospectivesResponse?.data);

  const data = normalizeMemoryResponse(memoriesResponse?.data || emptyMemoryResponse);

  const pendingCandidates = data.candidates.filter((item) => item.status === 'pending');
  const handledCandidates = data.candidates.filter((item) => item.status !== 'pending');
  const selectedPendingIds = selectedCandidateIds.filter((id) =>
    pendingCandidates.some((candidate) => candidate.id === id)
  );

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['project-memories', projectId] });
    await queryClient.invalidateQueries({ queryKey: ['design-project', projectId] });
    await queryClient.invalidateQueries({ queryKey: ['project-memory-relations', projectId] });
    await queryClient.invalidateQueries({ queryKey: ['project-team-memory-candidates', projectId] });
    await queryClient.invalidateQueries({ queryKey: ['project-retrospectives', projectId] });
    setSelectedCandidateIds([]);
  };

  const confirmMutation = useMutation({
    mutationFn: async ({
      candidateId,
      target: confirmTarget,
      sourceKind,
      meetingId,
    }: {
      candidateId: string;
      target?: 'personal' | 'project';
      sourceKind?: 'tool' | 'meeting';
      meetingId?: string | null;
      silent?: boolean;
    }) => {
      return confirmProjectMemoryCandidate({ candidateId, target: confirmTarget, sourceKind, meetingId });
    },
    onSuccess: async (_data, variables) => {
      if (!variables.silent) {
        message.success('记忆已保存');
        await refresh();
      }
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '保存记忆失败');
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (values: { target: 'personal' | 'project'; type: string; title: string; content: string }) => {
      if (!editingCandidate) throw new Error('No candidate selected');
      return updateToolMemoryCandidate(editingCandidate.id, values);
    },
    onSuccess: async () => {
      message.success('候选记忆已更新');
      setEditingCandidate(null);
      form.resetFields();
      await refresh();
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '更新候选失败');
    },
  });

  const createManualMemoryMutation = useMutation({
    mutationFn: async (values: { target: ManualMemoryTarget; type: string; title: string; content: string }) => {
      return createManualProjectMemory(projectId!, values);
    },
    onSuccess: async () => {
      message.success('知识已入库');
      setManualModalOpen(false);
      manualForm.resetFields();
      await refresh();
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '新增知识失败');
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async ({
      candidateId,
      sourceKind,
      meetingId,
    }: {
      candidateId: string;
      sourceKind?: 'tool' | 'meeting';
      meetingId?: string | null;
      silent?: boolean;
    }) => {
      return rejectProjectMemoryCandidate({ candidateId, sourceKind, meetingId });
    },
    onSuccess: async (_data, variables) => {
      if (!variables.silent) {
        message.success('已忽略候选记忆');
        await refresh();
      }
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '忽略候选失败');
    },
  });

  const restoreCandidateMutation = useMutation({
    mutationFn: async (candidate: MemoryCandidate) => {
      if (candidate.source_kind === 'meeting') {
        throw new Error('会议候选暂不支持恢复，请重新生成会议总结候选');
      }
      return restoreToolMemoryCandidate(candidate.id);
    },
    onSuccess: async () => {
      message.success('候选已恢复为待确认');
      await refresh();
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || err.message || '恢复候选失败');
    },
  });

  const updateMemoryStatusMutation = useMutation({
    mutationFn: async (input: { memory: ConfirmedMemory; kind: MemoryKind; action: 'archive' | 'restore' | 'supersede' }) => {
      return updateProjectMemoryStatus(projectId!, {
        memoryId: input.memory.id,
        kind: input.kind,
        action: input.action,
      });
    },
    onSuccess: async (_data, input) => {
      message.success(input.action === 'archive' ? '记忆已归档' : input.action === 'restore' ? '记忆已恢复' : '记忆已标记替代');
      setViewingMemory(null);
      await refresh();
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '更新记忆状态失败');
    },
  });

  const promoteTeamMutation = useMutation({
    mutationFn: async (memory: { id: string; kind: 'project' | 'personal' }) => {
      return createTeamMemoryCandidate(projectId!, {
        sourceMemoryType: memory.kind,
        sourceMemoryId: memory.id,
      });
    },
    onSuccess: async () => {
      message.success('已生成团队记忆候选，等待二次确认');
      await refresh();
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '生成团队候选失败');
    },
  });

  const handleTeamCandidateMutation = useMutation({
    mutationFn: async (input: { candidateId: string; action: 'confirm' | 'reject' }) => {
      return updateTeamMemoryCandidate(projectId!, input);
    },
    onSuccess: async (_data, input) => {
      message.success(input.action === 'confirm' ? '团队记忆已确认' : '团队候选已忽略');
      await refresh();
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '处理团队候选失败');
    },
  });

  const createRetrospectiveMutation = useMutation({
    mutationFn: async () => {
      return createProjectRetrospective(projectId!);
    },
    onSuccess: async () => {
      message.success('已生成项目复盘候选');
      await refresh();
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '生成复盘候选失败');
    },
  });

  const handleRetrospectiveMutation = useMutation({
    mutationFn: async (input: { retrospectiveId: string; action: 'confirm' | 'reject' }) => {
      return updateProjectRetrospective(projectId!, input);
    },
    onSuccess: async (_data, input) => {
      message.success(input.action === 'confirm' ? '复盘候选已确认' : '复盘候选已忽略');
      await refresh();
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '处理复盘候选失败');
    },
  });

  const submitSearch = () => {
    setQueryText(search.trim());
  };

  const openEditCandidate = (candidate: MemoryCandidate) => {
    setEditingCandidate(candidate);
    form.setFieldsValue({
      target: candidate.target,
      type: candidate.type,
      title: candidate.title,
      content: candidate.content,
    });
  };

  const openManualMemoryModal = () => {
    manualForm.setFieldsValue({
      target: 'project',
      type: 'insight',
      title: '',
      content: '',
    });
    setManualModalOpen(true);
  };

  const confirmSelectedCandidates = async () => {
    if (selectedPendingIds.length === 0) return;
    for (const candidateId of selectedPendingIds) {
      const candidate = pendingCandidates.find((item) => item.id === candidateId);
      await confirmMutation.mutateAsync({
        candidateId,
        sourceKind: candidateActionSourceKind(candidate?.source_kind),
        meetingId: candidate?.meeting_id,
        silent: true,
      });
    }
    message.success(`已确认 ${selectedPendingIds.length} 条候选记忆`);
    await refresh();
  };

  const rejectSelectedCandidates = async () => {
    if (selectedPendingIds.length === 0) return;
    for (const candidateId of selectedPendingIds) {
      const candidate = pendingCandidates.find((item) => item.id === candidateId);
      await rejectMutation.mutateAsync({
        candidateId,
        sourceKind: candidateActionSourceKind(candidate?.source_kind),
        meetingId: candidate?.meeting_id,
        silent: true,
      });
    }
    message.success(`已忽略 ${selectedPendingIds.length} 条候选记忆`);
    await refresh();
  };

  const eventsForMemory = (memory: ConfirmedMemory) => data.events.filter((event) => (
    event.source_id === memory.id ||
    (memory.source_candidate_id && event.source_id === memory.source_candidate_id)
  ));

  const relationsForMemory = (memory: ConfirmedMemory) => relations.filter((relation) => (
    relation.source_memory_id === memory.id || relation.target_memory_id === memory.id
  ));

  const referencedEventsForMemory = (memory: ConfirmedMemory) => eventsForMemory(memory)
    .filter((event) => event.event_type === 'memory_referenced');

  const relationLabel = (relationType: string) => {
    if (relationType === 'derived_from') return '来源于';
    if (relationType === 'supports') return '支持';
    if (relationType === 'contradicts') return '冲突';
    if (relationType === 'updates') return '更新';
    if (relationType === 'replaces') return '替代';
    return relationType;
  };

  const eventLabel = (eventType: string) => {
    if (eventType === 'candidate_created') return '候选创建';
    if (eventType === 'candidate_edited') return '候选编辑';
    if (eventType === 'candidate_confirmed') return '候选确认';
    if (eventType === 'candidate_rejected') return '候选忽略';
    if (eventType === 'memory_referenced') return '记忆引用';
    if (eventType === 'memory_auto_written') return '自动写入';
    if (eventType === 'memory_archived') return '记忆归档';
    if (eventType === 'memory_restored') return '记忆恢复';
    if (eventType === 'memory_superseded') return '记忆替代';
    if (eventType === 'short_term_updated') return '短期记忆更新';
    return eventType;
  };

  const renderPendingCandidates = () => (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">待确认候选</h2>
          <p className="m-0 mt-1 text-[12px] text-[var(--color-text-secondary)]">
            AI 只生成候选，确认后才会写入对应的长期记忆。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="small"
            disabled={selectedPendingIds.length === 0}
            loading={confirmMutation.isPending}
            onClick={confirmSelectedCandidates}
            className="btn-ghost !h-8"
          >
            批量确认
          </Button>
          <Button
            size="small"
            disabled={selectedPendingIds.length === 0}
            loading={rejectMutation.isPending}
            onClick={rejectSelectedCandidates}
            className="btn-ghost !h-8"
          >
            批量忽略
          </Button>
          <Tag color="gold" className="!m-0">{pendingCandidates.length} 条</Tag>
        </div>
      </div>
      {pendingCandidates.length === 0 ? (
        <Empty description="暂无待确认候选" />
      ) : (
        <div className="space-y-3">
          {pendingCandidates.map((candidate) => (
            <div key={candidate.id} className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Checkbox
                    checked={selectedCandidateIds.includes(candidate.id)}
                    onChange={(event) => {
                      setSelectedCandidateIds((prev) => event.target.checked
                        ? [...prev, candidate.id]
                        : prev.filter((id) => id !== candidate.id));
                    }}
                  />
                  <Tag color={candidate.target === 'personal' ? 'purple' : 'blue'} className="!m-0">
                    默认：{memoryTargetLabel(candidate.target)}
                  </Tag>
                  <Tag color={candidate.source_kind === 'meeting' ? 'orange' : 'cyan'} className="!m-0">
                    {candidate.source_kind === 'meeting' ? '会议' : '工具'}
                  </Tag>
                  <Tag color={typeColor[candidate.type] || 'default'} className="!m-0">{candidate.type}</Tag>
                  <SourceTag title={candidate.source_title} command={candidate.source_command} />
                  <span className="text-[12px] text-[var(--color-text-tertiary)]">{formatTime(candidate.created_at)}</span>
                </div>
                <Button
                  size="small"
                  icon={<EditOutlined />}
                  disabled={candidate.source_kind === 'meeting'}
                  onClick={() => openEditCandidate(candidate)}
                  className="btn-ghost !h-8"
                >
                  编辑
                </Button>
              </div>
              <MemoryText title={candidate.title} content={candidate.content} />
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  size="small"
                  type="primary"
                  loading={confirmMutation.isPending}
                  onClick={() => confirmMutation.mutate({
                    candidateId: candidate.id,
                    sourceKind: candidateActionSourceKind(candidate.source_kind),
                    meetingId: candidate.meeting_id,
                  })}
                  className="btn-primary !h-8"
                >
                  确认写入{candidate.target === 'personal' ? '个人' : '项目'}
                </Button>
                {candidate.source_kind !== 'meeting' ? (
                  <Button
                    size="small"
                    loading={confirmMutation.isPending}
                    onClick={() => confirmMutation.mutate({
                      candidateId: candidate.id,
                      target: candidate.target === 'personal' ? 'project' : 'personal',
                      sourceKind: candidateActionSourceKind(candidate.source_kind),
                    })}
                    className="btn-ghost !h-8"
                  >
                    改写入{candidate.target === 'personal' ? '项目' : '个人'}
                  </Button>
                ) : null}
                <Button
                  size="small"
                  loading={rejectMutation.isPending}
                  onClick={() => rejectMutation.mutate({
                    candidateId: candidate.id,
                    sourceKind: candidateActionSourceKind(candidate.source_kind),
                    meetingId: candidate.meeting_id,
                  })}
                  className="btn-ghost !h-8"
                >
                  忽略
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderHandledCandidates = () => (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">已处理候选</h2>
          <p className="m-0 mt-1 text-[12px] text-[var(--color-text-secondary)]">
            已写入或已忽略的候选会保留审计记录，不再进入待确认队列。
          </p>
        </div>
        <Tag className="!m-0">{handledCandidates.length} 条</Tag>
      </div>
      {handledCandidates.length === 0 ? (
        <Empty description="暂无已处理候选" />
      ) : (
        <div className="space-y-2">
          {handledCandidates.map((candidate) => (
            <div key={candidate.id} className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Tag color={candidateStatusColor(candidate.status)} className="!m-0">
                    {candidateStatusLabel(candidate.status)}
                  </Tag>
                  <Tag color={candidate.target === 'personal' ? 'purple' : 'blue'} className="!m-0">
                    {memoryTargetLabel(candidate.target)}
                  </Tag>
                  <Tag color={candidate.source_kind === 'meeting' ? 'orange' : 'cyan'} className="!m-0">
                    {candidate.source_kind === 'meeting' ? '会议' : '工具'}
                  </Tag>
                  <Tag color={typeColor[candidate.type] || 'default'} className="!m-0">{candidate.type}</Tag>
                </div>
                {candidate.status === 'rejected' ? (
                  <Button
                    size="small"
                    disabled={candidate.source_kind === 'meeting'}
                    loading={restoreCandidateMutation.isPending}
                    onClick={() => restoreCandidateMutation.mutate(candidate)}
                    className="btn-ghost !h-8"
                  >
                    恢复待确认
                  </Button>
                ) : null}
              </div>
              <MemoryText title={candidate.title} content={candidate.content} />
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderMemoryCollection = (
    title: string,
    color: string,
    kind: MemoryKind,
    memories: ConfirmedMemory[]
  ) => (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">{title}</h2>
        <Tag color={color} className="!m-0">{memories.length} 条</Tag>
      </div>
      {memories.length === 0 ? (
        <Empty description={`暂无${title}`} />
      ) : (
        <div className="space-y-3">
          {memories.map((memory) => (
            <div key={memory.id} className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Tag color={typeColor[memory.type] || 'default'} className="!m-0">{memory.type}</Tag>
                  <Tag color={memoryStatusColor(memory.status)} className="!m-0">{memoryStatusLabel(memory.status)}</Tag>
                  {memory.source_kind ? (
                    <Tag className="!m-0">来源：{memory.source_kind}</Tag>
                  ) : null}
                  <SourceTag title={memory.source_title} command={memory.source_command} />
                  {referencedEventsForMemory(memory).length > 0 ? (
                    <Tag color="green" className="!m-0">被引用 {referencedEventsForMemory(memory).length}</Tag>
                  ) : null}
                  <span className="text-[12px] text-[var(--color-text-tertiary)]">{formatTime(memory.created_at)}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="small"
                    icon={<TeamOutlined />}
                    disabled={kind === 'team'}
                    loading={promoteTeamMutation.isPending}
                    onClick={() => kind !== 'team' && promoteTeamMutation.mutate({ id: memory.id, kind })}
                    className="btn-ghost !h-8"
                  >
                    提升团队候选
                  </Button>
                  <Button
                    size="small"
                    icon={<EyeOutlined />}
                    onClick={() => setViewingMemory({ memory, kind })}
                    className="btn-ghost !h-8"
                  >
                    详情
                  </Button>
                </div>
              </div>
              <MemoryText title={memory.title} content={memory.content} />
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderTeamCandidates = () => (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">团队记忆候选</h2>
          <p className="m-0 mt-1 text-[12px] text-[var(--color-text-secondary)]">
            个人或项目记忆提升后，必须由负责人二次确认后才成为团队记忆。
          </p>
        </div>
        <Tag color="geekblue" className="!m-0">{teamCandidates.length} 条</Tag>
      </div>
      {teamCandidates.length === 0 ? (
        <Empty description="暂无团队记忆候选" />
      ) : (
        <div className="space-y-3">
          {teamCandidates.map((candidate) => (
            <div key={candidate.id} className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Tag color={candidateStatusColor(candidate.status)} className="!m-0">
                    {candidateStatusLabel(candidate.status)}
                  </Tag>
                  <Tag color={candidate.source_memory_type === 'personal' ? 'purple' : 'blue'} className="!m-0">
                    来源：{candidate.source_memory_type === 'personal' ? '个人记忆' : '项目记忆'}
                  </Tag>
                  <Tag color={typeColor[candidate.type] || 'default'} className="!m-0">{candidate.type}</Tag>
                  <span className="text-[12px] text-[var(--color-text-tertiary)]">{formatTime(candidate.created_at)}</span>
                </div>
                {candidate.status === 'pending' ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="small"
                      type="primary"
                      loading={handleTeamCandidateMutation.isPending}
                      onClick={() => handleTeamCandidateMutation.mutate({ candidateId: candidate.id, action: 'confirm' })}
                      className="btn-primary !h-8"
                    >
                      确认团队记忆
                    </Button>
                    <Button
                      size="small"
                      loading={handleTeamCandidateMutation.isPending}
                      onClick={() => handleTeamCandidateMutation.mutate({ candidateId: candidate.id, action: 'reject' })}
                      className="btn-ghost !h-8"
                    >
                      忽略
                    </Button>
                  </div>
                ) : null}
              </div>
              <MemoryText title={candidate.title} content={candidate.content} />
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderRetrospectives = () => (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">项目复盘候选</h2>
          <p className="m-0 mt-1 text-[12px] text-[var(--color-text-secondary)]">
            从已确认项目记忆中生成设计决策、风险、可复用经验和后续建议。
          </p>
        </div>
        <Button
          type="primary"
          loading={createRetrospectiveMutation.isPending}
          onClick={() => createRetrospectiveMutation.mutate()}
          className="btn-primary"
        >
          生成复盘候选
        </Button>
      </div>
      {retrospectives.length === 0 ? (
        <Empty description="暂无项目复盘候选" />
      ) : (
        <div className="space-y-3">
          {retrospectives.map((item) => (
            <div key={item.id} className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Tag color={candidateStatusColor(item.status)} className="!m-0">{candidateStatusLabel(item.status)}</Tag>
                  <Tag className="!m-0">决策 {item.decisions?.length || 0}</Tag>
                  <Tag className="!m-0">风险 {item.risks?.length || 0}</Tag>
                  <Tag className="!m-0">经验 {item.reusable_learnings?.length || 0}</Tag>
                  <Tag className="!m-0">建议 {item.next_project_suggestions?.length || 0}</Tag>
                  <span className="text-[12px] text-[var(--color-text-tertiary)]">{formatTime(item.created_at)}</span>
                </div>
                {item.status === 'pending' ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="small"
                      type="primary"
                      loading={handleRetrospectiveMutation.isPending}
                      onClick={() => handleRetrospectiveMutation.mutate({ retrospectiveId: item.id, action: 'confirm' })}
                      className="btn-primary !h-8"
                    >
                      确认复盘
                    </Button>
                    <Button
                      size="small"
                      loading={handleRetrospectiveMutation.isPending}
                      onClick={() => handleRetrospectiveMutation.mutate({ retrospectiveId: item.id, action: 'reject' })}
                      className="btn-ghost !h-8"
                    >
                      忽略
                    </Button>
                  </div>
                ) : null}
              </div>
              <MemoryText title={item.title} content={item.content} />
              {item.timeline_narrative ? (
                <div className="mt-3 rounded-xl bg-[var(--color-surface-elevated)] px-4 py-3">
                  <div className="mb-2 text-[12px] font-semibold text-[var(--color-text-secondary)]">项目演化摘要</div>
                  <p className="m-0 whitespace-pre-wrap text-[13px] leading-6 text-[var(--color-text-secondary)]">
                    {item.timeline_narrative}
                  </p>
                </div>
              ) : null}
              {item.timeline_events?.length ? (
                <div className="mt-3 space-y-2">
                  {item.timeline_events.slice(0, 5).map((event, index) => (
                    <div key={event.id || index} className="flex items-start justify-between gap-3 rounded-xl border border-[var(--color-border-secondary)] px-3 py-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Tag className="!m-0">{event.label || '事件'}</Tag>
                          {event.sourceType ? <Tag className="!m-0">{event.sourceType}</Tag> : null}
                        </div>
                        <div className="mt-1 text-[13px] text-[var(--color-text-secondary)]">{event.title || '记忆事件'}</div>
                      </div>
                      {event.occurredAt ? (
                        <div className="shrink-0 text-[12px] text-[var(--color-text-tertiary)]">{formatTime(event.occurredAt)}</div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderMemoryTimeline = () => (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">记忆时间线</h2>
          <p className="m-0 mt-1 text-[12px] text-[var(--color-text-secondary)]">
            按时间查看候选创建、确认、引用、归档、恢复和团队提升等事件。
          </p>
        </div>
        <Tag className="!m-0">{data.events.length} 条</Tag>
      </div>
      {data.events.length === 0 ? (
        <Empty description="暂无记忆事件" />
      ) : (
        <div className="space-y-2">
          {data.events.map((event) => (
            <div key={event.id} className="rounded-xl border border-[var(--color-border-secondary)] px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Tag className="!m-0">{eventLabel(event.event_type)}</Tag>
                    <Tag className="!m-0">{event.source_type}</Tag>
                    {event.payload?.title ? <Tag className="!m-0">{String(event.payload.title)}</Tag> : null}
                  </div>
                  <div className="mt-2 text-[13px] leading-6 text-[var(--color-text-secondary)]">
                    {event.payload?.reason ? `原因：${String(event.payload.reason)}` : '事件已记录到审计日志。'}
                  </div>
                </div>
                <div className="shrink-0 text-[12px] text-[var(--color-text-tertiary)]">{formatTime(event.created_at)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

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
          <Tag color="blue" className="!m-0">项目记忆</Tag>
          <Tag className="!m-0">候选确认后才写入</Tag>
          {project?.name ? <Tag className="!m-0">{project.name}</Tag> : null}
          <Tag className="!m-0">项目ID：{projectId}</Tag>
          <Tag className="!m-0">来源：工具 / 会议 / 对话 / 文档</Tag>
        </div>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="m-0 text-[26px] font-semibold text-[var(--color-text)]">记忆管理</h1>
            <p className="m-0 mt-2 max-w-3xl text-[13px] leading-6 text-[var(--color-text-secondary)]">
              查看候选记忆、已确认个人/项目记忆、团队候选、关系和复盘候选。所有长期沉淀都需要确认后写入。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button icon={<PlusOutlined />} type="primary" onClick={openManualMemoryModal} className="btn-primary">
              新增知识
            </Button>
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(`/projects/${projectId}`)} className="btn-ghost">
              返回项目
            </Button>
          </div>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          {[
            ['待确认候选', pendingCandidates.length, <ClockCircleOutlined />],
            ['项目记忆', data.summary.projectMemories, <DatabaseOutlined />],
            ['个人记忆', data.summary.personalMemories, <CheckCircleOutlined />],
            ['团队记忆', data.teamMemories.length, <TeamOutlined />],
          ].map(([label, count, icon]) => (
            <div key={label as string} className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-4 py-3">
              <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--color-text-secondary)]">
                {icon as React.ReactNode}
                {label as string}
              </div>
              <div className="mt-1 text-[24px] font-semibold text-[var(--color-text)]">{count as number}</div>
            </div>
          ))}
        </div>
      </section>

      {memoriesError ? (
        <Alert
          type="error"
          showIcon
          message="记忆数据加载失败"
          description={(memoriesError as any)?.response?.data?.error || (memoriesError as Error).message || '请确认后端服务已重启并连接到正确数据库。'}
        />
      ) : null}

      <section className="surface-panel p-4">
        <div className="flex flex-col gap-3 lg:flex-row">
          <Select
            value={target}
            options={targetOptions}
            onChange={setTarget}
            className="w-full lg:w-44"
          />
          <Select
            value={source}
            options={sourceOptions}
            onChange={setSource}
            className="w-full lg:w-44"
          />
          <Select
            value={status}
            options={statusOptions}
            onChange={setStatus}
            className="w-full lg:w-44"
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onPressEnter={submitSearch}
            prefix={<SearchOutlined />}
            placeholder="搜索标题、内容或类型"
            className="flex-1"
            allowClear
          />
          <Button type="primary" onClick={submitSearch} className="btn-primary">
            搜索
          </Button>
        </div>
      </section>

      <section className="surface-panel p-5">
        <Tabs
          className="memory-manager-tabs"
          items={[
            {
              key: 'candidates',
              label: `候选记忆 ${pendingCandidates.length}`,
              children: (
                <div className="space-y-6">
                  {renderPendingCandidates()}
                  {renderHandledCandidates()}
                </div>
              ),
            },
            {
              key: 'project',
              label: `项目记忆 ${data.projectMemories.length}`,
              children: renderMemoryCollection('项目记忆', 'blue', 'project', data.projectMemories),
            },
            {
              key: 'personal',
              label: `个人记忆 ${data.personalMemories.length}`,
              children: renderMemoryCollection('个人记忆', 'purple', 'personal', data.personalMemories),
            },
            {
              key: 'team',
              label: `团队记忆 ${data.teamMemories.length}`,
              children: (
                <div className="space-y-6">
                  {renderMemoryCollection('团队记忆', 'geekblue', 'team', data.teamMemories)}
                  {renderTeamCandidates()}
                </div>
              ),
            },
            {
              key: 'timeline',
              label: `时间线 ${data.events.length}`,
              children: renderMemoryTimeline(),
            },
            {
              key: 'retrospective',
              label: `项目复盘 ${retrospectives.length}`,
              children: renderRetrospectives(),
            },
          ]}
        />
      </section>

      <Modal
        title="编辑候选记忆"
        open={Boolean(editingCandidate)}
        onCancel={() => {
          setEditingCandidate(null);
          form.resetFields();
        }}
        onOk={() => form.submit()}
        confirmLoading={updateMutation.isPending}
        okText="保存"
        cancelText="取消"
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) => updateMutation.mutate(values)}
        >
          <Form.Item name="target" label="写入归属" rules={[{ required: true, message: '请选择写入归属' }]}>
            <Select options={candidateTargetOptions} />
          </Form.Item>
          <Form.Item name="type" label="记忆类型" rules={[{ required: true, message: '请选择记忆类型' }]}>
            <Select options={memoryTypeOptions} />
          </Form.Item>
          <Form.Item name="title" label="标题" rules={[{ required: true, message: '请输入标题' }]}>
            <Input maxLength={255} />
          </Form.Item>
          <Form.Item name="content" label="内容" rules={[{ required: true, message: '请输入内容' }]}>
            <Input.TextArea rows={6} maxLength={5000} showCount />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="新增知识"
        open={manualModalOpen}
        onCancel={() => {
          setManualModalOpen(false);
          manualForm.resetFields();
        }}
        onOk={() => manualForm.submit()}
        confirmLoading={createManualMemoryMutation.isPending}
        okText="入库"
        cancelText="取消"
      >
        <Form
          form={manualForm}
          layout="vertical"
          onFinish={(values) => createManualMemoryMutation.mutate(values)}
        >
          <Form.Item name="target" label="入库范围" rules={[{ required: true, message: '请选择入库范围' }]}>
            <Select
              options={manualTargetOptions}
              onChange={(nextTarget: ManualMemoryTarget) => {
                const options = manualMemoryTypeOptions[nextTarget] || manualProjectTypeOptions;
                const currentType = manualForm.getFieldValue('type');
                if (!options.some((option) => option.value === currentType)) {
                  manualForm.setFieldValue('type', options[0]?.value);
                }
              }}
            />
          </Form.Item>
          <Form.Item name="type" label="知识类型" rules={[{ required: true, message: '请选择知识类型' }]}>
            <Select options={currentManualTypeOptions} />
          </Form.Item>
          <Form.Item name="title" label="标题" rules={[{ required: true, message: '请输入标题' }]}>
            <Input maxLength={255} />
          </Form.Item>
          <Form.Item name="content" label="内容" rules={[{ required: true, message: '请输入内容' }]}>
            <Input.TextArea rows={7} maxLength={5000} showCount />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="记忆详情"
        open={Boolean(viewingMemory)}
        onCancel={() => setViewingMemory(null)}
        footer={null}
      >
        {viewingMemory ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Tag color={typeColor[viewingMemory.memory.type] || 'default'} className="!m-0">{viewingMemory.memory.type}</Tag>
              <Tag color={memoryStatusColor(viewingMemory.memory.status)} className="!m-0">
                {memoryStatusLabel(viewingMemory.memory.status)}
              </Tag>
              <Tag className="!m-0">{viewingMemory.kind === 'personal' ? '个人记忆' : viewingMemory.kind === 'team' ? '团队记忆' : '项目记忆'}</Tag>
              <span className="text-[12px] text-[var(--color-text-tertiary)]">{formatTime(viewingMemory.memory.created_at)}</span>
            </div>
            <MemoryText title={viewingMemory.memory.title} content={viewingMemory.memory.content} />
            <div className="flex flex-wrap gap-2">
              {viewingMemory.memory.status === 'archived' || viewingMemory.memory.status === 'superseded' ? (
                <Button
                  size="small"
                  loading={updateMemoryStatusMutation.isPending}
                  onClick={() => updateMemoryStatusMutation.mutate({ ...viewingMemory, action: 'restore' })}
                  className="btn-ghost !h-8"
                >
                  恢复生效
                </Button>
              ) : (
                <Button
                  size="small"
                  loading={updateMemoryStatusMutation.isPending}
                  onClick={() => updateMemoryStatusMutation.mutate({ ...viewingMemory, action: 'archive' })}
                  className="btn-ghost !h-8"
                >
                  归档
                </Button>
              )}
            </div>
            <div className="rounded-lg border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] p-3">
              <div className="text-[12px] font-semibold text-[var(--color-text-secondary)]">来源</div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {viewingMemory.memory.source_kind ? <Tag className="!m-0">{viewingMemory.memory.source_kind}</Tag> : null}
                {viewingMemory.memory.confidence ? <Tag className="!m-0">置信度 {Number(viewingMemory.memory.confidence).toFixed(2)}</Tag> : null}
                <SourceTag title={viewingMemory.memory.source_title} command={viewingMemory.memory.source_command} />
                {viewingMemory.memory.tool_run_id ? (
                  <Button
                    size="small"
                    onClick={() => navigate(`/projects/${projectId}/tools/runs/${viewingMemory.memory.tool_run_id}`)}
                    className="btn-ghost !h-8"
                  >
                    查看工具结果
                  </Button>
                ) : null}
                {viewingMemory.memory.requirement_id ? (
                  <Button
                    size="small"
                    onClick={() => navigate(`/requirements/${viewingMemory.memory.requirement_id}`)}
                    className="btn-ghost !h-8"
                  >
                    查看需求
                  </Button>
                ) : null}
                {viewingMemory.memory.meeting_id ? (
                  <Button
                    size="small"
                    onClick={() => navigate(`/meetings/${viewingMemory.memory.meeting_id}`)}
                    className="btn-ghost !h-8"
                  >
                    查看会议
                  </Button>
                ) : null}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] p-3">
              <div className="text-[12px] font-semibold text-[var(--color-text-secondary)]">相关记忆</div>
              {relationsForMemory(viewingMemory.memory).length === 0 ? (
                <div className="mt-2 text-[13px] text-[var(--color-text-tertiary)]">暂无关联记忆</div>
              ) : (
                <div className="mt-3 space-y-2">
                  {relationsForMemory(viewingMemory.memory).map((relation) => {
                    const isSource = relation.source_memory_id === viewingMemory.memory.id;
                    const related = isSource ? relation.target_memory : relation.source_memory;
                    return (
                      <div key={relation.id} className="rounded-lg border border-[var(--color-border-secondary)] px-3 py-2">
                        <div className="mb-1 flex flex-wrap items-center gap-2">
                          <Tag className="!m-0">{isSource ? relationLabel(relation.relation_type) : `被${relationLabel(relation.relation_type)}`}</Tag>
                          <Tag color={typeColor[related?.type || ''] || 'default'} className="!m-0">{related?.type || 'memory'}</Tag>
                        </div>
                        <div className="text-[13px] font-semibold text-[var(--color-text)]">{related?.title || '未知记忆'}</div>
                        {related?.content ? (
                          <div className="mt-1 line-clamp-2 text-[12px] text-[var(--color-text-secondary)]">{related.content}</div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="rounded-lg border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] p-3">
              <div className="text-[12px] font-semibold text-[var(--color-text-secondary)]">引用记录</div>
              {referencedEventsForMemory(viewingMemory.memory).length === 0 ? (
                <div className="mt-2 text-[13px] text-[var(--color-text-tertiary)]">暂无 AI 引用记录</div>
              ) : (
                <div className="mt-3 space-y-2">
                  {referencedEventsForMemory(viewingMemory.memory).map((event) => (
                    <div key={event.id} className="flex items-center justify-between gap-3 border-b border-[var(--color-border-secondary)] pb-2 last:border-b-0 last:pb-0">
                      <div className="text-[13px] text-[var(--color-text)]">
                        {String(event.payload?.contextType || 'unknown')} · {String(event.payload?.reason || 'memory_context')}
                      </div>
                      <div className="shrink-0 text-[12px] text-[var(--color-text-tertiary)]">{formatTime(event.created_at)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="rounded-lg border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] p-3">
              <div className="text-[12px] font-semibold text-[var(--color-text-secondary)]">时间线</div>
              {eventsForMemory(viewingMemory.memory).length === 0 ? (
                <div className="mt-2 text-[13px] text-[var(--color-text-tertiary)]">暂无事件记录</div>
              ) : (
                <div className="mt-3 space-y-2">
                  {eventsForMemory(viewingMemory.memory).map((event) => (
                    <div key={event.id} className="flex items-start justify-between gap-3 border-b border-[var(--color-border-secondary)] pb-2 last:border-b-0 last:pb-0">
                      <div>
                        <div className="text-[13px] font-medium text-[var(--color-text)]">{eventLabel(event.event_type)}</div>
                        <div className="mt-1 text-[12px] text-[var(--color-text-tertiary)]">{event.source_type}</div>
                      </div>
                      <div className="shrink-0 text-[12px] text-[var(--color-text-tertiary)]">{formatTime(event.created_at)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
};

export default ProjectMemoryManager;
