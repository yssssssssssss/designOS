import React from 'react';
import { Alert, Button, Empty, Input, Spin, Tag, message } from 'antd';
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  FileSearchOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  StopOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ResearchExecutionStep,
  ResearchPlanStep,
  ResearchRunStatus,
  approveResearchStep,
  cancelResearchRun,
  confirmResearchPlan,
  createResearchRun,
  generateResearchPlan,
  getResearchRun,
  getResearchTimeline,
  retryResearchRun,
} from './api';

type Props = {
  projectId: string;
};

const runStatusMeta: Record<ResearchRunStatus, { label: string; color?: string }> = {
  draft: { label: '草稿' },
  plan_pending_confirmation: { label: '待确认计划', color: 'gold' },
  confirmed: { label: '已确认', color: 'blue' },
  running: { label: '执行中', color: 'processing' },
  completed: { label: '已完成', color: 'green' },
  failed: { label: '失败', color: 'red' },
  cancelled: { label: '已取消' },
};

const stepStatusMeta: Record<ResearchExecutionStep['status'], { label: string; color?: string; icon: React.ReactNode }> = {
  pending: { label: '待执行', icon: <ClockCircleOutlined /> },
  waiting_approval: { label: '待审批', color: 'gold', icon: <SafetyCertificateOutlined /> },
  running: { label: '执行中', color: 'processing', icon: <PlayCircleOutlined /> },
  completed: { label: '已完成', color: 'green', icon: <CheckCircleOutlined /> },
  failed: { label: '失败', color: 'red', icon: <CloseCircleOutlined /> },
  skipped: { label: '已跳过', icon: <StopOutlined /> },
  cancelled: { label: '已取消', icon: <StopOutlined /> },
};

const taskTypeLabel: Record<string, string> = {
  competitive_research: '竞品研究',
  user_research_planning: '用研计划',
  voc_diagnosis: 'VOC 诊断',
};

function getStoredRunId(projectId: string) {
  return window.localStorage.getItem(`designos.research.activeRun.${projectId}`);
}

function storeRunId(projectId: string, runId: string | null) {
  const key = `designos.research.activeRun.${projectId}`;
  if (runId) {
    window.localStorage.setItem(key, runId);
  } else {
    window.localStorage.removeItem(key);
  }
}

