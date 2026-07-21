import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Button, Tag, Descriptions, Divider, Steps, Modal, Form, Input, Select, Tabs, Empty, Popconfirm, Spin, message } from 'antd';
import {
  ArrowLeftOutlined, PlayCircleOutlined, CheckCircleOutlined, CloseCircleOutlined,
  RobotOutlined, FileTextOutlined, DownloadOutlined, UserAddOutlined, DeleteOutlined,
  UploadOutlined, LinkOutlined, PictureOutlined, MessageOutlined, PlusOutlined,
  HistoryOutlined, BranchesOutlined, CalendarOutlined, LeftOutlined, RightOutlined,
} from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import api from '../utils/api';
import { useAuthStore } from '../store/auth';
import { waitForAiJob } from '../utils/aiJobs';
import {
  createMeeting,
  createMeetingGoal,
  fetchMeetings,
} from '../features/meeting-copilot/api';
import { MeetingListItem } from '../features/meeting-copilot/types';
import {
  getRequirementPriorityMeta,
  getRequirementStatusMeta,
  requirementStatusOptions,
} from '../utils/requirementMeta';
import PersonRequirementGraph from '../components/PersonRequirementGraph';

const changeTypeTexts: Record<string, string> = {
  scope: '范围变更',
  design: '设计变更',
  deadline: '时间变更',
  priority: '优先级变更',
  other: '其他变更',
};

const clarificationEntryStatuses = new Set([
  'draft',
  'clarifying',
  'clarified',
  'pending_review',
  'review_rejected',
]);

const changeStatusMap: Record<string, { bg: string; color: string; label: string }> = {
  pending: { bg: '#ff9f0a12', color: '#ff9f0a', label: '待处理' },
  approved: { bg: '#34c75912', color: '#34c759', label: '已合并' },
  rejected: { bg: '#ff3b3012', color: '#ff3b30', label: '已拒绝' },
};

type RequirementCalendarEventType =
  | 'requirement_created'
  | 'meeting'
  | 'chat_upload'
  | 'design_delivery'
  | 'requirement_change';

type RequirementCalendarEvent = {
  id: string;
  type: RequirementCalendarEventType | string;
  title: string;
  description: string;
  occurredAt: string;
  sourceId: string;
  sourceType: string;
  actionUrl?: string | null;
};

type CalendarDay = {
  date: Date;
  key: string;
  day: number;
  inMonth: boolean;
};

const calendarEventMeta: Record<string, { label: string; color: string; bg: string }> = {
  requirement_created: { label: '需求', color: '#2563eb', bg: 'rgba(37,99,235,0.10)' },
  meeting: { label: '会议', color: '#5e5ce6', bg: 'rgba(94,92,230,0.10)' },
  chat_upload: { label: '群聊', color: '#0f766e', bg: 'rgba(15,118,110,0.10)' },
  design_delivery: { label: '交付', color: '#16a34a', bg: 'rgba(22,163,74,0.10)' },
  requirement_change: { label: '变更', color: '#d97706', bg: 'rgba(217,119,6,0.12)' },
};

const activityActionTexts: Record<string, string> = {
  create: '创建需求',
  status_change: '变更状态',
  update_clarification: '更新澄清信息',
  generate_analysis: '生成分析报告',
  generate_full_cycle: '生成全周期文档',
  propose_change: '发起变更',
  merge_change: '合并变更',
  submit_design: '提交设计交付',
  assign_designers: '指派设计师',
  delete_requirement: '删除需求',
  restore_requirement: '恢复需求',
};

const getDocumentPreview = (document: any) => {
  if (!document) return '';
  if (typeof document === 'string') return document;
  if (typeof document.content === 'string') return document.content;
  if (typeof document.report === 'string') return document.report;
  if (document.analysisDocument) {
    return [
      '# 全周期文档',
      '',
      '> 面向设计执行阶段的资源索引文档，用于把需求分析、竞品参考和组件资源串起来。',
      '',
      '## 一、文档摘要',
      '',
      '| 项目 | 内容 |',
      '| --- | --- |',
      `| 竞品参考 | ${document.competitorReferences?.length || 0} 个 |`,
      `| 组件推荐 | ${document.designAssets?.length || 0} 个 |`,
      `| 检索关键词 | ${document.searchKeywords?.length ? document.searchKeywords.join('、') : '暂无'} |`,
      `| 生成时间 | ${document.generatedAt ? new Date(document.generatedAt).toLocaleString() : '未知'} |`,
      '',
      '## 二、使用方式',
      '',
      '1. 先阅读 **AI 分析报告**，确认目标用户、核心场景和设计重点。',
      '2. 再查看 **竞品分析**，对比可参考的页面结构、交互模式和视觉表达。',
      '3. 最后查看 **组件推荐**，选择可复用组件或素材进入设计执行。',
      '',
      '## 三、后续动作',
      '',
      '- 若资源不足，请先补充竞品库或组件库。',
      '- 若关键词不准确，请回到需求描述或标签中补充更具体的信息。',
    ].join('\n');
  }
  return JSON.stringify(document, null, 2);
};

const hasDocument = (document: any) => {
  if (!document) return false;
  if (typeof document === 'string') return document.trim().length > 0;
  return Object.keys(document).length > 0;
};

const DocumentPreview: React.FC<{ document: any }> = ({ document }) => (
  <div className="markdown-body bg-[#f5f5f7] rounded-xl p-4 overflow-auto text-[13px] leading-relaxed text-[#1d1d1f]">
    <ReactMarkdown remarkPlugins={[remarkGfm]}>{getDocumentPreview(document)}</ReactMarkdown>
  </div>
);

function toDateKey(value: string | Date) {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date: Date, delta: number) {
  return new Date(date.getFullYear(), date.getMonth() + delta, 1);
}

function buildCalendarDays(monthDate: Date): CalendarDay[] {
  const firstDay = startOfMonth(monthDate);
  const mondayOffset = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1;
  const startDate = new Date(firstDay);
  startDate.setDate(firstDay.getDate() - mondayOffset);

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(startDate);
    date.setDate(startDate.getDate() + index);
    return {
      date,
      key: toDateKey(date),
      day: date.getDate(),
      inMonth: date.getMonth() === monthDate.getMonth(),
    };
  });
}

