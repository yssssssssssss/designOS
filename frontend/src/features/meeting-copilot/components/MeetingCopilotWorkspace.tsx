import React, { useState } from 'react';
import { Button, DatePicker, Drawer, Empty, Form, Input, Modal, Select, Space, Tag, message } from 'antd';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import {
  CheckCircleOutlined,
  CloseOutlined,
  EditOutlined,
  FileDoneOutlined,
  ReadOutlined,
  ReloadOutlined,
  SettingOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import DesktopRealtimeAsrPanel from './DesktopRealtimeAsrPanel';
import RealtimeAsrPanel from './RealtimeAsrPanel';
import TranscriptPanel from './TranscriptPanel';
import { hasDesignosDesktopCapture } from '../desktop';
import { fetchMeetingBriefing, fetchRelationCandidates } from '../api';
import { AnalysisStatus, useMeetingCopilotSession } from '../hooks/useMeetingCopilotSession';
import { useMeetingCountdown } from '../hooks/useMeetingCountdown';
import {
  Meeting,
  MeetingGoal,
  MeetingSummary,
  MemoryUpdateCandidate,
  OutcomeMetadata,
  SemanticEvent,
  SuggestionCard,
  TranscriptUtterance,
} from '../types';

type InsightItem = {
  id: string;
  summary: string;
  owner?: string;
  deadline?: string;
  status?: string;
};

type IntelligenceDetail =
  | { kind: 'suggestion'; id: string }
  | { kind: 'insight'; title: string; item: InsightItem; mode?: 'action' };

type QuadrantEntry = {
  id: string;
  title?: string;
  summary: string;
  createdAt?: string;
  status?: string;
  score?: number;
  tags?: string[];
  tone?: 'suggestion' | 'decision' | 'action' | 'risk';
};

export type MeetingCopilotWorkspaceProps = {
  projectId?: string;
  requirementId?: string;
  meetingId?: string;
  meeting?: Meeting | null;
  goal?: MeetingGoal | null;
  readOnly?: boolean;
  permissions?: {
    canEdit?: boolean;
    canUseRealtimeAsr?: boolean;
    canManageMemory?: boolean;
  };
  onOpenSettings?: () => void;
  onReset?: () => void;
};

function getMeetingStatus(status?: Meeting['status']) {
  const labels: Record<Meeting['status'], string> = {
    draft: '未开始',
    running: '进行中',
    paused: '已暂停',
    ended: '已结束',
    summarized: '已总结',
    archived: '已归档',
  };
  return status ? labels[status] : '未创建';
}

function getSummaryItems(summary: MeetingSummary | null) {
  if (!summary) return [];
  return [
    ['决策', summary.content.decisions.map((item) => item.summary)],
    ['行动项', summary.content.actionItems.map((item) => item.summary)],
    ['风险', summary.content.risks.map((item) => item.summary)],
    ['待确认', summary.content.openQuestions.map((item) => item.summary)],
  ] as const;
}

function MiniEmpty({ text }: { text: string }) {
  return (
    <div className="meeting-empty-state rounded-lg px-3 py-2 text-[13px]">
      {text}
    </div>
  );
}

function SummaryContent({ summary }: { summary: MeetingSummary | null }) {
  const summaryItems = getSummaryItems(summary);

  if (!summary) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无总结" />;
  }

  return (
    <div className="space-y-4">
      {summary.content.summaryText && (
        <section className="meeting-detail-callout rounded-xl px-3 py-3 text-[13px] leading-6 text-[var(--color-text)]">
          {summary.content.summaryText}
        </section>
      )}
      {summaryItems.map(([title, items]) => (
        <section key={title}>
          <div className="mb-2 flex items-center justify-between text-[13px] font-semibold text-[var(--color-text)]">
            <span>{title}</span>
            <Tag className="tag-pill !m-0">{items.length}</Tag>
          </div>
          {items.length === 0 ? (
            <div className="rounded-xl bg-[var(--color-surface-muted)] px-3 py-2 text-[13px] text-[var(--color-text-tertiary)]">
              无
            </div>
          ) : (
            <ul className="m-0 list-disc space-y-1 pl-4 text-[13px] leading-6 text-[var(--color-text-secondary)]">
              {items.map((item) => <li key={item}>{item}</li>)}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

type ConfirmRelation = {
  kind: 'continuation' | 'supplement' | 'revision' | 'replacement' | 'withdrawal' | 'unresolved' | 'needs_confirm';
  targetProjectMemoryId?: string;
};

const RELATION_KIND_OPTIONS: Array<{ value: ConfirmRelation['kind']; label: string; requiresTarget: boolean; hint: string }> = [
  { value: 'continuation', label: '延续', requiresTarget: true, hint: '沿用旧记忆，不改变其状态' },
  { value: 'supplement', label: '补充', requiresTarget: true, hint: '为旧记忆补细节，不改状态' },
  { value: 'revision', label: '修订', requiresTarget: true, hint: '修订旧记忆，标记为 updates' },
  { value: 'replacement', label: '替换', requiresTarget: true, hint: '取代旧记忆，旧记忆置为 superseded' },
  { value: 'withdrawal', label: '撤回', requiresTarget: true, hint: '撤回旧结论、无新结论，旧记忆置为 archived' },
  { value: 'unresolved', label: '未解决', requiresTarget: false, hint: '仅标注，不写关系、不改旧记忆' },
  { value: 'needs_confirm', label: '待确认', requiresTarget: false, hint: '仅标注，不写关系、不改旧记忆' },
];

function formatCountdown(ms: number) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

type EditMemoryPayload = { title?: string; content?: string; outcomeMetadata?: OutcomeMetadata };

function MemoryUpdatePanel({
  memoryUpdates,
  meetingId,
  readOnly,
  canManageMemory,
  updatingMemoryId,
  onConfirm,
  onReject,
  onEdit,
  onExecutionChange,
}: {
  memoryUpdates: MemoryUpdateCandidate[];
  meetingId?: string;
  readOnly?: boolean;
  canManageMemory: boolean;
  updatingMemoryId?: string | null;
  onConfirm: (update: MemoryUpdateCandidate, relation?: ConfirmRelation) => void;
  onReject: (update: MemoryUpdateCandidate) => void;
  onEdit: (update: MemoryUpdateCandidate, payload: EditMemoryPayload) => void;
  onExecutionChange: (
    update: MemoryUpdateCandidate,
    payload: { executionStatus: 'open' | 'done' | 'cancelled'; resolution?: string }
  ) => void;
}) {
  const [editing, setEditing] = useState<MemoryUpdateCandidate | null>(null);
  const [confirming, setConfirming] = useState<MemoryUpdateCandidate | null>(null);
  const [relationKind, setRelationKind] = useState<ConfirmRelation['kind'] | null>(null);
  const [relationTargetId, setRelationTargetId] = useState<string | undefined>();
  const [relationCandidates, setRelationCandidates] = useState<Array<{ id: string; title: string; type: string; status: string }>>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [form] = Form.useForm();

  const openEdit = (update: MemoryUpdateCandidate) => {
    setEditing(update);
    form.resetFields();
    form.setFieldsValue({
      title: update.title,
      content: update.content,
      owner: update.outcome_metadata?.owner,
      dueAt: update.outcome_metadata?.dueAt ? dayjs(update.outcome_metadata.dueAt) : null,
    });
  };

  const openConfirm = (update: MemoryUpdateCandidate) => {
    setConfirming(update);
    setRelationKind(null);
    setRelationTargetId(undefined);
    if (meetingId) {
      setLoadingCandidates(true);
      fetchRelationCandidates(meetingId)
        .then((result) => setRelationCandidates(result.candidates || []))
        .catch(() => setRelationCandidates([]))
        .finally(() => setLoadingCandidates(false));
    }
  };

  const activeKindMeta = RELATION_KIND_OPTIONS.find((option) => option.value === relationKind);

  const handleConfirmRelation = () => {
    if (!confirming) return;
    if (relationKind && activeKindMeta?.requiresTarget && !relationTargetId) {
      message.error('该关系需要选择目标记忆');
      return;
    }
    const relation: ConfirmRelation | undefined = relationKind
      ? { kind: relationKind, targetProjectMemoryId: activeKindMeta?.requiresTarget ? relationTargetId : undefined }
      : undefined;
    onConfirm(confirming, relation);
    setConfirming(null);
  };

  const handleSave = () => {
    form.validateFields().then((values) => {
      if (!editing) return;
      const outcomeMetadata: OutcomeMetadata = {};
      if (editing.type === 'action_item') {
        if (values.owner?.trim()) outcomeMetadata.owner = values.owner.trim();
        if (values.dueAt) outcomeMetadata.dueAt = (values.dueAt as Dayjs).toISOString();
      }
      onEdit(editing, {
        title: values.title?.trim() || undefined,
        content: values.content?.trim() || undefined,
        outcomeMetadata: Object.keys(outcomeMetadata).length > 0 ? outcomeMetadata : undefined,
      });
      setEditing(null);
    });
  };

  if (memoryUpdates.length === 0) {
    return <MiniEmpty text="暂无待确认记忆" />;
  }

  return (
    <div className="space-y-2">
      {memoryUpdates.map((update) => {
        const metadata = update.outcome_metadata || {};
        const executionStatus = metadata.executionStatus || 'open';
        const isActionItem = update.type === 'action_item';
        return (
          <div key={update.id} className="meeting-memory-item rounded-xl px-3 py-3">
            <div className="mb-2 flex items-start justify-between gap-2">
              <div className="min-w-0 text-[13px] font-semibold text-[var(--color-text)]">{update.title}</div>
              <Tag className="tag-pill !m-0">{update.status}</Tag>
            </div>
            <div className="text-[13px] leading-6 text-[var(--color-text-secondary)]">{update.content}</div>

            {(metadata.owner || metadata.dueAt) && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {metadata.owner && <Tag className="tag-pill !m-0">{metadata.owner}</Tag>}
                {metadata.dueAt && (
                  <Tag className="tag-pill !m-0">截止 {dayjs(metadata.dueAt).format('MM-DD HH:mm')}</Tag>
                )}
                {update.status === 'confirmed' && isActionItem && (
                  <Tag className="tag-pill !m-0">执行 {executionStatus}</Tag>
                )}
              </div>
            )}

            {update.status === 'pending' && canManageMemory && !readOnly && (
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <Button
                  size="small"
                  icon={<EditOutlined />}
                  onClick={() => openEdit(update)}
                  className="!rounded-full"
                >
                  编辑
                </Button>
                <Button
                  size="small"
                  icon={<CheckCircleOutlined />}
                  loading={updatingMemoryId === update.id}
                  onClick={() => openConfirm(update)}
                  className="!rounded-full"
                >
                  确认写入
                </Button>
                <Button
                  size="small"
                  icon={<CloseOutlined />}
                  loading={updatingMemoryId === update.id}
                  onClick={() => onReject(update)}
                  className="!rounded-full"
                >
                  拒绝
                </Button>
              </div>
            )}

            {update.status === 'confirmed' && isActionItem && canManageMemory && !readOnly && (
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <Button
                  size="small"
                  loading={updatingMemoryId === update.id}
                  disabled={executionStatus === 'done'}
                  onClick={() => onExecutionChange(update, { executionStatus: 'done' })}
                  className="!rounded-full"
                >
                  标记完成
                </Button>
                <Button
                  size="small"
                  loading={updatingMemoryId === update.id}
                  disabled={executionStatus === 'cancelled'}
                  onClick={() => onExecutionChange(update, { executionStatus: 'cancelled' })}
                  className="!rounded-full"
                >
                  取消
                </Button>
                {executionStatus !== 'open' && (
                  <Button
                    size="small"
                    loading={updatingMemoryId === update.id}
                    onClick={() => onExecutionChange(update, { executionStatus: 'open' })}
                    className="!rounded-full"
                  >
                    重新打开
                  </Button>
                )}
              </div>
            )}
          </div>
        );
      })}

      <Modal
        open={Boolean(editing)}
        onCancel={() => setEditing(null)}
        onOk={handleSave}
        title="编辑候选"
        okText="保存"
        cancelText="取消"
      >
        <Form form={form} layout="vertical">
          <Form.Item name="title" label="标题" rules={[{ max: 255 }]}>
            <Input />
          </Form.Item>
          <Form.Item name="content" label="内容">
            <Input.TextArea rows={4} />
          </Form.Item>
          {editing?.type === 'action_item' && (
            <>
              <Form.Item name="owner" label="负责人" rules={[{ max: 120 }]}>
                <Input placeholder="选填" />
              </Form.Item>
              <Form.Item name="dueAt" label="截止时间">
                <DatePicker showTime className="w-full" format="MM-DD HH:mm" placeholder="选填" />
              </Form.Item>
            </>
          )}
        </Form>
      </Modal>

      <Modal
        open={Boolean(confirming)}
        onCancel={() => setConfirming(null)}
        onOk={handleConfirmRelation}
        title="确认写入 · 选择跨会议关系"
        okText="确认写入"
        cancelText="取消"
        confirmLoading={confirming ? updatingMemoryId === confirming.id : false}
      >
        <div className="space-y-3">
          <div className="text-[13px] text-[var(--color-text-secondary)]">
            默认不写关系。仅当本次结论确实是对旧记忆的延续 / 补充 / 修订 / 替换 / 撤回时，选择对应语义并指定目标。
          </div>
          <Select
            className="w-full"
            allowClear
            placeholder="选择关系（可选，默认无关系）"
            value={relationKind ?? undefined}
            onChange={(value) => {
              setRelationKind(value ?? null);
              setRelationTargetId(undefined);
            }}
            options={RELATION_KIND_OPTIONS.map((option) => ({
              value: option.value,
              label: `${option.label} · ${option.hint}`,
            }))}
          />
          {activeKindMeta?.requiresTarget && (
            <Select
              className="w-full"
              showSearch
              optionFilterProp="label"
              placeholder="选择目标项目记忆（同一项目内）"
              loading={loadingCandidates}
              value={relationTargetId}
              onChange={(value) => setRelationTargetId(value)}
              options={relationCandidates.map((candidate) => ({
                value: candidate.id,
                label: `[${candidate.type}] ${candidate.title}`,
              }))}
            />
          )}
        </div>
      </Modal>
    </div>
  );
}

function PostMeetingPanel({
  summary,
  memoryUpdates,
  meetingId,
  readOnly,
  canManageMemory,
  updatingMemoryId,
  onConfirmMemory,
  onRejectMemory,
  onEditMemory,
  onExecutionChange,
}: {
  summary: MeetingSummary | null;
  memoryUpdates: MemoryUpdateCandidate[];
  meetingId?: string;
  readOnly?: boolean;
  canManageMemory: boolean;
  updatingMemoryId?: string | null;
  onConfirmMemory: (update: MemoryUpdateCandidate, relation?: ConfirmRelation) => void;
  onRejectMemory: (update: MemoryUpdateCandidate) => void;
  onEditMemory: (update: MemoryUpdateCandidate, payload: EditMemoryPayload) => void;
  onExecutionChange: (
    update: MemoryUpdateCandidate,
    payload: { executionStatus: 'open' | 'done' | 'cancelled'; resolution?: string }
  ) => void;
}) {
  if (!summary) return null;

  return (
    <section className="meeting-post-panel grid gap-4 rounded-2xl p-4 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.78fr)]">
      <div className="min-w-0">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">会后总结</h2>
          <Tag className="tag-pill !m-0">固定面板</Tag>
        </div>
        <SummaryContent summary={summary} />
      </div>
      <div className="min-w-0">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">记忆候选</h2>
          <Tag className="tag-pill !m-0">{memoryUpdates.length}</Tag>
        </div>
        <MemoryUpdatePanel
          memoryUpdates={memoryUpdates}
          meetingId={meetingId}
          readOnly={readOnly}
          canManageMemory={canManageMemory}
          updatingMemoryId={updatingMemoryId}
          onConfirm={onConfirmMemory}
          onReject={onRejectMemory}
          onEdit={onEditMemory}
          onExecutionChange={onExecutionChange}
        />
      </div>
    </section>
  );
}

function getSuggestionQuestion(suggestion: SuggestionCard) {
  return suggestion.suggested_question || suggestion.suggestedQuestion || '';
}

function getSuggestionEvidenceIds(suggestion: SuggestionCard) {
  return suggestion.related_evidence_ids || suggestion.relatedEvidenceIds || [];
}

function getEventUtteranceIds(event: SemanticEvent) {
  return event.utteranceIds || (event as any).utterance_ids || [];
}

function getUtteranceId(utterance: TranscriptUtterance) {
  return utterance.id;
}

function getSuggestionPriority(score: number) {
  if (score >= 8) return { label: '立即提醒', tone: 'urgent' };
  if (score >= 6) return { label: '普通提示', tone: 'normal' };
  return { label: '会后汇总', tone: 'later' };
}

function getEventTypeLabel(type: string) {
  const labels: Record<string, string> = {
    question: '问题',
    decision_candidate: '决策候选',
    confirmed_decision: '已确认决策',
    action_item: '行动项',
    risk: '风险',
    evidence_needed: '需查证',
    topic: '议题',
    milestone: '里程碑',
    progress_change: '进展变化',
  };
  return labels[type] || type;
}

function QuadrantEntryList({
  emptyText,
  entries,
  onOpenEntry,
}: {
  emptyText: string;
  entries: QuadrantEntry[];
  onOpenEntry: (entry: QuadrantEntry) => void;
}) {
  if (entries.length === 0) {
    return <MiniEmpty text={emptyText} />;
  }

  const orderedEntries = [...entries].sort((a, b) => (
    new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  ));

  return (
    <div className="space-y-2">
      {orderedEntries.map((entry) => (
        <button
          key={entry.id}
          type="button"
          onClick={() => onOpenEntry(entry)}
          className="meeting-suggestion-row w-full rounded-xl px-3 py-3 text-left transition"
        >
          <div className="mb-2 flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-[var(--color-text)]">
              <ThunderboltOutlined className="shrink-0 text-[var(--color-accent)]" />
              <span className="min-w-0 break-words">{entry.title || entry.summary}</span>
            </div>
            {entry.score !== undefined && <Tag className="tag-pill !m-0">{Number(entry.score).toFixed(1)}</Tag>}
          </div>
          <div className="line-clamp-2 text-[13px] leading-6 text-[var(--color-text-secondary)]">
            {entry.summary}
          </div>
          {(entry.status || entry.tags?.length) && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {entry.status && <Tag className="tag-pill !m-0">{entry.status}</Tag>}
              {entry.tags?.map((tag) => <Tag key={tag} className="tag-pill !m-0">{tag}</Tag>)}
            </div>
          )}
        </button>
      ))}
    </div>
  );
}

function IntelligenceQuadrant({
  title,
  count,
  tone,
  children,
}: {
  title: string;
  count: number;
  tone: 'suggestion' | 'decision' | 'action' | 'risk';
  children: React.ReactNode;
}) {
  return (
    <section className={`meeting-quadrant meeting-quadrant-${tone} flex min-w-0 flex-col rounded-xl p-3`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="m-0 text-[14px] font-semibold text-[var(--color-text)]">{title}</h3>
        <Tag className="tag-pill !m-0">{count}</Tag>
      </div>
      <div className="meeting-quadrant-scroll min-h-0 flex-1 overflow-y-auto pr-1">{children}</div>
    </section>
  );
}

function IntelligenceSidebar({
  state,
  suggestions,
  events,
  utterances,
  analysisStatus,
  updatingSuggestionId,
  readOnly,
  canEdit,
  onUpdateSuggestion,
}: {
  state: ReturnType<typeof useMeetingCopilotSession>['state'];
  suggestions: SuggestionCard[];
  events: SemanticEvent[];
  utterances: TranscriptUtterance[];
  analysisStatus: AnalysisStatus;
  updatingSuggestionId?: string | null;
  readOnly?: boolean;
  canEdit: boolean;
  onUpdateSuggestion: (suggestion: SuggestionCard, status: SuggestionCard['status']) => void;
}) {
  const [detail, setDetail] = useState<IntelligenceDetail | null>(null);
  const newestFirst = <T extends { createdAt?: string; created_at?: string }>(items: T[]) => (
    [...items].sort((a, b) => (
      new Date(b.createdAt || b.created_at || 0).getTime() - new Date(a.createdAt || a.created_at || 0).getTime()
    ))
  );
  const decisionItems = newestFirst([...(state?.confirmedDecisions || []), ...(state?.decisionCandidates || [])]);
  const actionItems = newestFirst(state?.actionItems || []);
  const riskItems = [
    ...newestFirst(state?.risks || []),
    ...newestFirst(state?.openQuestions || []).map((item) => ({ ...item, summary: `待确认：${item.summary}` })),
  ].sort((a, b) => (
    new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  ));
  const pendingSuggestionCount = suggestions.filter((item) => item.status === 'pending').length;
  const analysisLabel = {
    idle: '待输入',
    analyzing: '分析中',
    updated: '已更新',
    failed: '分析失败',
  }[analysisStatus];
  const selectedSuggestion = detail?.kind === 'suggestion'
    ? suggestions.find((item) => item.id === detail.id) || null
    : null;
  const selectedSuggestionEvidence = selectedSuggestion
    ? getSuggestionEvidenceIds(selectedSuggestion)
      .map((evidenceId) => events.find((event) => event.id === evidenceId) || evidenceId)
    : [];
  const selectedSuggestionUtterances = selectedSuggestionEvidence
    .filter((evidence): evidence is SemanticEvent => typeof evidence !== 'string')
    .flatMap((event) => getEventUtteranceIds(event))
    .map((utteranceId) => utterances.find((utterance) => getUtteranceId(utterance) === utteranceId))
    .filter((utterance): utterance is TranscriptUtterance => Boolean(utterance));
  const selectedInsight = detail?.kind === 'insight' ? detail : null;
  const suggestionEntries: QuadrantEntry[] = suggestions.map((suggestion) => {
    const priority = getSuggestionPriority(Number(suggestion.score));
    return {
      id: suggestion.id,
      title: suggestion.title,
      summary: suggestion.body,
      createdAt: suggestion.created_at,
      status: suggestion.status,
      score: Number(suggestion.score),
      tags: [priority.label, ...(getSuggestionQuestion(suggestion) ? ['待确认问题'] : [])],
      tone: 'suggestion',
    };
  });
  const decisionEntries: QuadrantEntry[] = decisionItems.map((item) => ({
    id: item.id,
    summary: item.summary,
    createdAt: item.createdAt,
    tone: 'decision',
  }));
  const actionEntries: QuadrantEntry[] = actionItems.map((item) => ({
    id: item.id,
    summary: item.summary,
    createdAt: item.createdAt,
    status: item.status,
    tags: [item.owner ? `负责人：${item.owner}` : '负责人待确认', ...(item.deadline ? [item.deadline] : [])],
    tone: 'action',
  }));
  const riskEntries: QuadrantEntry[] = riskItems.map((item) => ({
    id: item.id,
    summary: item.summary,
    createdAt: item.createdAt,
    tone: 'risk',
  }));

  return (
    <>
      <aside className="meeting-ai-panel min-w-0 p-4 xl:sticky xl:top-4">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">AI 推荐</h2>
            <div className="mt-1 text-[12px] text-[var(--color-text-tertiary)]">
              {suggestions.length} 条推荐 · {actionItems.length} 个行动项
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <Tag className={`tag-pill meeting-analysis-tag meeting-analysis-tag-${analysisStatus} !m-0`}>
              {analysisLabel}
            </Tag>
            <Tag className="tag-pill !m-0">待处理 {pendingSuggestionCount}</Tag>
          </div>
        </div>

        <div className="meeting-quadrant-grid grid gap-3 md:grid-cols-2">
          <IntelligenceQuadrant title="建议" count={suggestions.length} tone="suggestion">
            <QuadrantEntryList
              emptyText="暂无建议"
              entries={suggestionEntries}
              onOpenEntry={(entry) => setDetail({ kind: 'suggestion', id: entry.id })}
            />
          </IntelligenceQuadrant>

          <IntelligenceQuadrant title="决策" count={decisionItems.length} tone="decision">
            <QuadrantEntryList
              emptyText="暂无决策"
              entries={decisionEntries}
              onOpenEntry={(entry) => setDetail({ kind: 'insight', title: '决策', item: { id: entry.id, summary: entry.summary } })}
            />
          </IntelligenceQuadrant>

          <IntelligenceQuadrant title="行动" count={actionItems.length} tone="action">
            <QuadrantEntryList
              emptyText="暂无行动项"
              entries={actionEntries}
              onOpenEntry={(entry) => setDetail({
                kind: 'insight',
                title: '行动',
                item: {
                  id: entry.id,
                  summary: entry.summary,
                  owner: entry.tags?.find((tag) => tag.startsWith('负责人：'))?.replace('负责人：', ''),
                  deadline: entry.tags?.find((tag) => !tag.startsWith('负责人') && tag !== entry.status),
                  status: entry.status,
                },
                mode: 'action',
              })}
            />
          </IntelligenceQuadrant>

          <IntelligenceQuadrant title="风险" count={riskItems.length} tone="risk">
            <QuadrantEntryList
              emptyText="暂无风险"
              entries={riskEntries}
              onOpenEntry={(entry) => setDetail({ kind: 'insight', title: '风险', item: { id: entry.id, summary: entry.summary } })}
            />
          </IntelligenceQuadrant>
        </div>
      </aside>

      <Drawer
        title={selectedSuggestion ? '建议详情' : selectedInsight?.title || '详情'}
        width={420}
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
      >
        {selectedSuggestion && (
          <div className="space-y-4">
            <div>
              <div className="mb-2 flex items-start justify-between gap-3">
                <h3 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">{selectedSuggestion.title}</h3>
                <Tag className="tag-pill !m-0">{Number(selectedSuggestion.score).toFixed(1)}</Tag>
              </div>
              <div className="text-[13px] leading-6 text-[var(--color-text-secondary)]">{selectedSuggestion.body}</div>
            </div>
            {getSuggestionQuestion(selectedSuggestion) && (
              <div className="meeting-detail-callout rounded-xl px-3 py-2 text-[13px] leading-6 text-[var(--color-text)]">
                {getSuggestionQuestion(selectedSuggestion)}
              </div>
            )}
            {selectedSuggestionEvidence.length > 0 && (
              <div className="rounded-xl bg-[var(--color-surface-muted)] px-3 py-2">
                <div className="mb-2 text-[12px] font-semibold text-[var(--color-text)]">触发来源</div>
                <div className="space-y-2">
                  {selectedSuggestionEvidence.map((evidence) => (
                    typeof evidence === 'string' ? (
                      <Tag key={evidence} className="tag-pill !m-0">{evidence}</Tag>
                    ) : (
                      <div
                        key={evidence.id}
                        className="rounded-lg bg-[var(--color-surface)] px-3 py-2 text-[13px] leading-6 text-[var(--color-text)]"
                      >
                        <Tag className="tag-pill !m-0 !mr-2">{getEventTypeLabel(evidence.type)}</Tag>
                        {evidence.summary}
                      </div>
                    )
                  ))}
                </div>
              </div>
            )}
            {selectedSuggestionUtterances.length > 0 && (
              <div className="rounded-xl bg-[var(--color-surface-muted)] px-3 py-2">
                <div className="mb-2 text-[12px] font-semibold text-[var(--color-text)]">原文引用</div>
                <div className="space-y-2">
                  {selectedSuggestionUtterances.map((utterance) => (
                    <div
                      key={utterance.id}
                      className="rounded-lg bg-[var(--color-surface)] px-3 py-2 text-[13px] leading-6 text-[var(--color-text)]"
                    >
                      {utterance.text}
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <Tag className="tag-pill !m-0">{selectedSuggestion.status}</Tag>
              <Space size={8} wrap>
                <Button
                  icon={<CheckCircleOutlined />}
                  loading={updatingSuggestionId === selectedSuggestion.id}
                  disabled={readOnly || !canEdit}
                  onClick={() => onUpdateSuggestion(selectedSuggestion, 'accepted')}
                  className="!rounded-full"
                >
                  接受
                </Button>
                <Button
                  icon={<CloseOutlined />}
                  loading={updatingSuggestionId === selectedSuggestion.id}
                  disabled={readOnly || !canEdit}
                  onClick={() => onUpdateSuggestion(selectedSuggestion, 'dismissed')}
                  className="!rounded-full"
                >
                  拒绝
                </Button>
              </Space>
            </div>
          </div>
        )}

        {selectedInsight && (
          <div className="space-y-4">
            <div className="meeting-detail-callout rounded-xl px-3 py-3 text-[13px] leading-6 text-[var(--color-text)]">
              {selectedInsight.item.summary}
            </div>
            {selectedInsight.mode === 'action' && (
              <div className="flex flex-wrap gap-2">
                <Tag className="tag-pill !m-0">
                  {selectedInsight.item.owner ? `负责人：${selectedInsight.item.owner}` : '负责人待确认'}
                </Tag>
                {selectedInsight.item.deadline && <Tag className="tag-pill !m-0">{selectedInsight.item.deadline}</Tag>}
                {selectedInsight.item.status && <Tag className="tag-pill !m-0">{selectedInsight.item.status}</Tag>}
              </div>
            )}
          </div>
        )}
      </Drawer>
    </>
  );
}

const MeetingCopilotWorkspace: React.FC<MeetingCopilotWorkspaceProps> = ({
  projectId,
  requirementId,
  meetingId,
  meeting,
  goal,
  readOnly,
  permissions,
  onOpenSettings,
  onReset,
}) => {
  const activeMeetingId = meetingId || meeting?.id;
  const canEdit = permissions?.canEdit ?? true;
  const canUseRealtimeAsr = permissions?.canUseRealtimeAsr ?? true;
  const canManageMemory = permissions?.canManageMemory ?? true;
  const canUseDesktopAsr = hasDesignosDesktopCapture();
  const session = useMeetingCopilotSession({ meetingId: activeMeetingId, readOnly: readOnly || !canEdit });
  const [briefingOpen, setBriefingOpen] = useState(false);
  const [briefing, setBriefing] = useState<any>(null);
  const [loadingBriefing, setLoadingBriefing] = useState(false);

  const handleOpenBriefing = () => {
    if (!activeMeetingId) return;
    setBriefingOpen(true);
    setLoadingBriefing(true);
    fetchMeetingBriefing(activeMeetingId)
      .then((data) => setBriefing(data))
      .catch((err: any) => {
        message.error(err.response?.data?.error || err.message || '加载会前简报失败');
      })
      .finally(() => setLoadingBriefing(false));
  };

  // Countdown anchor: prefer the server-authoritative started_at from the snapshot; if the
  // meeting is started live in this session (ASR), fall back to a client start captured when
  // analysis first begins.
  const [liveStartedAt, setLiveStartedAt] = useState<string | null>(null);
  const handleAnalysisStarted = () => {
    session.setAnalysisStatus('analyzing');
    setLiveStartedAt((current) => current || new Date().toISOString());
  };
  const countdown = useMeetingCountdown({
    startedAt: session.startedAt || liveStartedAt,
    durationMinutes: session.durationMinutes,
  });

  return (
    <div className="meeting-lab animate-slide-up space-y-4 rounded-[24px] p-3 md:p-4">
      <header className="meeting-topbar p-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="m-0 text-[22px] font-semibold text-[var(--color-text)]">Meeting Copilot Lab</h1>
              <Tag className="tag-pill !m-0">{getMeetingStatus(meeting?.status)}</Tag>
              {readOnly && <Tag className="tag-pill !m-0">只读</Tag>}
            </div>
            <div className="mt-1 truncate text-[13px] text-[var(--color-text-secondary)]">
              {meeting?.title || goal?.title || 'AI 会议工具验证工作台'}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {projectId && <Tag className="tag-pill !m-0">项目 {projectId}</Tag>}
              {requirementId && <Tag className="tag-pill !m-0">需求已关联</Tag>}
              <Tag className="tag-pill !m-0">{session.counters.utterances} 条转写</Tag>
              <Tag className="tag-pill !m-0">{session.counters.decisions} 个决策</Tag>
              <Tag className="tag-pill !m-0">{session.counters.actions} 个行动项</Tag>
              <Tag className="tag-pill !m-0">{session.counters.risks} 个风险/待确认</Tag>
              {countdown.active && (
                <Tag
                  className="!m-0"
                  color={countdown.overtime ? 'red' : countdown.remainingMs <= 30_000 ? 'red' : countdown.remainingMs <= 5 * 60_000 ? 'orange' : 'blue'}
                >
                  {countdown.overtime
                    ? `已超时 +${formatCountdown(-countdown.remainingMs)}`
                    : countdown.remainingMs <= 30_000
                      ? `倒计时 ${Math.ceil(countdown.remainingMs / 1000)}s`
                      : `剩余 ${formatCountdown(countdown.remainingMs)}`}
                </Tag>
              )}
            </div>
          </div>

          <Space wrap>
            {onOpenSettings && (
              <Button
                icon={<SettingOutlined />}
                onClick={onOpenSettings}
                className="!h-10 !rounded-full !px-4 !font-medium"
              >
                会议设置
              </Button>
            )}
            <Button
              icon={<ReadOutlined />}
              disabled={!activeMeetingId}
              onClick={handleOpenBriefing}
              className="!h-10 !rounded-full !px-4 !font-medium"
            >
              会前简报
            </Button>
            <Button
              type="primary"
              icon={<FileDoneOutlined />}
              disabled={!activeMeetingId || !session.state || readOnly || !canEdit}
              loading={session.loadingSummary}
              onClick={session.createSummary}
              className="!h-10 !rounded-full !px-4 !font-medium"
            >
              生成总结
            </Button>
            {onReset && (
              <Button
                icon={<ReloadOutlined />}
                onClick={onReset}
                className="!h-10 !rounded-full !px-4 !font-medium"
              >
                重置
              </Button>
            )}
          </Space>
        </div>
      </header>

      <main className="grid gap-4 xl:grid-cols-[minmax(300px,0.75fr)_minmax(560px,1.25fr)]">
        <div className="min-w-0 space-y-3">
          <TranscriptPanel
            disabled={!activeMeetingId || readOnly || !canEdit}
            liveCaptionLines={session.liveCaptionLines}
            loading={session.loadingTranscript}
            utterances={session.utterances}
            hasMore={session.hasMoreTranscript}
            loadingMore={session.loadingMoreTranscript}
            onLoadMore={session.loadMoreTranscript}
            onSubmit={session.submitTranscript}
            realtimeControls={canUseRealtimeAsr ? (
              canUseDesktopAsr ? (
                <DesktopRealtimeAsrPanel
                  compact
                  meetingId={activeMeetingId}
                  onPartialResult={session.applyPartialResult}
                  onFinalResult={session.applyFinalResult}
                  onAnalysisStarted={handleAnalysisStarted}
                  onAnalysisCompleted={session.applyAnalysisResult}
                  onAnalysisFailed={session.applyAnalysisFailed}
                />
              ) : (
                <RealtimeAsrPanel
                  compact
                  meetingId={activeMeetingId}
                  onPartialResult={session.applyPartialResult}
                  onFinalResult={session.applyFinalResult}
                  onAnalysisStarted={handleAnalysisStarted}
                  onAnalysisCompleted={session.applyAnalysisResult}
                  onAnalysisFailed={session.applyAnalysisFailed}
                />
              )
            ) : null}
          />
        </div>

        <IntelligenceSidebar
          state={session.state}
          suggestions={session.suggestions}
          events={session.semanticEvents}
          utterances={session.utterances}
          analysisStatus={session.analysisStatus}
          updatingSuggestionId={session.updatingSuggestionId}
          readOnly={readOnly}
          canEdit={canEdit}
          onUpdateSuggestion={session.updateSuggestion}
        />
      </main>

      <PostMeetingPanel
        summary={session.summary}
        memoryUpdates={session.memoryUpdates}
        meetingId={activeMeetingId}
        readOnly={readOnly}
        canManageMemory={canManageMemory}
        updatingMemoryId={session.updatingMemoryId}
        onConfirmMemory={session.confirmMemoryUpdate}
        onRejectMemory={session.rejectMemoryUpdate}
        onEditMemory={session.editMemoryUpdate}
        onExecutionChange={session.updateExecutionStatus}
      />

      <Drawer
        open={briefingOpen}
        onClose={() => setBriefingOpen(false)}
        title="会前简报"
        width={520}
      >
        {loadingBriefing ? (
          <div className="py-6 text-center text-[13px] text-[var(--color-text-secondary)]">加载中…</div>
        ) : briefing ? (
          <div className="space-y-4 text-[13px] leading-6">
            <section>
              <div className="mb-2 font-semibold text-[var(--color-text)]">会议目标</div>
              <div className="text-[var(--color-text-secondary)]">{briefing.goal?.objective || '—'}</div>
              {briefing.goal?.expectedOutputs?.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-[var(--color-text-secondary)]">
                  {briefing.goal.expectedOutputs.map((item: string, index: number) => <li key={index}>{item}</li>)}
                </ul>
              )}
            </section>
            <section>
              <div className="mb-2 font-semibold text-[var(--color-text)]">未完成行动（{briefing.incompleteActions?.length || 0}）</div>
              {briefing.incompleteActions?.length ? (
                <ul className="list-disc pl-5 text-[var(--color-text-secondary)]">
                  {briefing.incompleteActions.map((item: any) => (
                    <li key={item.id}>{item.title} · {item.metadata?.owner || '缺负责人'} · {item.metadata?.dueAt || '缺截止时间'}</li>
                  ))}
                </ul>
              ) : <div className="text-[var(--color-text-tertiary)]">暂无</div>}
            </section>
            <section>
              <div className="mb-2 font-semibold text-[var(--color-text)]">未处理风险（{briefing.unresolvedRisks?.length || 0}）</div>
              {briefing.unresolvedRisks?.length ? (
                <ul className="list-disc pl-5 text-[var(--color-text-secondary)]">
                  {briefing.unresolvedRisks.map((item: any) => <li key={item.id}>{item.title}</li>)}
                </ul>
              ) : <div className="text-[var(--color-text-tertiary)]">暂无</div>}
            </section>
            <section>
              <div className="mb-2 font-semibold text-[var(--color-text)]">已确认项目记忆（{briefing.confirmedMemories?.length || 0}）</div>
              {briefing.confirmedMemories?.length ? (
                <ul className="list-disc pl-5 text-[var(--color-text-secondary)]">
                  {briefing.confirmedMemories.slice(0, 12).map((item: any) => (
                    <li key={item.id}>[{item.type}] {item.title}</li>
                  ))}
                </ul>
              ) : <div className="text-[var(--color-text-tertiary)]">暂无</div>}
            </section>
            <section>
              <div className="mb-2 font-semibold text-[var(--color-text)]">待确认候选（{briefing.pendingCandidates?.length || 0}）</div>
              {briefing.pendingCandidates?.length ? (
                <ul className="list-disc pl-5 text-[var(--color-text-secondary)]">
                  {briefing.pendingCandidates.map((item: any) => (
                    <li key={item.id}>[{item.type}] {item.title}</li>
                  ))}
                </ul>
              ) : <div className="text-[var(--color-text-tertiary)]">暂无</div>}
            </section>
            {briefing.requirementChanges?.length > 0 && (
              <section>
                <div className="mb-2 font-semibold text-[var(--color-text)]">关联需求</div>
                <ul className="list-disc pl-5 text-[var(--color-text-secondary)]">
                  {briefing.requirementChanges.map((item: any) => (
                    <li key={item.id}>{item.title} · {item.status}</li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : (
          <div className="py-6 text-center text-[13px] text-[var(--color-text-tertiary)]">暂无简报</div>
        )}
      </Drawer>
    </div>
  );
};

export default MeetingCopilotWorkspace;