function formatDateTime(value?: string | null) {
  if (!value) return '未开始';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function getLatestSteps(steps: ResearchExecutionStep[]) {
  const latest = new Map<number, ResearchExecutionStep>();
  steps.forEach((step) => {
    const current = latest.get(step.step_no);
    if (!current || step.attempt_no > current.attempt_no) latest.set(step.step_no, step);
  });
  return latest;
}

function runStatusTag(status: ResearchRunStatus) {
  const meta = runStatusMeta[status] || { label: status };
  return <Tag color={meta.color} className="!m-0">{meta.label}</Tag>;
}

function stepStatusTag(status?: ResearchExecutionStep['status']) {
  if (!status) return <Tag className="!m-0">未生成</Tag>;
  const meta = stepStatusMeta[status];
  return (
    <Tag color={meta.color} icon={meta.icon} className="!m-0">
      {meta.label}
    </Tag>
  );
}

function isActiveStatus(status?: ResearchRunStatus) {
  return status === 'confirmed' || status === 'running';
}

function canCancel(status?: ResearchRunStatus) {
  return status && !['completed', 'cancelled'].includes(status);
}

function getErrorMessage(error: unknown, fallback: string) {
  const err = error as { response?: { data?: { error?: string } }; message?: string };
  return err.response?.data?.error || err.message || fallback;
}

const ResearchWorkbench: React.FC<Props> = ({ projectId }) => {
  const queryClient = useQueryClient();
  const [activeRunId, setActiveRunId] = React.useState<string | null>(() => getStoredRunId(projectId));
  const [input, setInput] = React.useState('');
  const [planningError, setPlanningError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setActiveRunId(getStoredRunId(projectId));
    setPlanningError(null);
  }, [projectId]);

  const detailQuery = useQuery({
    queryKey: ['research-run', activeRunId],
    queryFn: () => getResearchRun(activeRunId!),
    enabled: Boolean(activeRunId),
    refetchInterval: (query) => {
      const status = query.state.data?.run.status;
      const hasActiveStep = query.state.data?.steps.some((step) => ['pending', 'waiting_approval', 'running'].includes(step.status));
      return isActiveStatus(status) || hasActiveStep ? 2500 : false;
    },
  });

  const run = detailQuery.data?.run;
  const plan = run?.plan_snapshot;
  const task = run?.structured_task;
  const latestSteps = React.useMemo(() => getLatestSteps(detailQuery.data?.steps || []), [detailQuery.data?.steps]);

  const timelineQuery = useQuery({
    queryKey: ['research-timeline', activeRunId],
    queryFn: () => getResearchTimeline(activeRunId!),
    enabled: Boolean(activeRunId) && ['running', 'completed', 'failed'].includes(run?.status || ''),
    refetchInterval: isActiveStatus(run?.status) ? 3000 : false,
  });

  const createMutation = useMutation({
    mutationFn: async (originalInput: string) => {
      const created = await createResearchRun(projectId, originalInput);
      setActiveRunId(created.id);
      storeRunId(projectId, created.id);
      return generateResearchPlan(created.id);
    },
    onSuccess: (detail) => {
      setPlanningError(null);
      setInput('');
      queryClient.setQueryData(['research-run', detail.run.id], detail);
      message.success('研究计划已生成，等待确认');
    },
    onError: (error) => {
      setPlanningError(getErrorMessage(error, '生成研究计划失败'));
      if (activeRunId) queryClient.invalidateQueries({ queryKey: ['research-run', activeRunId] });
    },
  });

  const confirmMutation = useMutation({
    mutationFn: () => confirmResearchPlan(run!.id, run!.plan_version),
    onSuccess: (detail) => {
      queryClient.setQueryData(['research-run', detail.run.id], detail);
      queryClient.invalidateQueries({ queryKey: ['research-timeline', detail.run.id] });
      message.success('研究计划已确认，开始执行');
    },
    onError: (error) => message.error(getErrorMessage(error, '确认研究计划失败')),
  });

  const cancelMutation = useMutation({
    mutationFn: () => cancelResearchRun(run!.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['research-run', activeRunId] });
      message.success('研究任务已取消');
    },
    onError: (error) => message.error(getErrorMessage(error, '取消研究任务失败')),
  });

  const retryMutation = useMutation({
    mutationFn: () => retryResearchRun(run!.id),
    onSuccess: (detail) => {
      queryClient.setQueryData(['research-run', detail.run.id], detail);
      message.success('已重新发起失败步骤');
    },
    onError: (error) => message.error(getErrorMessage(error, '重试研究任务失败')),
  });

  const approveMutation = useMutation({
    mutationFn: (stepId: string) => approveResearchStep(run!.id, stepId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['research-run', activeRunId] });
      queryClient.invalidateQueries({ queryKey: ['research-timeline', activeRunId] });
      message.success('步骤已审批');
    },
    onError: (error) => message.error(getErrorMessage(error, '审批步骤失败')),
  });

  const startResearch = () => {
    const originalInput = input.trim();
    if (!originalInput) {
      message.warning('请输入研究任务');
      return;
    }
    createMutation.mutate(originalInput);
  };

  const clearActiveRun = () => {
    setActiveRunId(null);
    setPlanningError(null);
    storeRunId(projectId, null);
  };

  return (
    <section className="surface-panel p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="m-0 flex items-center gap-2 text-[16px] font-semibold text-[var(--color-text)]">
            <FileSearchOutlined />
            用研 AI 工作台
          </h2>
          <p className="m-0 mt-0.5 text-[12px] text-[var(--color-text-secondary)]">
            输入研究任务后先生成计划，确认后才会执行 Skill 或 Tool。
          </p>
        </div>
        <div className="flex items-center gap-2">
          {run ? runStatusTag(run.status) : null}
          {activeRunId ? (
            <Button size="small" className="btn-ghost !h-8" onClick={clearActiveRun}>
              新任务
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_170px]">
        <Input.TextArea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          autoSize={{ minRows: 3, maxRows: 6 }}
          placeholder="例如：为京东商详页改版制定一轮用研计划，覆盖目标用户、关键问题、竞品参考和可执行步骤"
          disabled={createMutation.isPending}
        />
        <Button
          type="primary"
          icon={<PlayCircleOutlined />}
          className="btn-primary !h-auto min-h-[96px] !rounded-xl"
          loading={createMutation.isPending}
          onClick={startResearch}
        >
          生成计划
        </Button>
      </div>

      {planningError ? (
        <Alert
          type="warning"
          showIcon
          className="mt-3"
          message="计划生成未完成"
          description={planningError}
        />
      ) : null}

      {activeRunId && detailQuery.isLoading ? (
        <div className="flex h-28 items-center justify-center">
          <Spin />
        </div>
      ) : null}

      {run && plan ? (
        <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)]">
          <div className="space-y-3">
            <div className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Tag className="!m-0">{taskTypeLabel[plan.task_type] || plan.task_type}</Tag>
                <Tag className="!m-0">v{plan.plan_version}</Tag>
                <Tag color={plan.outcome === 'execution_required' ? 'blue' : 'green'} className="!m-0">
                  {plan.outcome === 'execution_required' ? '需要执行' : '无需执行'}
                </Tag>
              </div>
              <div className="text-[13px] font-semibold text-[var(--color-text)]">{task?.research_goal || run.original_input}</div>
              <p className="m-0 mt-2 text-[12px] leading-5 text-[var(--color-text-secondary)]">{plan.plan_summary}</p>
              {task?.target_users ? (
                <p className="m-0 mt-2 text-[12px] text-[var(--color-text-secondary)]">目标用户：{task.target_users}</p>
              ) : null}
            </div>

            <div className="space-y-2">
              {plan.steps.length === 0 ? (
                <Empty description="该计划无需执行步骤" />
              ) : (
                plan.steps.map((step: ResearchPlanStep) => {
                  const latest = latestSteps.get(step.step_no);
                  return (
                    <div key={step.step_no} className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface)] px-3 py-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[12px] font-semibold text-[var(--color-text-tertiary)]">#{step.step_no}</span>
                            <span className="text-[13px] font-semibold text-[var(--color-text)]">{step.purpose}</span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--color-text-secondary)]">
                            <span>{step.actor_type === 'tool' ? 'Tool' : 'Skill'} · {step.actor_id}</span>
                            <span>风险：{step.risk}</span>
                            <span>开始：{formatDateTime(latest?.started_at)}</span>
                            {latest?.attempt_no ? <span>attempt {latest.attempt_no}</span> : null}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {stepStatusTag(latest?.status)}
                          {latest?.status === 'waiting_approval' ? (
                            <Button
                              size="small"
                              className="btn-outline-accent !h-8"
                              loading={approveMutation.isPending}
                              onClick={() => approveMutation.mutate(latest.id)}
                            >
                              审批
                            </Button>
                          ) : null}
                        </div>
                      </div>
                      <p className="m-0 mt-2 text-[12px] leading-5 text-[var(--color-text-secondary)]">{step.rationale}</p>
                      {step.degradation_notice ? (
                        <Alert type="info" showIcon className="mt-2" message={step.degradation_notice} />
                      ) : null}
                      {latest?.error ? (
                        <Alert type="error" showIcon className="mt-2" message={latest.error} />
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <aside className="space-y-3">
            <div className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] p-3">
              <div className="mb-2 text-[13px] font-semibold text-[var(--color-text)]">执行控制</div>
              <div className="flex flex-wrap gap-2">
                {run.status === 'plan_pending_confirmation' ? (
                  <Button
                    type="primary"
                    icon={<CheckCircleOutlined />}
                    className="btn-primary !h-8"
                    loading={confirmMutation.isPending}
                    onClick={() => confirmMutation.mutate()}
                  >
                    确认执行
                  </Button>
                ) : null}
                {run.status === 'failed' ? (
                  <Button
                    icon={<ReloadOutlined />}
                    className="btn-outline-accent !h-8"
                    loading={retryMutation.isPending}
                    onClick={() => retryMutation.mutate()}
                  >
                    重试失败步骤
                  </Button>
                ) : null}
                {canCancel(run.status) ? (
                  <Button
                    danger
                    icon={<StopOutlined />}
                    className="btn-danger-ghost !h-8"
                    loading={cancelMutation.isPending}
                    onClick={() => cancelMutation.mutate()}
                  >
                    取消
                  </Button>
                ) : null}
              </div>
              {run.orchestration_error ? (
                <Alert type="error" showIcon className="mt-3" message={run.orchestration_error} />
              ) : null}
            </div>

            <div className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] p-3">
              <div className="mb-2 text-[13px] font-semibold text-[var(--color-text)]">决策状态</div>
              <div className="space-y-2">
                {(detailQuery.data?.decisions || []).map((decision) => (
                  <div key={decision.node_key} className="rounded-lg bg-[var(--color-surface)] px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-[var(--color-text)]">{decision.node_key}</span>
                      <Tag className="!m-0">{decision.final_state}</Tag>
                    </div>
                    <p className="m-0 mt-1 text-[12px] leading-5 text-[var(--color-text-secondary)]">{decision.reason}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] p-3">
              <div className="mb-2 text-[13px] font-semibold text-[var(--color-text)]">报告来源</div>
              {timelineQuery.isLoading ? (
                <Spin size="small" />
              ) : timelineQuery.data?.sources?.length ? (
                <div className="space-y-2">
                  {timelineQuery.data.sources.map((source, index) => (
                    <div key={`${source.source?.id || index}`} className="rounded-lg bg-[var(--color-surface)] px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Tag color={source.citationStatus === 'cited' ? 'green' : 'default'} className="!m-0">
                          {source.citationStatus === 'cited' ? '已引用' : source.citationStatus}
                        </Tag>
                        <span className="text-[12px] font-semibold text-[var(--color-text)]">
                          {source.source?.title || source.source?.uri || '无真实来源'}
                        </span>
                      </div>
                      {source.reason ? <p className="m-0 mt-1 text-[12px] text-[var(--color-text-secondary)]">{source.reason}</p> : null}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[12px] text-[var(--color-text-secondary)]">暂无来源记录。</div>
              )}
            </div>
          </aside>
        </div>
      ) : activeRunId && !detailQuery.isLoading ? (
        <div className="mt-3 rounded-xl border border-dashed border-[var(--color-border-strong)] px-3 py-4 text-[12px] text-[var(--color-text-secondary)]">
          当前研究任务尚未生成可确认计划。
        </div>
      ) : null}

      {run?.report_snapshot ? (
        <div className="mt-4 rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-[15px] font-semibold text-[var(--color-text)]">{run.report_snapshot.title}</h3>
            <Tag color="green" className="!m-0">报告已生成</Tag>
          </div>
          <p className="m-0 whitespace-pre-wrap text-[13px] leading-6 text-[var(--color-text-secondary)]">
            {run.report_snapshot.method_summary || '暂无方法摘要。'}
          </p>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            {run.report_snapshot.findings.map((finding, index) => (
              <div key={`${finding.source_provenance}-${index}`} className="rounded-xl bg-[var(--color-surface)] px-3 py-3">
                <Tag className="!m-0 mb-2">{finding.source_provenance}</Tag>
                <p className="m-0 whitespace-pre-wrap text-[13px] leading-6 text-[var(--color-text)]">{finding.statement}</p>
                {finding.source_refs.length ? (
                  <div className="mt-2 text-[11px] text-[var(--color-text-tertiary)]">
                    来源：{finding.source_refs.map((source) => source.title || source.uri || source.citation_status).join('、')}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          {run.report_snapshot.deliverables.length ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {run.report_snapshot.deliverables.map((item) => (
                <Tag key={`${item.name}-${item.format || ''}`} className="!m-0">
                  {item.name}{item.format ? ` · ${item.format}` : ''}
                </Tag>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {!activeRunId ? (
        <div className="mt-3 rounded-xl border border-dashed border-[var(--color-border-strong)] px-3 py-4 text-[12px] text-[var(--color-text-secondary)]">
          尚未创建研究任务。计划确认前不会执行任何工具。
        </div>
      ) : null}
    </section>
  );
};

export default ResearchWorkbench;