function getLatestEventDate(events: RequirementCalendarEvent[]) {
  return events.reduce<Date | null>((latest, event) => {
    const eventDate = new Date(event.occurredAt);
    if (Number.isNaN(eventDate.getTime())) return latest;
    if (!latest || eventDate > latest) return eventDate;
    return latest;
  }, null);
}

function getCalendarEventMeta(type: string) {
  return calendarEventMeta[type] || { label: '记录', color: '#6e6e73', bg: 'rgba(0,0,0,0.06)' };
}

function formatCalendarMonth(date: Date) {
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' }).format(date);
}

function formatCalendarDay(dateKey: string) {
  const date = new Date(`${dateKey}T00:00:00`);
  if (Number.isNaN(date.getTime())) return dateKey;
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  }).format(date);
}

function formatEventTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

const calendarWeekdays = ['一', '二', '三', '四', '五', '六', '日'];

function formatMeetingCardDateTime(value?: string) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function getMeetingStatusLabel(status?: string) {
  const labels: Record<string, string> = {
    draft: '未开始',
    running: '进行中',
    paused: '已暂停',
    ended: '已结束',
    summarized: '已总结',
    archived: '已归档',
  };
  return labels[status || ''] || '未知';
}

const RequirementProcessCalendar: React.FC<{
  requirementId: string;
  navigate: ReturnType<typeof useNavigate>;
}> = ({ requirementId, navigate }) => {
  const { data: eventsResponse, isLoading } = useQuery({
    queryKey: ['requirement-calendar-events', requirementId],
    queryFn: async () => {
      const res = await api.get(`/requirements/${requirementId}/calendar-events`);
      return {
        requirementId,
        events: res.data.data as RequirementCalendarEvent[],
      };
    },
    enabled: Boolean(requirementId),
  });
  const events = eventsResponse?.requirementId === requirementId ? eventsResponse.events : [];

  const latestEventDate = React.useMemo(() => getLatestEventDate(events), [events]);
  const initialDate = latestEventDate || new Date();
  const [visibleMonth, setVisibleMonth] = React.useState(() => startOfMonth(initialDate));
  const [selectedDateKey, setSelectedDateKey] = React.useState(() => toDateKey(initialDate));
  const initialEventDateAppliedFor = React.useRef<string | null>(null);

  React.useEffect(() => {
    initialEventDateAppliedFor.current = null;
    const today = new Date();
    setVisibleMonth(startOfMonth(today));
    setSelectedDateKey(toDateKey(today));
  }, [requirementId]);

  React.useEffect(() => {
    if (!latestEventDate || initialEventDateAppliedFor.current === requirementId) return;
    const latestKey = toDateKey(latestEventDate);
    setVisibleMonth(startOfMonth(latestEventDate));
    setSelectedDateKey(latestKey);
    initialEventDateAppliedFor.current = requirementId;
  }, [latestEventDate, requirementId]);

  const eventsByDate = React.useMemo(() => {
    return events.reduce<Record<string, RequirementCalendarEvent[]>>((groups, event) => {
      const key = toDateKey(event.occurredAt);
      if (!key) return groups;
      if (!groups[key]) groups[key] = [];
      groups[key].push(event);
      return groups;
    }, {});
  }, [events]);

  const selectedEvents = React.useMemo(() => {
    return [...(eventsByDate[selectedDateKey] || [])].sort(
      (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()
    );
  }, [eventsByDate, selectedDateKey]);

  const calendarDays = React.useMemo(() => buildCalendarDays(visibleMonth), [visibleMonth]);

  const handleEventClick = (event: RequirementCalendarEvent) => {
    if (event.sourceType === 'meeting' && event.actionUrl) navigate(event.actionUrl);
  };

  return (
    <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold text-[#1d1d1f] mb-1">过程日历</h3>
          <p className="m-0 text-[12px] text-[#6e6e73]">按日期查看需求、会议、交付和变更。</p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            aria-label="上个月"
            icon={<LeftOutlined />}
            onClick={() => setVisibleMonth((current) => addMonths(current, -1))}
            className="btn-ghost !h-7 !w-7 !px-0 !text-[11px]"
          />
          <Button
            aria-label="下个月"
            icon={<RightOutlined />}
            onClick={() => setVisibleMonth((current) => addMonths(current, 1))}
            className="btn-ghost !h-7 !w-7 !px-0 !text-[11px]"
          />
        </div>
      </div>

      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="text-[13px] font-semibold text-[#1d1d1f]">{formatCalendarMonth(visibleMonth)}</div>
        <div className="flex flex-wrap justify-end gap-1">
          {Object.entries(calendarEventMeta).map(([type, meta]) => (
            <span key={type} className="inline-flex items-center gap-1 text-[10px] text-[#6e6e73]">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: meta.color }} />
              {meta.label}
            </span>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="flex h-48 items-center justify-center">
          <Spin size="small" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-[#8e8e93]">
            {calendarWeekdays.map((weekday) => (
              <div key={weekday} className="py-1">{weekday}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((day) => {
              const dayEvents = eventsByDate[day.key] || [];
              const selected = day.key === selectedDateKey;
              const isToday = day.key === toDateKey(new Date());
              return (
                <button
                  key={day.key}
                  type="button"
                  onClick={() => setSelectedDateKey(day.key)}
                  className={`min-h-[46px] rounded-xl border px-1.5 py-1.5 text-left transition ${
                    selected
                      ? 'border-[#1d1d1f] bg-[#1d1d1f] text-white'
                      : isToday
                        ? 'border-[#1d1d1f] bg-[#f5f5f7] hover:bg-[#ececf0]'
                      : dayEvents.length > 0
                        ? 'border-[rgba(94,92,230,0.22)] bg-[rgba(94,92,230,0.05)] hover:border-[rgba(94,92,230,0.35)]'
                        : 'border-transparent bg-[#f5f5f7] hover:bg-[#ececf0]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`text-[12px] font-semibold ${
                      selected ? 'text-white' : day.inMonth ? 'text-[#1d1d1f]' : 'text-[#aeaeb2]'
                    }`}>
                      {day.day}
                    </span>
                  </div>
                  {dayEvents.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-0.5">
                      {dayEvents.slice(0, 3).map((event) => {
                        const meta = getCalendarEventMeta(event.type);
                        return (
                          <span
                            key={event.id}
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: meta.color }}
                          />
                        );
                      })}
                      {dayEvents.length > 3 && (
                        <span className={`text-[9px] leading-none ${selected ? 'text-white/80' : 'text-[#6e6e73]'}`}>
                          +{dayEvents.length - 3}
                        </span>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-4 border-t border-[rgba(0,0,0,0.05)] pt-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="text-[13px] font-semibold text-[#1d1d1f]">{formatCalendarDay(selectedDateKey)}</div>
              <Tag className="tag-pill !m-0">{selectedEvents.length} 条</Tag>
            </div>
            {selectedEvents.length === 0 ? (
              <div className="rounded-xl bg-[#f5f5f7] px-3 py-4 text-center text-[12px] text-[#8e8e93]">
                当天暂无流程记录
              </div>
            ) : (
              <div className="space-y-2">
                {selectedEvents.map((event) => {
                  const meta = getCalendarEventMeta(event.type);
                  const canNavigate = event.sourceType === 'meeting' && Boolean(event.actionUrl);
                  return (
                    <button
                      key={event.id}
                      type="button"
                      disabled={!canNavigate}
                      onClick={() => handleEventClick(event)}
                      className={`w-full rounded-xl border border-transparent px-3 py-2 text-left transition ${
                        canNavigate ? 'bg-[#f5f5f7] hover:border-[rgba(0,0,0,0.10)] hover:bg-[#ececf0]' : 'bg-[#f5f5f7]'
                      }`}
                    >
                      <div className="mb-1 flex items-center gap-2">
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                          style={{ backgroundColor: meta.bg, color: meta.color }}
                        >
                          {meta.label}
                        </span>
                        <span className="text-[11px] text-[#8e8e93]">{formatEventTime(event.occurredAt)}</span>
                      </div>
                      <div className="text-[13px] font-semibold text-[#1d1d1f]">{event.title}</div>
                      {event.description && (
                        <div className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-[#6e6e73]">
                          {event.description}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

const RequirementMeetingsPanel: React.FC<{
  requirement: any;
  navigate: ReturnType<typeof useNavigate>;
}> = ({ requirement, navigate }) => {
  const queryClient = useQueryClient();
  const [selectedMeetingId, setSelectedMeetingId] = React.useState<string | null>(null);

  const { data: meetingsResponse, isLoading } = useQuery({
    queryKey: ['requirement-meetings', requirement.id],
    queryFn: () => fetchMeetings({ requirementId: requirement.id, page: 1, limit: 5 }),
    enabled: Boolean(requirement.id),
  });

  const meetings = meetingsResponse?.data || [];
  const activeMeeting = meetings.find((meeting) => meeting.id === selectedMeetingId)
    || meetings.find((meeting) => meeting.summary_id)
    || meetings[0];
  const activeMeetingId = selectedMeetingId || activeMeeting?.id || null;

  React.useEffect(() => {
    if (!selectedMeetingId && activeMeeting?.id) {
      setSelectedMeetingId(activeMeeting.id);
    }
  }, [activeMeeting?.id, selectedMeetingId]);

  const createMeetingMutation = useMutation({
    mutationFn: async () => {
      const title = `关于「${requirement.title}」的设计会议`;
      const goal = await createMeetingGoal({
        requirementId: requirement.id,
        title,
        objective: `围绕「${requirement.title}」推进设计判断、行动项和风险确认。`,
        expectedOutputs: ['决策记录', '行动项', '风险与待确认问题'],
        constraints: [],
        openQuestions: [],
        successCriteria: ['会议结束后可生成可确认的会议总结'],
      });
      return createMeeting({ goalId: goal.id, title });
    },
    onSuccess: (meeting) => {
      message.success('会议已创建');
      queryClient.invalidateQueries({ queryKey: ['requirement-meetings', requirement.id] });
      queryClient.invalidateQueries({ queryKey: ['requirement-calendar-events', requirement.id] });
      navigate(`/meetings/${meeting.id}`);
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '创建会议失败');
    },
  });

  const canShowMoreMeetings = Boolean(meetingsResponse?.meta?.total && meetingsResponse.meta.total > meetings.length);

  return (
    <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold text-[#1d1d1f] mb-1">会议与决策</h3>
          <p className="m-0 text-[12px] text-[#6e6e73]">查看关联会议沉淀的决策、行动和风险。</p>
        </div>
        <Button
          size="small"
          type="primary"
          icon={<PlusOutlined />}
          loading={createMeetingMutation.isPending}
          onClick={() => createMeetingMutation.mutate()}
          className="btn-primary !h-8 !px-3 !text-[12px]"
        >
          发起
        </Button>
      </div>

      <div className="space-y-3">
        {isLoading ? (
          <div className="flex h-24 items-center justify-center">
            <Spin size="small" />
          </div>
        ) : meetings.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="暂无关联会议"
          />
        ) : (
          <>
            <div className="space-y-2">
              {meetings.map((meeting: MeetingListItem) => {
                const active = meeting.id === activeMeetingId;
                return (
                  <button
                    key={meeting.id}
                    type="button"
                    onClick={() => setSelectedMeetingId(meeting.id)}
                    className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                      active
                        ? 'border-[#4c1d95]/30 bg-[#4c1d95]/5'
                        : 'border-[rgba(0,0,0,0.04)] bg-[#f5f5f7] hover:border-[rgba(0,0,0,0.10)]'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2 text-[15px] font-medium text-[#6e6e73]">
                        <CalendarOutlined />
                        <span>{formatMeetingCardDateTime(meeting.updated_at || meeting.created_at)}</span>
                        <Tag className="tag-pill !m-0">{getMeetingStatusLabel(meeting.status)}</Tag>
                      </div>
                      <div className="truncate text-[16px] font-semibold leading-snug text-[#1d1d1f]">{meeting.title}</div>
                      <div className="flex flex-wrap gap-2 text-[13px] text-[#6e6e73]">
                        <span>{meeting.decision_count || 0} 决策</span>
                        <span>{meeting.action_count || 0} 行动</span>
                        <span>{meeting.risk_count || 0} 风险</span>
                      </div>
                      {meeting.summary_id && <Tag className="tag-pill !m-0 !text-[11px]">已总结</Tag>}
                    </div>
                  </button>
                );
              })}
            </div>
            {canShowMoreMeetings && (
              <Button
                block
                onClick={() => navigate(`/meetings?requirementId=${requirement.id}`)}
                className="btn-ghost !h-8 !text-[12px]"
              >
                查看更多会议
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
};

type DesignerSelectOption = {
  value: string;
  label: string;
  designLeaderName?: string | null;
};

const RequirementDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { isRequester, isDesigner, isDesignLeader, isAdmin } = useAuthStore();
  const queryClient = useQueryClient();
  const [statusModal, setStatusModal] = useState(false);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [isDesignModalOpen, setIsDesignModalOpen] = useState(false);
  const [isChangeModalOpen, setIsChangeModalOpen] = useState(false);
  const [graphPersonId, setGraphPersonId] = useState<string | null>(null);
  const [designerOptions, setDesignerOptions] = useState<DesignerSelectOption[]>([]);
  const [statusForm] = Form.useForm();
  const [assignForm] = Form.useForm();
  const [designForm] = Form.useForm();
  const [commentForm] = Form.useForm();
  const [changeForm] = Form.useForm();
  const selectedAssignDesignerId = Form.useWatch('designerId', assignForm);

  const { data: requirement, isLoading } = useQuery({
    queryKey: ['requirement', id],
    queryFn: async () => { const res = await api.get(`/requirements/${id}`); return res.data.data; },
  });

  const statusMutation = useMutation({
    mutationFn: (status: string) => api.patch(`/requirements/${id}/status`, { status }),
    onSuccess: () => { message.success('状态更新成功'); setStatusModal(false); queryClient.invalidateQueries({ queryKey: ['requirement', id] }); },
    onError: (err: any) => { message.error(err.response?.data?.error || '状态更新失败'); },
  });

  const generateAnalysisMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post(`/requirements/${id}/generate-analysis`);
      const jobId = res.data.data?.job?.id;
      if (jobId) await waitForAiJob(jobId);
      return res.data.data;
    },
    onSuccess: () => {
      message.success('分析报告生成成功');
      queryClient.invalidateQueries({ queryKey: ['requirement', id] });
      queryClient.invalidateQueries({ queryKey: ['requirements'] });
      queryClient.invalidateQueries({ queryKey: ['my-requirements'] });
      queryClient.invalidateQueries({ queryKey: ['kanban'] });
    },
    onError: (err: any) => { message.error(err.response?.data?.error || '分析报告生成失败'); },
  });

  const generateFullCycleMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post(`/requirements/${id}/generate-full-cycle`);
      const jobId = res.data.data?.job?.id;
      if (jobId) await waitForAiJob(jobId);
      return res.data.data;
    },
    onSuccess: () => {
      message.success('全周期文档生成成功');
      queryClient.invalidateQueries({ queryKey: ['requirement', id] });
      queryClient.invalidateQueries({ queryKey: ['requirements'] });
      queryClient.invalidateQueries({ queryKey: ['my-requirements'] });
      queryClient.invalidateQueries({ queryKey: ['kanban'] });
    },
    onError: (err: any) => { message.error(err.response?.data?.error || '全周期文档生成失败'); },
  });

  const startClarifyMutation = useMutation({
    mutationFn: async () => {
      if (!requirement) throw new Error('需求不存在');
      if (requirement.status === 'draft') {
        await api.patch(`/requirements/${id}/status`, { status: 'clarifying' });
      }
      const sessionRes = await api.post('/chat/sessions', {
        requirementId: id,
        sessionType: 'clarification',
        title: `澄清：${requirement.title}`,
      });
      return { session: sessionRes.data.data };
    },
    onSuccess: (data) => { message.success('需求澄清已启动'); queryClient.invalidateQueries({ queryKey: ['requirement', id] }); navigate(`/chat/${id}?session=${data.session.id}`); },
    onError: (err: any) => { message.error(err.response?.data?.error || '启动需求澄清失败'); },
  });

  const assignMutation = useMutation({
    mutationFn: (data: { designerId: string }) => api.patch(`/requirements/${id}/assign`, data),
    onSuccess: () => { message.success('指派成功'); setIsAssignModalOpen(false); assignForm.resetFields(); queryClient.invalidateQueries({ queryKey: ['requirement', id] }); },
    onError: (err: any) => { message.error(err.response?.data?.error || '指派失败'); },
  });

  const submitDesignMutation = useMutation({
    mutationFn: (data: { designPreviewUrl?: string; designLink?: string }) => api.patch(`/requirements/${id}/design`, data),
    onSuccess: () => {
      message.success('设计交付已提交，等待审核');
      setIsDesignModalOpen(false);
      designForm.resetFields();
      queryClient.invalidateQueries({ queryKey: ['requirement', id] });
      queryClient.invalidateQueries({ queryKey: ['requirement-calendar-events', id] });
      queryClient.invalidateQueries({ queryKey: ['requirements'] });
      queryClient.invalidateQueries({ queryKey: ['kanban'] });
    },
    onError: (err: any) => { message.error(err.response?.data?.error || '提交设计交付失败'); },
  });

  const addCommentMutation = useMutation({
    mutationFn: (data: { content: string }) => api.post(`/requirements/${id}/comments`, data),
    onSuccess: () => {
      message.success('评论已发布');
      commentForm.resetFields();
      queryClient.invalidateQueries({ queryKey: ['requirement', id] });
    },
    onError: (err: any) => { message.error(err.response?.data?.error || '发布评论失败'); },
  });

  const addChangeMutation = useMutation({
    mutationFn: (data: { changeType: string; title: string; description: string }) => api.post(`/requirements/${id}/changes`, data),
    onSuccess: () => {
      message.success('变更已提交');
      setIsChangeModalOpen(false);
      changeForm.resetFields();
      queryClient.invalidateQueries({ queryKey: ['requirement', id] });
      queryClient.invalidateQueries({ queryKey: ['requirement-calendar-events', id] });
    },
    onError: (err: any) => { message.error(err.response?.data?.error || '提交变更失败'); },
  });

  const mergeChangeMutation = useMutation({
    mutationFn: (changeId: string) => api.patch(`/requirements/${id}/changes/${changeId}/merge`),
    onSuccess: () => {
      message.success('变更已合并');
      queryClient.invalidateQueries({ queryKey: ['requirement', id] });
      queryClient.invalidateQueries({ queryKey: ['requirement-calendar-events', id] });
    },
    onError: (err: any) => { message.error(err.response?.data?.error || '合并变更失败'); },
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/requirements/${id}`),
    onSuccess: () => {
      message.success('需求已删除');
      queryClient.invalidateQueries({ queryKey: ['requirements'] });
      queryClient.invalidateQueries({ queryKey: ['my-requirements'] });
      navigate(isRequester() ? '/my-requirements' : '/requirements');
    },
    onError: (err: any) => { message.error(err.response?.data?.error || '删除失败'); },
  });

  const searchDesigners = async (keyword: string) => {
    if (!keyword.trim()) return [];
    const res = await api.get(`/users/by-role/designer?search=${encodeURIComponent(keyword.trim())}`);
    return res.data.data.map((u: any) => ({
      value: u.id,
      label: `${u.display_name}${u.design_leader_name ? ` · ${u.design_leader_name}` : ''}`,
      designLeaderName: u.design_leader_name,
    }));
  };

  const handleAssignSubmit = (values: { designerId: string }) => { assignMutation.mutate({ designerId: values.designerId }); };
  const canDelete = () => Boolean(requirement?.capabilities?.canDelete);
  const canSubmitDesign = () => Boolean(requirement?.capabilities?.canSubmitDesign);
  const selectedAssignDesigner = designerOptions.find((item) => item.value === selectedAssignDesignerId);

  const openDesignModal = () => {
    designForm.setFieldsValue({
      designPreviewUrl: requirement?.design_preview_url,
      designLink: requirement?.design_link,
    });
    setIsDesignModalOpen(true);
  };

  const handleDesignSubmit = (values: { designPreviewUrl?: string; designLink?: string }) => {
    const designPreviewUrl = values.designPreviewUrl?.trim();
    const designLink = values.designLink?.trim();
    if (!designPreviewUrl && !designLink) {
      message.warning('请至少填写设计预览图地址或设计链接');
      return;
    }

    submitDesignMutation.mutate({
      designPreviewUrl: designPreviewUrl || undefined,
      designLink: designLink || undefined,
    });
  };

  const handleCommentSubmit = (values: { content: string }) => {
    const content = values.content?.trim();
    if (!content) return;
    addCommentMutation.mutate({ content });
  };

  const handleChangeSubmit = (values: { changeType: string; title: string; description: string }) => {
    addChangeMutation.mutate({
      changeType: values.changeType,
      title: values.title.trim(),
      description: values.description.trim(),
    });
  };

  const getAvailableActions = () => {
    const actions = [];
    if (isRequester() || isAdmin()) {
      if (requirement?.capabilities?.canStartClarify) {
        actions.push({
          label: requirement.status === 'draft' ? '开始需求澄清' : '继续需求澄清',
          value: 'start_clarify',
          icon: <PlayCircleOutlined />,
        });
      }
      if (requirement?.capabilities?.availableStatusTransitions?.includes('completed')) actions.push({ label: '验收通过', value: 'completed', icon: <CheckCircleOutlined /> });
    }
    if (isDesigner() || isDesignLeader() || isAdmin()) {
      if (requirement?.capabilities?.availableStatusTransitions?.includes('designing')) actions.push({ label: '开始设计', value: 'designing', icon: <PlayCircleOutlined /> });
    }
    if (isDesignLeader() || isAdmin()) {
      if (requirement?.capabilities?.availableStatusTransitions?.includes('pending_acceptance')) actions.push({ label: '审核通过', value: 'pending_acceptance', icon: <CheckCircleOutlined /> });
      if (requirement?.capabilities?.availableStatusTransitions?.includes('design_rejected')) actions.push({ label: '设计被打回', value: 'design_rejected', icon: <CloseCircleOutlined /> });
    }
    return actions;
  };

  const canOpenClarification = Boolean(
    requirement &&
    clarificationEntryStatuses.has(requirement.status) &&
    requirement.capabilities?.canStartClarify
  );

  const renderCompetitors = (items: any[] = []) => {
    if (items.length === 0) return <Empty description="暂无匹配竞品，请先生成全周期文档或维护竞品库" />;
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {items.map((item) => (
          <div key={item.id} className="rounded-xl border border-[rgba(0,0,0,0.04)] bg-[#f5f5f7] overflow-hidden">
            {item.image_url && <img src={item.image_url} alt={item.name} className="h-32 w-full object-cover" />}
            <div className="p-4">
              <div className="flex items-center justify-between gap-2 mb-1">
                <h4 className="font-semibold text-[14px] text-[#1d1d1f]">{item.name}</h4>
                {item.platform && <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-white text-[#6e6e73]">{item.platform}</span>}
              </div>
              <p className="text-[12px] text-[#6e6e73] leading-relaxed mb-2">{item.description || '暂无描述'}</p>
              <div className="flex flex-wrap gap-1">
                {item.tags?.map((tag: string) => <span key={tag} className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-white text-[#6e6e73]">{tag}</span>)}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderAssets = (items: any[] = []) => {
    if (items.length === 0) return <Empty description="暂无推荐组件，请先生成全周期文档或维护组件库" />;
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {items.map((item) => (
          <div key={item.id} className="rounded-xl border border-[rgba(0,0,0,0.04)] bg-[#f5f5f7] overflow-hidden">
            {item.thumbnail_url && <img src={item.thumbnail_url} alt={item.name} className="h-32 w-full object-cover" />}
            <div className="p-4">
              <h4 className="font-semibold text-[14px] text-[#1d1d1f] mb-1">{item.name}</h4>
              <p className="text-[12px] text-[#6e6e73] mb-2">{item.type || item.file_type || '组件'}{item.metadata?.description ? ` · ${item.metadata.description}` : ''}</p>
              <div className="flex flex-wrap gap-1">
                {item.tags?.map((tag: string) => <span key={tag} className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-white text-[#6e6e73]">{tag}</span>)}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderComments = () => {
    const comments = requirement.comments || [];
    return (
      <div className="space-y-4">
        <Form form={commentForm} onFinish={handleCommentSubmit} layout="vertical" requiredMark={false}>
          <Form.Item name="content" className="!mb-2" rules={[{ required: true, message: '请输入评论' }, { max: 5000, message: '最多 5000 个字符' }]}>
            <Input.TextArea rows={3} placeholder="写下评论、补充信息或验收意见" className="!rounded-xl !bg-[#f5f5f7] !border-transparent focus:!border-[#4c1d95]/30 transition-all" />
          </Form.Item>
          <div className="flex justify-end">
            <Button type="primary" htmlType="submit" icon={<MessageOutlined />} loading={addCommentMutation.isPending}
              className="btn-accent !h-8 !px-4 !text-[12px]">发布评论</Button>
          </div>
        </Form>

        {comments.length === 0 ? <Empty description="暂无评论" /> : (
          <div className="space-y-3">
            {comments.map((comment: any) => (
              <div key={comment.id} className="rounded-xl bg-[#f5f5f7] px-4 py-3">
                <div className="flex items-center justify-between gap-3 mb-2">
                  <span className="text-[13px] font-semibold text-[#1d1d1f]">{comment.author_name || '未知用户'}</span>
                  <span className="text-[11px] text-[#aeaeb2]">{new Date(comment.created_at).toLocaleString()}</span>
                </div>
                <p className="text-[13px] text-[#1d1d1f] leading-relaxed whitespace-pre-wrap mb-0">{comment.content}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderChanges = () => {
    const changes = requirement.changes || [];
    return (
      <div className="space-y-4">
        {requirement.capabilities?.canProposeChange && (
          <div className="flex justify-end">
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setIsChangeModalOpen(true)}
              className="btn-accent !h-8 !px-4 !text-[12px]">发起变更</Button>
          </div>
        )}

        {changes.length === 0 ? <Empty description="暂无变更记录" /> : (
          <div className="space-y-3">
            {changes.map((change: any) => {
              const statusConfig = changeStatusMap[change.status] || changeStatusMap.pending;
              return (
                <div key={change.id} className="rounded-xl bg-[#f5f5f7] px-4 py-3">
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="text-[13px] font-semibold text-[#1d1d1f]">{change.title}</span>
                        <Tag className="tag-pill" style={{ backgroundColor: '#4c1d9512', color: '#4c1d95' }}>{changeTypeTexts[change.change_type] || change.change_type}</Tag>
                        <Tag className="tag-pill" style={{ backgroundColor: statusConfig.bg, color: statusConfig.color }}>{statusConfig.label}</Tag>
                      </div>
                      <span className="text-[11px] text-[#aeaeb2]">{new Date(change.created_at).toLocaleString()}</span>
                    </div>
                    {change.status === 'pending' && requirement.capabilities?.canMergeChange && (
                      <Button size="small" onClick={() => mergeChangeMutation.mutate(change.id)} loading={mergeChangeMutation.isPending}
                        className="btn-ghost !h-7 !px-3 !text-[12px]">合并</Button>
                    )}
                  </div>
                  <p className="text-[13px] text-[#1d1d1f] leading-relaxed whitespace-pre-wrap mb-0">{change.description}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderLogs = () => {
    const logs = requirement.logs || [];
    if (logs.length === 0) return <Empty description="暂无活动日志" />;

    return (
      <div className="space-y-2">
        {logs.map((log: any) => (
          <div key={log.id} className="flex gap-3 rounded-xl bg-[#f5f5f7] px-4 py-3">
            <div className="w-2 h-2 rounded-full bg-[#4c1d95] mt-2 flex-shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="text-[13px] font-semibold text-[#1d1d1f]">{activityActionTexts[log.action] || log.action}</span>
                {log.old_status && (() => {
                  const status = getRequirementStatusMeta(log.old_status);
                  return <Tag className="tag-pill" style={{ backgroundColor: `${status.color}12`, color: status.color }}>{status.label}</Tag>;
                })()}
                {log.new_status && <span className="text-[12px] text-[#aeaeb2]">→</span>}
                {log.new_status && (() => {
                  const status = getRequirementStatusMeta(log.new_status);
                  return <Tag className="tag-pill" style={{ backgroundColor: `${status.color}12`, color: status.color }}>{status.label}</Tag>;
                })()}
              </div>
              <div className="text-[12px] text-[#6e6e73]">
                {log.actor_name || '未知用户'} · {new Date(log.created_at).toLocaleString()}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  if (isLoading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-6 h-6 rounded-full border-2 border-[#1d1d1f] border-t-transparent animate-spin" />
    </div>
  );

  if (!requirement) return (
    <div className="flex items-center justify-center h-64">
      <div className="text-center"><FileTextOutlined className="text-3xl text-[#aeaeb2]/30 mb-2" /><p className="text-[13px] text-[#6e6e73]">需求不存在</p></div>
    </div>
  );

  const steps = [
    { title: '创建', status: (requirement.status === 'draft' ? 'process' : 'finish') as 'wait' | 'process' | 'finish' | 'error' },
    { title: '需求澄清', status: (requirement.status === 'clarifying' ? 'process' : ['clarified','pending_review','review_rejected','full_doc_ready','designing','design_review','design_rejected','pending_acceptance','completed'].includes(requirement.status) ? 'finish' : 'wait') as 'wait' | 'process' | 'finish' | 'error' },
    { title: '审核', status: (requirement.status === 'pending_review' ? 'process' : ['full_doc_ready','designing','design_review','design_rejected','pending_acceptance','completed'].includes(requirement.status) ? 'finish' : 'wait') as 'wait' | 'process' | 'finish' | 'error' },
    { title: '设计', status: (requirement.status === 'designing' ? 'process' : ['design_review','design_rejected','pending_acceptance','completed'].includes(requirement.status) ? 'finish' : 'wait') as 'wait' | 'process' | 'finish' | 'error' },
    { title: '验收', status: (requirement.status === 'pending_acceptance' ? 'process' : requirement.status === 'completed' ? 'finish' : 'wait') as 'wait' | 'process' | 'finish' | 'error' },
  ];

  const renderPersonLink = (name?: string | null, personId?: string | null) => {
    if (!name || !personId) {
      return <span className="text-[#8e8e93]">未指派</span>;
    }

    return (
      <button
        type="button"
        onClick={() => setGraphPersonId(personId)}
        className="rounded-full px-2 py-1 text-left font-medium text-[#1d1d1f] transition hover:bg-[#f5f5f7] hover:text-[#4c1d95]"
      >
        {name}
      </button>
    );
  };

  return (
    <div className="animate-fade-in max-w-5xl">
      <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/requirements')}
        className="btn-ghost !h-8 !px-3 !mb-5 !text-[13px]">返回列表</Button>

      <h1 className="text-[24px] font-semibold text-[#1d1d1f] mb-1">{requirement.title}</h1>
      <p className="text-[14px] text-[#6e6e73] mb-6">{requirement.description}</p>

      <Steps items={steps} className="mb-6" />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          {/* Info Card */}
          <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-5">
            <h3 className="text-[15px] font-semibold text-[#1d1d1f] mb-4">需求信息</h3>
            <Descriptions bordered column={2} className="!text-[13px]">
              <Descriptions.Item label="状态">
                {(() => {
                  const status = getRequirementStatusMeta(requirement.status);
                  return <Tag className="tag-pill" style={{ backgroundColor: `${status.color}12`, color: status.color }}>{status.label}</Tag>;
                })()}
              </Descriptions.Item>
              <Descriptions.Item label="优先级">
                {(() => { const c = getRequirementPriorityMeta(requirement.priority); return <span className="text-[11px] font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: c.bg, color: c.color }}>{c.label}</span>; })()}
              </Descriptions.Item>
              <Descriptions.Item label="需求方">
                {renderPersonLink(requirement.requester_name, requirement.requester_id)}
              </Descriptions.Item>
              <Descriptions.Item label="设计Leader">
                {renderPersonLink(requirement.design_leader_name, requirement.design_leader_id)}
              </Descriptions.Item>
              <Descriptions.Item label="设计师">
                {renderPersonLink(requirement.designer_name, requirement.designer_id)}
              </Descriptions.Item>
              <Descriptions.Item label="创建时间">{new Date(requirement.created_at).toLocaleString()}</Descriptions.Item>
            </Descriptions>

            <Divider className="!my-4 !border-[rgba(0,0,0,0.04)]" />

            <div className="flex gap-2 flex-wrap">
              {getAvailableActions().map((action) => (
                <Button key={action.value} type="primary" icon={action.icon}
                  loading={action.value === 'start_clarify' && startClarifyMutation.isPending}
                  onClick={() => { if (action.value === 'start_clarify') { startClarifyMutation.mutate(); } else { statusForm.setFieldsValue({ status: action.value }); setStatusModal(true); } }}
                  className="btn-primary !h-9 !px-4 !text-[13px]">{action.label}</Button>
              ))}
              {canSubmitDesign() && (
                <Button type="primary" icon={<UploadOutlined />} onClick={openDesignModal}
                  className="btn-accent !h-9 !px-4 !text-[13px]">
                  {requirement.status === 'design_rejected' ? '重新提交交付物' : '提交设计交付物'}
                </Button>
              )}
              {requirement.capabilities?.canGenerateAnalysis && (
                <Button onClick={() => generateAnalysisMutation.mutate()} loading={generateAnalysisMutation.isPending} icon={<RobotOutlined />}
                  className="btn-ghost !h-9 !px-4 !text-[13px]">
                  {generateAnalysisMutation.isPending ? '分析生成中' : '生成分析报告'}
                </Button>
              )}
              {requirement.capabilities?.canGenerateFullCycle && (
                <Button onClick={() => generateFullCycleMutation.mutate()} loading={generateFullCycleMutation.isPending} icon={<FileTextOutlined />}
                  className="btn-ghost !h-9 !px-4 !text-[13px]">
                  {generateFullCycleMutation.isPending ? '文档生成中' : requirement.status === 'pending_review' ? '生成全周期文档' : '重新生成全周期文档'}
                </Button>
              )}
              {requirement.capabilities?.canAssign && (
                <Button type="primary" icon={<UserAddOutlined />}
                  onClick={() => {
                    setDesignerOptions(requirement.designer_id ? [{
                      value: requirement.designer_id,
                      label: requirement.designer_name,
                      designLeaderName: requirement.design_leader_name,
                    }] : []);
                    assignForm.setFieldsValue({ designerId: requirement.designer_id });
                    setIsAssignModalOpen(true);
                  }}
                  className="btn-accent !h-9 !px-4 !text-[13px]">指派设计师</Button>
              )}
              {canDelete() && (
                <Popconfirm
                  title="删除需求"
                  description="删除后不可恢复，确定继续吗？"
                  okText="删除"
                  cancelText="取消"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => deleteMutation.mutate()}
                >
                  <Button danger icon={<DeleteOutlined />} loading={deleteMutation.isPending}
                    className="btn-danger-ghost !h-9 !px-4 !text-[13px]">删除需求</Button>
                </Popconfirm>
              )}
            </div>
          </div>

          {(hasDocument(requirement.analysis_document) || hasDocument(requirement.full_cycle_document)) && (
            <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-5">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[15px] font-semibold text-[#1d1d1f]">需求文档</h3>
                <Button icon={<DownloadOutlined />} className="btn-ghost !h-7 !px-3 !text-[12px]">导出</Button>
              </div>
              <Tabs
                items={[
                  {
                    key: 'analysis',
                    label: 'AI 分析报告',
                    children: hasDocument(requirement.analysis_document) ? <DocumentPreview document={requirement.analysis_document} /> : <Empty description="暂无 AI 分析报告" />,
                  },
                  {
                    key: 'fullCycle',
                    label: '全周期文档',
                    children: hasDocument(requirement.full_cycle_document) ? <DocumentPreview document={requirement.full_cycle_document} /> : <Empty description="暂无全周期文档" />,
                  },
                  {
                    key: 'competitors',
                    label: '竞品分析',
                    children: renderCompetitors(requirement.full_cycle_document?.competitorReferences),
                  },
                  {
                    key: 'assets',
                    label: '组件推荐',
                    children: renderAssets(requirement.full_cycle_document?.designAssets),
                  },
                ]}
              />
            </div>
          )}

          <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-5">
            <h3 className="text-[15px] font-semibold text-[#1d1d1f] mb-2">协作记录</h3>
            <Tabs
              items={[
                {
                  key: 'comments',
                  label: <span><MessageOutlined /> 评论</span>,
                  children: renderComments(),
                },
                {
                  key: 'changes',
                  label: <span><BranchesOutlined /> 变更</span>,
                  children: renderChanges(),
                },
                {
                  key: 'logs',
                  label: <span><HistoryOutlined /> 活动</span>,
                  children: renderLogs(),
                },
              ]}
            />
          </div>
        </div>

        <div className="space-y-5">
          {!isRequester() && (
            <>
              <RequirementProcessCalendar
                requirementId={requirement.id}
                navigate={navigate}
              />
              <RequirementMeetingsPanel
                requirement={requirement}
                navigate={navigate}
              />
            </>
          )}

          {canOpenClarification && (
            <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-5">
              <h3 className="text-[15px] font-semibold text-[#1d1d1f] mb-2">需求澄清</h3>
              <p className="text-[12px] text-[#6e6e73] leading-relaxed mb-3">
                补充当前需求的目标、用户、场景和约束，便于后续生成分析报告。
              </p>
              <Button icon={<RobotOutlined />} onClick={() => navigate(`/chat/${id}`)} block
                className="btn-primary !h-10 !text-[13px]">查看/继续澄清</Button>
            </div>
          )}
          {(requirement.design_preview_url || requirement.design_link) && (
            <div className="bg-white rounded-2xl border border-[rgba(0,0,0,0.04)] shadow-card p-5">
              <h3 className="text-[15px] font-semibold text-[#1d1d1f] mb-3">设计交付</h3>
              {requirement.design_preview_url && (
                <img src={requirement.design_preview_url} alt="设计预览" className="w-full rounded-xl border border-[rgba(0,0,0,0.04)] mb-3" />
              )}
              {requirement.design_link && (
                <a href={requirement.design_link} target="_blank" rel="noreferrer">
                  <Button icon={<LinkOutlined />} block
                    className="btn-ghost !h-9 !text-[13px]">
                    打开设计链接
                  </Button>
                </a>
              )}
            </div>
          )}
        </div>
      </div>

      <Modal title={<span className="text-[15px] font-semibold text-[#1d1d1f]">变更状态</span>} open={statusModal} onCancel={() => setStatusModal(false)} onOk={() => statusForm.submit()} confirmLoading={statusMutation.isPending}>
        <Form form={statusForm} onFinish={(values) => statusMutation.mutate(values.status)} layout="vertical" className="mt-4">
          <Form.Item name="status" label={<span className="text-[13px] font-medium text-[#1d1d1f]">新状态</span>} rules={[{ required: true }]}>
            <Select placeholder="选择新状态" options={requirementStatusOptions} className="!rounded-xl" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal title={<span className="text-[15px] font-semibold text-[#1d1d1f]">提交设计交付物</span>} open={isDesignModalOpen}
        onCancel={() => { setIsDesignModalOpen(false); designForm.resetFields(); }} onOk={() => designForm.submit()}
        okText="提交审核" cancelText="取消" confirmLoading={submitDesignMutation.isPending}>
        <Form form={designForm} onFinish={handleDesignSubmit} layout="vertical" className="mt-4">
          <Form.Item name="designPreviewUrl" label={<span className="text-[13px] font-medium text-[#1d1d1f]">设计预览图地址</span>} rules={[{ max: 2000, message: '最多 2000 个字符' }]}>
            <Input prefix={<PictureOutlined className="text-[#aeaeb2]" />} placeholder="https://..." className="input-apple" />
          </Form.Item>
          <Form.Item name="designLink" label={<span className="text-[13px] font-medium text-[#1d1d1f]">设计链接</span>} rules={[{ max: 2000, message: '最多 2000 个字符' }]}>
            <Input prefix={<LinkOutlined className="text-[#aeaeb2]" />} placeholder="Figma、蓝湖或交付文档链接" className="input-apple" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal title={<span className="text-[15px] font-semibold text-[#1d1d1f]">发起变更</span>} open={isChangeModalOpen}
        onCancel={() => { setIsChangeModalOpen(false); changeForm.resetFields(); }} onOk={() => changeForm.submit()}
        okText="提交变更" cancelText="取消" confirmLoading={addChangeMutation.isPending}>
        <Form form={changeForm} onFinish={handleChangeSubmit} layout="vertical" className="mt-4" requiredMark={false}>
          <Form.Item name="changeType" label={<span className="text-[13px] font-medium text-[#1d1d1f]">变更类型</span>} rules={[{ required: true, message: '请选择变更类型' }]}>
            <Select placeholder="选择变更类型" options={Object.entries(changeTypeTexts).map(([value, label]) => ({ value, label }))} className="!rounded-xl" />
          </Form.Item>
          <Form.Item name="title" label={<span className="text-[13px] font-medium text-[#1d1d1f]">标题</span>} rules={[{ required: true, message: '请输入标题' }, { max: 200, message: '最多 200 个字符' }]}>
            <Input placeholder="简要说明变更内容" className="input-apple" />
          </Form.Item>
          <Form.Item name="description" label={<span className="text-[13px] font-medium text-[#1d1d1f]">说明</span>} rules={[{ required: true, message: '请输入说明' }, { max: 5000, message: '最多 5000 个字符' }]}>
            <Input.TextArea rows={4} placeholder="描述变更原因、影响范围和期望处理方式" className="!rounded-xl !bg-[#f5f5f7] !border-transparent focus:!border-[#4c1d95]/30 transition-all" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal title={<span className="text-[15px] font-semibold text-[#1d1d1f]">指派设计师</span>} open={isAssignModalOpen}
        onCancel={() => { setIsAssignModalOpen(false); assignForm.resetFields(); }} onOk={() => assignForm.submit()} confirmLoading={assignMutation.isPending}>
        <Form form={assignForm} onFinish={handleAssignSubmit} layout="vertical" className="mt-4">
          <Form.Item name="designerId" label={<span className="text-[13px] font-medium text-[#1d1d1f]">设计师</span>} rules={[{ required: true }]}>
            <Select showSearch filterOption={false} placeholder="输入姓名搜索" onSearch={async (val) => { setDesignerOptions(await searchDesigners(val)); }} options={designerOptions} notFoundContent="请输入关键词搜索" className="!rounded-xl" />
          </Form.Item>
          {selectedAssignDesigner && (
            <div className="rounded-xl bg-[#f5f5f7] px-3 py-2">
              <div className="text-[12px] text-[#6e6e73]">自动关联设计Leader</div>
              <div className="text-[13px] font-medium text-[#1d1d1f]">
                {selectedAssignDesigner.designLeaderName || '该设计师暂未配置归属Leader'}
              </div>
            </div>
          )}
        </Form>
      </Modal>

      <PersonRequirementGraph
        open={Boolean(graphPersonId)}
        personId={graphPersonId}
        onClose={() => setGraphPersonId(null)}
        onSelectPerson={setGraphPersonId}
        onOpenRequirement={(requirementId) => {
          setGraphPersonId(null);
          navigate(`/requirements/${requirementId}`);
        }}
      />
    </div>
  );
};

export default RequirementDetail;
