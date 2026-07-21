import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Empty, Modal, Spin, Tabs, Tag } from 'antd';
import { ArrowRightOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import api from '../utils/api';
import {
  getRequirementPriorityMeta,
  getRequirementStatusMeta,
} from '../utils/requirementMeta';

type GraphPerson = {
  id: string;
  display_name: string;
  role: string;
  tags?: string[];
};

type GraphRequirement = {
  id: string;
  title: string;
  status: string;
  priority: string;
  updated_at: string;
  requester_id?: string;
  requester_name?: string;
  requester_role?: string;
  design_leader_id?: string;
  design_leader_name?: string;
  design_leader_role?: string;
  designer_id?: string;
  designer_name?: string;
  designer_role?: string;
};

type RelatedPerson = {
  id: string;
  name: string;
  role: string;
};

type ProfileRole = 'requester' | 'designer';

type ProfileBucket = {
  label: string;
  count: number;
};

type PersonProfile = {
  personId: string;
  role: ProfileRole;
  periodDays: number;
  status: 'ready' | 'refreshing' | 'insufficient_data' | 'failed';
  generatedAt: string;
  metrics: {
    taskCount: number;
    completedTaskCount: number;
    overdueTaskCount: number;
    overdueRate: number;
    averageOverdueDays: number;
    changeCount: number;
    averageChangeCount: number;
    meetingCount: number;
    deliveryCount: number;
    rejectionCount: number;
    commonTags: ProfileBucket[];
    priorityDistribution: ProfileBucket[];
  };
  summary: {
    timeStability: string;
    planStability: string;
    decisionPreference: string;
    projectPattern: string;
    collaborationTips: string[];
  };
  evidence: Array<{
    requirementId: string;
    title: string;
    reason: string;
    occurredAt: string;
  }>;
  confidence: number;
};

type PositionedNode<T> = T & {
  x: number;
  y: number;
  ring: number;
};

type Props = {
  open: boolean;
  personId: string | null;
  onClose: () => void;
  onSelectPerson: (personId: string) => void;
  onOpenRequirement: (requirementId: string) => void;
};

const roleLabels: Record<string, string> = {
  admin: '管理员',
  requester: '需求方',
  design_leader: '设计Leader',
  designer: '设计师',
};

type GraphMode = 'projects' | 'people';
type DetailTab = 'profile' | 'projects' | 'people';

const graphWidth = 1320;
const graphHeight = 1380;
const centerX = graphWidth / 2;
const centerY = graphHeight / 2;
const projectNodeRadius = 38;
const personNodeRadius = 34;

const profileRoleLabels: Record<ProfileRole, string> = {
  requester: '需求方画像',
  designer: '设计师画像',
};

function truncateText(text: string, maxLength: number) {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength)}...`;
}

function isProfileRole(role?: string | null): role is ProfileRole {
  return role === 'requester' || role === 'designer';
}

function formatPercent(value: number) {
  return `${Math.round((Number(value) || 0) * 100)}%`;
}

function formatGeneratedAt(value?: string) {
  if (!value) return '暂无';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '暂无';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getPriorityLabel(priority: string) {
  const labels: Record<string, string> = {
    low: '低',
    medium: '中',
    high: '高',
    urgent: '紧急',
  };
  return labels[priority] || priority;
}

type RoleProfilePanelProps = {
  role: ProfileRole;
  profile?: PersonProfile;
  isLoading: boolean;
  isError: boolean;
  onOpenRequirement: (requirementId: string) => void;
};

type DetailModuleIntroProps = {
  tone: 'profile' | 'projects' | 'people';
  title: string;
  description: string;
};

const moduleIntroStyles: Record<DetailModuleIntroProps['tone'], string> = {
  profile: 'border-[rgba(94,146,226,0.35)] bg-[rgba(94,146,226,0.12)]',
  projects: 'border-[rgba(160,120,232,0.35)] bg-[rgba(160,120,232,0.12)]',
  people: 'border-[rgba(90,190,160,0.35)] bg-[rgba(90,190,160,0.12)]',
};

const DetailModuleIntro: React.FC<DetailModuleIntroProps> = ({ tone, title, description }) => (
  <div className={`mb-3 rounded-2xl border px-3.5 py-3 text-[var(--color-text)] ${moduleIntroStyles[tone]}`}>
    <div className="text-[14px] font-semibold leading-none">{title}</div>
    <div className="mt-1.5 text-[12px] leading-relaxed text-[var(--color-text-secondary)]">{description}</div>
  </div>
);

const RoleProfilePanel: React.FC<RoleProfilePanelProps> = ({
  role,
  profile,
  isLoading,
  isError,
  onOpenRequirement,
}) => {
  if (isLoading) {
    return (
      <div className="mb-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3">
        <div className="mb-2 text-[14px] font-semibold text-[var(--color-text)]">{profileRoleLabels[role]}</div>
        <div className="flex h-[92px] items-center justify-center">
          <Spin size="small" />
        </div>
      </div>
    );
  }

  if (isError || !profile) {
    return (
      <div className="mb-3 rounded-2xl border border-[rgba(217,45,36,0.35)] bg-[var(--color-danger-soft)] p-3 text-[13px] text-[var(--color-danger)]">
        暂时无法加载{profileRoleLabels[role]}。
      </div>
    );
  }

  const metrics = profile.metrics;
  const summaryItems = [
    profile.summary.timeStability,
    profile.summary.planStability,
    profile.summary.decisionPreference,
    profile.summary.projectPattern,
  ].filter(Boolean);
  const keyMetrics = role === 'designer'
    ? [
      { label: '延期率', value: formatPercent(metrics.overdueRate) },
      { label: '交付', value: String(metrics.deliveryCount) },
      { label: '退回', value: String(metrics.rejectionCount) },
      { label: '会议', value: String(metrics.meetingCount) },
    ]
    : [
      { label: '延期率', value: formatPercent(metrics.overdueRate) },
      { label: '变更/任务', value: metrics.averageChangeCount.toFixed(1) },
      { label: '会议', value: String(metrics.meetingCount) },
      { label: '延期天数', value: String(metrics.averageOverdueDays) },
    ];

  return (
    <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3.5 shadow-[var(--shadow-panel-color)]">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <div className="text-[14px] font-semibold text-[var(--color-text)]">{profileRoleLabels[role]}</div>
          <div className="mt-1 text-[12px] text-[var(--color-text-secondary)]">
            近 {profile.periodDays} 天 · {metrics.taskCount} 个任务 · 可信度 {formatPercent(profile.confidence)}
          </div>
        </div>
        <div className="shrink-0 rounded-full bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text-secondary)]">
          {profile.status === 'insufficient_data' ? '样本不足' : `更新 ${formatGeneratedAt(profile.generatedAt)}`}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {keyMetrics.map((item) => (
          <div key={item.label} className="rounded-xl bg-[var(--color-surface)] px-2.5 py-2.5">
            <div className="text-[18px] font-semibold leading-none text-[var(--color-text)]">{item.value}</div>
            <div className="mt-1.5 text-[12px] text-[var(--color-text-secondary)]">{item.label}</div>
          </div>
        ))}
      </div>

      {profile.status === 'insufficient_data' && (
        <div className="mt-2 rounded-xl bg-[var(--color-surface)] px-2.5 py-2 text-[12px] leading-relaxed text-[var(--color-text-secondary)]">
          当前样本较少，只作为协作参考，不建议用于稳定判断。
        </div>
      )}

      <div className="mt-3 space-y-1.5">
        {summaryItems.slice(0, 4).map((item) => (
          <div key={item} className="rounded-xl bg-[var(--color-surface)] px-3 py-2.5 text-[13px] leading-relaxed text-[var(--color-text)]">
            {item}
          </div>
        ))}
      </div>

      {metrics.commonTags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {metrics.commonTags.slice(0, 5).map((tag) => (
            <span key={tag.label} className="rounded-full bg-[var(--color-accent-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)]">
              {tag.label} · {tag.count}
            </span>
          ))}
          {metrics.priorityDistribution.slice(0, 2).map((priority) => (
            <span key={priority.label} className="rounded-full bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text-secondary)]">
              {getPriorityLabel(priority.label)}优先级 · {priority.count}
            </span>
          ))}
        </div>
      )}

      {profile.evidence.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 text-[13px] font-semibold text-[var(--color-text-secondary)]">证据样本</div>
          <div className="max-h-[118px] space-y-1.5 overflow-y-auto pr-1">
            {profile.evidence.map((item) => (
              <button
                key={`${item.requirementId}-${item.reason}`}
                type="button"
                onClick={() => onOpenRequirement(item.requirementId)}
                className="block w-full rounded-xl bg-[var(--color-surface)] px-3 py-2.5 text-left transition hover:bg-[var(--color-surface-hover)]"
              >
                <div className="truncate text-[13px] font-semibold text-[var(--color-text)]">{item.title}</div>
                <div className="mt-1 text-[12px] text-[var(--color-text-secondary)]">{item.reason}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

function getRequirementPeople(requirement: GraphRequirement): RelatedPerson[] {
  return [
    {
      id: requirement.requester_id,
      name: requirement.requester_name,
      role: requirement.requester_role || 'requester',
    },
    {
      id: requirement.design_leader_id,
      name: requirement.design_leader_name,
      role: requirement.design_leader_role || 'design_leader',
    },
    {
      id: requirement.designer_id,
      name: requirement.designer_name,
      role: requirement.designer_role || 'designer',
    },
  ].filter((person): person is RelatedPerson => Boolean(person.id && person.name));
}

function layoutRings<T>(
  items: T[],
  nodeRadius: number,
  ringRadii: number[]
): { nodes: PositionedNode<T>[]; hiddenCount: number } {
  const minArc = nodeRadius * 2 + 18;
  const capacities = ringRadii.map((radius) => Math.max(1, Math.floor((Math.PI * 2 * radius) / minArc)));
  const maxVisible = capacities.reduce((sum, capacity) => sum + capacity, 0);
  const visibleItems = items.slice(0, maxVisible);
  const nodes: PositionedNode<T>[] = [];
  let cursor = 0;

  ringRadii.forEach((radius, ringIndex) => {
    const ringItems = visibleItems.slice(cursor, cursor + capacities[ringIndex]);
    cursor += capacities[ringIndex];

    ringItems.forEach((item, index) => {
      const angle = (Math.PI * 2 * index) / Math.max(ringItems.length, 1) - Math.PI / 2;
      nodes.push({
        ...item,
        x: centerX + Math.cos(angle) * radius,
        y: centerY + Math.sin(angle) * radius,
        ring: ringIndex + 1,
      });
    });
  });

  return {
    nodes,
    hiddenCount: Math.max(items.length - visibleItems.length, 0),
  };
}

const PersonRequirementGraph: React.FC<Props> = ({
  open,
  personId,
  onClose,
  onSelectPerson,
  onOpenRequirement,
}) => {
  const [activeMode, setActiveMode] = useState<GraphMode>('projects');
  const [activeDetailTab, setActiveDetailTab] = useState<DetailTab>('projects');
  const [hoveredProjectId, setHoveredProjectId] = useState<string | null>(null);
  const [hoveredPersonId, setHoveredPersonId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef({
    dragging: false,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });
  const [isCanvasDragging, setIsCanvasDragging] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['person-requirement-graph', personId],
    enabled: open && Boolean(personId),
    queryFn: async () => {
      const res = await api.get(`/requirements/people/${personId}/graph`);
      return res.data.data as { person: GraphPerson; requirements: GraphRequirement[] };
    },
  });
  const profileRole = isProfileRole(data?.person?.role) ? data.person.role : null;
  const profileQuery = useQuery({
    queryKey: ['person-role-profile', personId, profileRole, 180],
    enabled: open && Boolean(personId) && Boolean(profileRole),
    queryFn: async () => {
      const res = await api.get(`/requirements/people/${personId}/profile`, {
        params: { role: profileRole, periodDays: 180 },
      });
      return res.data.data as PersonProfile;
    },
    retry: false,
  });

  const graph = useMemo(() => {
    const person = data?.person;
    const requirements = data?.requirements || [];
    const relatedPeople = new Map<string, RelatedPerson>();
    const relatedPersonProjectCounts = new Map<string, number>();

    requirements.forEach((requirement) => {
      getRequirementPeople(requirement).forEach((relatedPerson) => {
        if (relatedPerson.id !== person?.id) {
          relatedPeople.set(relatedPerson.id, relatedPerson);
          relatedPersonProjectCounts.set(
            relatedPerson.id,
            (relatedPersonProjectCounts.get(relatedPerson.id) || 0) + 1
          );
        }
      });
    });

    const people = Array.from(relatedPeople.values())
      .sort((a, b) => (relatedPersonProjectCounts.get(b.id) || 0) - (relatedPersonProjectCounts.get(a.id) || 0));
    const projectLayout = layoutRings(requirements, projectNodeRadius, [228, 468]);
    const personLayout = layoutRings(people, personNodeRadius, [218, 438]);

    return {
      requirements,
      people,
      relatedPersonProjectCounts,
      projectNodes: projectLayout.nodes,
      personNodes: personLayout.nodes,
      hiddenRequirementCount: projectLayout.hiddenCount,
      hiddenPersonCount: personLayout.hiddenCount,
    };
  }, [data]);

  const centerPerson = data?.person;
  const title = centerPerson
    ? `${centerPerson.display_name} 的项目关系图谱`
    : '项目关系图谱';

  useEffect(() => {
    if (!open || !centerPerson) return;
    setActiveDetailTab(profileRole ? 'profile' : 'projects');
    setActiveMode('projects');
    setHoveredProjectId(null);
    setHoveredPersonId(null);
  }, [open, centerPerson?.id, profileRole]);

  useEffect(() => {
    if (!open || !centerPerson || !canvasRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.scrollLeft = Math.max(0, (canvas.scrollWidth - canvas.clientWidth) / 2);
      canvas.scrollTop = Math.max(0, (canvas.scrollHeight - canvas.clientHeight) / 2);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, centerPerson?.id, activeMode]);

  const handleGraphMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * graphWidth;
    const y = ((event.clientY - rect.top) / rect.height) * graphHeight;

    if (activeMode === 'projects') {
      const hoveredNode = graph.projectNodes.find((node) => {
        const dx = node.x - x;
        const dy = node.y - y;
        return Math.sqrt(dx * dx + dy * dy) <= projectNodeRadius + 8;
      });
      setHoveredProjectId(hoveredNode?.id || null);
      return;
    }

    const hoveredNode = graph.personNodes.find((node) => {
      const dx = node.x - x;
      const dy = node.y - y;
      return Math.sqrt(dx * dx + dy * dy) <= personNodeRadius + 8;
    });
    setHoveredPersonId(hoveredNode?.id || null);
  };

  const handleGraphMouseLeave = () => {
    setHoveredProjectId(null);
    setHoveredPersonId(null);
  };

  const handleDetailTabChange = (key: string) => {
    const nextTab = key as DetailTab;
    setActiveDetailTab(nextTab);
    if (nextTab === 'projects' || nextTab === 'people') {
      setActiveMode(nextTab);
      setHoveredProjectId(null);
      setHoveredPersonId(null);
    }
  };

  const handleCanvasMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('[data-graph-node="true"]')) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    dragRef.current = {
      dragging: true,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: canvas.scrollLeft,
      scrollTop: canvas.scrollTop,
    };
    setIsCanvasDragging(true);
  };

  const handleCanvasMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!dragRef.current.dragging) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    event.preventDefault();
    canvas.scrollLeft = dragRef.current.scrollLeft - (event.clientX - dragRef.current.startX);
    canvas.scrollTop = dragRef.current.scrollTop - (event.clientY - dragRef.current.startY);
  };

  const stopCanvasDrag = () => {
    dragRef.current.dragging = false;
    setIsCanvasDragging(false);
  };

  return (
    <Modal
      title={
        <div className="flex items-center gap-3">
          <div>
            <div className="text-[16px] font-semibold text-[var(--color-text)]">{title}</div>
            {centerPerson && (
              <div className="mt-0.5 text-[12px] font-medium text-[var(--color-text-secondary)]">
                {roleLabels[centerPerson.role] || centerPerson.role} · {graph.requirements.length} 个关联项目 · {graph.people.length} 位相关人员
              </div>
            )}
          </div>
        </div>
      }
      open={open}
      onCancel={onClose}
      footer={null}
      width="min(1480px, calc(100vw - 48px))"
      destroyOnClose
      className="person-graph-modal"
      bodyStyle={{ padding: 0 }}
    >
      {isLoading ? (
        <div className="flex h-[68vh] items-center justify-center bg-[var(--color-bg)]">
          <Spin />
        </div>
      ) : !centerPerson || graph.requirements.length === 0 ? (
        <div className="flex h-[68vh] items-center justify-center bg-[var(--color-bg)]">
          <Empty description="暂无关联项目" />
        </div>
      ) : (
        <div className="grid h-[72vh] max-h-[820px] min-h-[620px] grid-cols-[minmax(0,1fr)_520px] bg-[var(--color-bg)]">
          <section className="flex min-h-0 min-w-0 flex-col overflow-hidden border-r border-[var(--color-border)] bg-[var(--color-surface-muted)] p-4">
            <div className="mb-3 flex shrink-0 items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-semibold text-[var(--color-text)]">关系画布</div>
                <div className="mt-0.5 text-[12px] text-[var(--color-text-secondary)]">拖拽空白区域查看完整关系，点击节点进入详情。</div>
              </div>
              <div className="flex rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-[var(--shadow-card-color)]">
                {([
                  { key: 'projects', label: '项目' },
                  { key: 'people', label: '人员' },
                ] as Array<{ key: GraphMode; label: string }>).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActiveMode(item.key);
                      setActiveDetailTab(item.key);
                      setHoveredProjectId(null);
                      setHoveredPersonId(null);
                    }}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                      activeMode === item.key
                        ? 'bg-[var(--color-accent-fill)] text-[var(--color-accent-contrast)] shadow-[0_6px_14px_var(--color-accent-soft)]'
                        : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div
              ref={canvasRef}
              className={`person-graph-canvas-scroll relative min-h-0 flex-1 overflow-auto overscroll-contain rounded-[18px] border border-[var(--color-border)] bg-[var(--color-surface)] ${
                isCanvasDragging ? 'cursor-grabbing select-none' : 'cursor-grab'
              }`}
              onMouseDown={handleCanvasMouseDown}
              onMouseMove={handleCanvasMouseMove}
              onMouseUp={stopCanvasDrag}
              onMouseLeave={() => {
                handleGraphMouseLeave();
                stopCanvasDrag();
              }}
            >
              <div className="pointer-events-none sticky left-0 top-0 z-10 flex items-center justify-between gap-2 px-3 py-2">
                <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-glass)] px-3 py-1 text-[11px] font-semibold text-[var(--color-text-secondary)] shadow-[var(--shadow-card-color)] backdrop-blur">
                  {activeMode === 'projects' ? `展示 ${graph.projectNodes.length} 个项目节点` : `展示 ${graph.personNodes.length} 位人员节点`}
                </span>
                {(activeMode === 'projects' && graph.hiddenRequirementCount > 0) || (activeMode === 'people' && graph.hiddenPersonCount > 0) ? (
                  <span className="rounded-full border border-[rgba(255,159,10,0.35)] bg-[rgba(255,159,10,0.14)] px-3 py-1 text-[11px] font-semibold text-[var(--color-warning)] shadow-[var(--shadow-card-color)] backdrop-blur">
                    右侧列表含全部记录
                  </span>
                ) : null}
              </div>

              <svg
                viewBox={`0 0 ${graphWidth} ${graphHeight}`}
                width={graphWidth}
                height={graphHeight}
                className="block"
                role="img"
                aria-label={`${centerPerson.display_name} 的项目关系图谱`}
                onMouseMove={handleGraphMouseMove}
                onMouseLeave={handleGraphMouseLeave}
              >
                <defs>
                  <radialGradient id="graph-bg-glow" cx="50%" cy="50%" r="60%">
                    <stop offset="0%" stopColor="var(--color-surface)" stopOpacity="1" />
                    <stop offset="62%" stopColor="var(--color-surface-elevated)" stopOpacity="1" />
                    <stop offset="100%" stopColor="var(--color-surface-muted)" stopOpacity="1" />
                  </radialGradient>
                  <filter id="graph-shadow" x="-20%" y="-20%" width="140%" height="140%">
                    <feDropShadow dx="0" dy="10" stdDeviation="10" floodColor="rgba(0,0,0,0.28)" floodOpacity="0.7" />
                  </filter>
                  <filter id="graph-glow" x="-40%" y="-40%" width="180%" height="180%">
                    <feDropShadow dx="0" dy="0" stdDeviation="8" floodColor="var(--color-accent-fill)" floodOpacity="0.34" />
                    <feDropShadow dx="0" dy="14" stdDeviation="14" floodColor="rgba(0,0,0,0.32)" floodOpacity="0.5" />
                  </filter>
                  <pattern id="graph-grid" width="42" height="42" patternUnits="userSpaceOnUse">
                    <path d="M 42 0 L 0 0 0 42" fill="none" stroke="var(--color-border)" strokeWidth="1" />
                  </pattern>
                </defs>

                <rect width={graphWidth} height={graphHeight} fill="url(#graph-bg-glow)" />
                <rect width={graphWidth} height={graphHeight} fill="url(#graph-grid)" />
                <circle cx={centerX} cy={centerY} r="360" fill="none" stroke="var(--color-border-strong)" />
                <circle cx={centerX} cy={centerY} r="215" fill="none" stroke="var(--color-border-strong)" />

                {activeMode === 'projects' && graph.projectNodes.map((project) => (
                  <line
                    key={`center-project-${project.id}`}
                    x1={centerX}
                    y1={centerY}
                    x2={project.x}
                    y2={project.y}
                    stroke={hoveredProjectId === project.id ? 'var(--color-accent-fill)' : 'var(--color-border-strong)'}
                    strokeWidth={hoveredProjectId === project.id ? '2.2' : '1.1'}
                  />
                ))}

                {activeMode === 'people' && graph.personNodes.map((person) => (
                  <line
                    key={`center-person-${person.id}`}
                    x1={centerX}
                    y1={centerY}
                    x2={person.x}
                    y2={person.y}
                    stroke={hoveredPersonId === person.id ? 'var(--color-accent-fill)' : 'var(--color-border-strong)'}
                    strokeWidth={hoveredPersonId === person.id ? '2.2' : '1.1'}
                  />
                ))}

                {activeMode === 'projects' && graph.projectNodes.map((project) => {
                  const status = getRequirementStatusMeta(project.status);
                  const isHovered = hoveredProjectId === project.id;
                  return (
                    <g
                      key={project.id}
                      data-graph-node="true"
                      className="cursor-pointer"
                      onClick={() => onOpenRequirement(project.id)}
                      onMouseOver={() => setHoveredProjectId(project.id)}
                      onMouseOut={() => setHoveredProjectId(null)}
                      transform={isHovered ? `translate(${project.x} ${project.y}) scale(1.07) translate(${-project.x} ${-project.y})` : undefined}
                      style={{ transition: 'transform 160ms ease' }}
                    >
                      <circle
                        cx={project.x}
                        cy={project.y}
                        r={projectNodeRadius}
                        fill={isHovered ? 'var(--color-accent-soft)' : 'var(--color-surface-elevated)'}
                        stroke={status.color}
                        strokeWidth={isHovered ? '2.6' : '1.8'}
                        filter={isHovered ? 'url(#graph-glow)' : 'url(#graph-shadow)'}
                      />
                      <text x={project.x} y={project.y - 5} textAnchor="middle" fill="var(--color-text)" className="text-[11px] font-semibold">
                        {truncateText(project.title, 6)}
                      </text>
                      <text x={project.x} y={project.y + 13} textAnchor="middle" fill="var(--color-text-secondary)" className="text-[10px]">
                        {status.shortLabel}
                      </text>
                    </g>
                  );
                })}

                {activeMode === 'people' && graph.personNodes.map((person) => {
                  const isHovered = hoveredPersonId === person.id;
                  return (
                    <g
                      key={person.id}
                      data-graph-node="true"
                      className="cursor-pointer"
                      onClick={() => onSelectPerson(person.id)}
                      onMouseOver={() => setHoveredPersonId(person.id)}
                      onMouseOut={() => setHoveredPersonId(null)}
                      transform={isHovered ? `translate(${person.x} ${person.y}) scale(1.07) translate(${-person.x} ${-person.y})` : undefined}
                      style={{ transition: 'transform 160ms ease' }}
                    >
                      <circle
                        cx={person.x}
                        cy={person.y}
                        r={personNodeRadius}
                        fill={isHovered ? 'var(--color-accent-soft)' : 'var(--color-surface-elevated)'}
                        stroke={isHovered ? 'var(--color-accent-fill)' : 'var(--color-border-strong)'}
                        strokeWidth={isHovered ? '2.4' : '1.4'}
                        filter={isHovered ? 'url(#graph-glow)' : 'url(#graph-shadow)'}
                      />
                      <text x={person.x} y={person.y - 3} textAnchor="middle" fill="var(--color-text)" className="text-[12px] font-semibold">
                        {truncateText(person.name, 5)}
                      </text>
                      <text x={person.x} y={person.y + 14} textAnchor="middle" fill="var(--color-text-secondary)" className="text-[10px]">
                        {roleLabels[person.role] || person.role}
                      </text>
                    </g>
                  );
                })}

                <g data-graph-node="true">
                  <circle cx={centerX} cy={centerY} r="56" fill="var(--color-accent-soft)" filter="url(#graph-glow)" />
                  <circle cx={centerX} cy={centerY} r="48" fill="var(--color-accent-fill)" />
                  <text x={centerX} y={centerY - 5} textAnchor="middle" fill="var(--color-accent-contrast)" className="text-[14px] font-semibold">
                    {truncateText(centerPerson.display_name, 6)}
                  </text>
                  <text x={centerX} y={centerY + 16} textAnchor="middle" fill="var(--color-accent-contrast)" opacity="0.85" className="text-[11px]">
                    {roleLabels[centerPerson.role] || centerPerson.role}
                  </text>
                </g>
              </svg>
            </div>
          </section>

          <aside className="min-h-0 min-w-0 overflow-hidden bg-[var(--color-surface-muted)] p-4">
            <div className="mb-3 grid grid-cols-2 gap-2">
              <div className="rounded-2xl border border-[rgba(94,146,226,0.35)] bg-[rgba(94,146,226,0.12)] p-3 shadow-[var(--shadow-card-color)]">
                <div className="text-[12px] font-medium text-[var(--color-text-secondary)]">关联项目</div>
                <div className="mt-1 text-[24px] font-semibold leading-none text-[var(--color-text)]">{graph.requirements.length}</div>
              </div>
              <div className="rounded-2xl border border-[rgba(90,190,160,0.35)] bg-[rgba(90,190,160,0.12)] p-3 shadow-[var(--shadow-card-color)]">
                <div className="text-[12px] font-medium text-[var(--color-text-secondary)]">相关人员</div>
                <div className="mt-1 text-[24px] font-semibold leading-none text-[var(--color-text)]">{graph.people.length}</div>
              </div>
            </div>

            <Tabs
              activeKey={activeDetailTab}
              onChange={handleDetailTabChange}
              className="person-graph-detail-tabs"
              items={[
                ...(profileRole ? [{
                  key: 'profile',
                  label: profileRoleLabels[profileRole],
                  children: (
                    <div className="max-h-[calc(72vh-172px)] overflow-y-auto pr-1">
                      <DetailModuleIntro
                        tone="profile"
                        title={profileRoleLabels[profileRole]}
                        description="基于任务行为、会议记录和交付结果形成的角色协作画像。"
                      />
                      <RoleProfilePanel
                        role={profileRole}
                        profile={profileQuery.data}
                        isLoading={profileQuery.isLoading}
                        isError={profileQuery.isError}
                        onOpenRequirement={onOpenRequirement}
                      />
                    </div>
                  ),
                }] : []),
                {
                  key: 'projects',
                  label: '关联项目',
                  children: (
                    <div className="max-h-[calc(72vh-172px)] space-y-2 overflow-y-auto pr-1">
                      <DetailModuleIntro
                        tone="projects"
                        title="关联项目"
                        description="当前人员参与过的需求/设计任务，点击可回到任务详情。"
                      />
                      {graph.requirements.map((requirement) => {
                        const status = getRequirementStatusMeta(requirement.status);
                        const priority = getRequirementPriorityMeta(requirement.priority);
                        const isHovered = hoveredProjectId === requirement.id;
                        return (
                          <button
                            key={requirement.id}
                            type="button"
                            onClick={() => onOpenRequirement(requirement.id)}
                            onMouseEnter={() => setHoveredProjectId(requirement.id)}
                            onMouseLeave={() => setHoveredProjectId(null)}
                            className={`block w-full rounded-2xl border p-3 text-left transition ${
                              isHovered
                                ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)] shadow-[var(--shadow-card-hover-color)]'
                                : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-border-strong)] hover:shadow-[var(--shadow-card-color)]'
                            }`}
                          >
                            <div className="mb-2 flex items-start justify-between gap-2">
                              <div className="min-w-0 text-[14px] font-semibold leading-snug text-[var(--color-text)]">
                                {requirement.title}
                              </div>
                              <ArrowRightOutlined className="mt-0.5 shrink-0 text-[12px] text-[var(--color-text-tertiary)]" />
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              <Tag className="tag-pill !m-0" style={{ backgroundColor: `${status.color}22`, color: status.color, borderColor: 'transparent' }}>
                                {status.shortLabel}
                              </Tag>
                              <span className="rounded-full px-2 py-0.5 text-[12px] font-medium" style={{ backgroundColor: priority.bg, color: priority.color }}>
                                {priority.label}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ),
                },
                {
                  key: 'people',
                  label: '相关人员',
                  children: (
                    <div className="max-h-[calc(72vh-172px)] space-y-2 overflow-y-auto pr-1">
                      <DetailModuleIntro
                        tone="people"
                        title="相关人员"
                        description="按共同参与项目数排序，辅助判断协作关系强弱。"
                      />
                      {graph.people.map((person) => {
                        const isHovered = hoveredPersonId === person.id;
                        return (
                          <button
                            key={person.id}
                            type="button"
                            onClick={() => onSelectPerson(person.id)}
                            onMouseEnter={() => setHoveredPersonId(person.id)}
                            onMouseLeave={() => setHoveredPersonId(null)}
                            className={`block w-full rounded-2xl border p-3 text-left transition ${
                              isHovered
                                ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)] shadow-[var(--shadow-card-hover-color)]'
                                : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-border-strong)] hover:shadow-[var(--shadow-card-color)]'
                            }`}
                          >
                            <div className="mb-2 flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-[14px] font-semibold leading-snug text-[var(--color-text)]">{person.name}</div>
                                <div className="mt-0.5 text-[12px] text-[var(--color-text-secondary)]">{roleLabels[person.role] || person.role}</div>
                              </div>
                              <ArrowRightOutlined className="mt-0.5 shrink-0 text-[12px] text-[var(--color-text-tertiary)]" />
                            </div>
                            <div className="text-[12px] font-medium text-[var(--color-text-secondary)]">
                              共同关联 {graph.relatedPersonProjectCounts.get(person.id) || 0} 个项目
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ),
                },
              ]}
            />
          </aside>
        </div>
      )}
    </Modal>
  );
};

export default PersonRequirementGraph;
