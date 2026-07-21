import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, DatePicker, Empty, Form, Input, InputNumber, Pagination, Popconfirm, Select, Spin, Tag, message } from 'antd';
import type { Dayjs } from 'dayjs';
import {
  CalendarOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  LinkOutlined,
  PlusOutlined,
  RightOutlined,
  SoundOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../utils/api';
import {
  createMeeting,
  createMeetingGoal,
  deleteMeeting,
  fetchMeetingGoalPresets,
  fetchMeetings,
} from '../features/meeting-copilot/api';
import { MeetingGoalPreset, MeetingListItem } from '../features/meeting-copilot/types';
import { getRequirementStatusMeta } from '../utils/requirementMeta';

type ActiveRequirement = {
  id: string;
  title: string;
  status: string;
  priority?: string;
  project_id?: string | null;
  projectId?: string | null;
  design_project_id?: string | null;
};

type CreateMeetingValues = {
  presetKey?: string;
  requirementId?: string;
  title?: string;
  objective?: string;
  expectedOutputs?: string;
  constraints?: string;
  openQuestions?: string;
  successCriteria?: string;
  scheduledAt?: Dayjs;
  durationMinutes?: number;
};

const ACTIVE_DESIGN_STATUSES = ['designing', 'design_review', 'design_rejected'];
const PAGE_SIZE = 8;

function linesToArray(value?: string) {
  if (!value) return [];
  return value
    .split(/\n|,|，/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatDateTime(value?: string) {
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

function toRequirementOption(requirement: ActiveRequirement) {
  const statusMeta = getRequirementStatusMeta(requirement.status);
  return {
    value: requirement.id,
    label: (
      <div className="flex min-w-0 items-center justify-between gap-3">
        <span className="truncate">{requirement.title}</span>
        <Tag className="!m-0 shrink-0" color={statusMeta.color}>
          {statusMeta.shortLabel}
        </Tag>
      </div>
    ),
    title: requirement.title,
  };
}

const Meetings: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<CreateMeetingValues>();
  const [page, setPage] = React.useState(1);
  const requirementIdFilter = searchParams.get('requirementId') || undefined;
  const selectedRequirementId = Form.useWatch('requirementId', form);

  const { data: meetingsResponse, isLoading: loadingMeetings } = useQuery({
    queryKey: ['meetings', { page, requirementId: requirementIdFilter }],
    queryFn: () => fetchMeetings({ requirementId: requirementIdFilter, page, limit: PAGE_SIZE }),
  });

  const { data: requirements = [], isLoading: loadingRequirements } = useQuery({
    queryKey: ['meeting-active-requirements'],
    queryFn: async () => {
      const responses = await Promise.all(
        ACTIVE_DESIGN_STATUSES.map((status) =>
          api.get('/requirements', {
            params: { status, page: 1, limit: 50 },
          })
        )
      );
      const rows = responses.flatMap((res) => res.data.data || []) as ActiveRequirement[];
      const seen = new Set<string>();
      return rows.filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      });
    },
  });

  const { data: presets = [] } = useQuery({
    queryKey: ['meeting-goal-presets'],
    queryFn: fetchMeetingGoalPresets,
    staleTime: 5 * 60 * 1000,
  });

  const applyPreset = React.useCallback(
    (presetKey?: string) => {
      const preset = presets.find((item) => item.key === presetKey);
      if (!preset) return;
      form.setFieldsValue({
        title: preset.title,
        objective: preset.objective,
        expectedOutputs: preset.expectedOutputs.join('\n'),
        constraints: preset.constraints.join('\n'),
        openQuestions: preset.openQuestions.join('\n'),
        successCriteria: preset.successCriteria.join('\n'),
      });
    },
    [form, presets]
  );

  const selectedRequirement = React.useMemo(
    () => requirements.find((item) => item.id === selectedRequirementId),
    [requirements, selectedRequirementId]
  );

  const filteredRequirement = React.useMemo(
    () => requirements.find((item) => item.id === requirementIdFilter),
    [requirements, requirementIdFilter]
  );

  React.useEffect(() => {
    setPage(1);
  }, [requirementIdFilter]);

  React.useEffect(() => {
    if (requirementIdFilter) {
      form.setFieldsValue({ requirementId: requirementIdFilter });
    }
  }, [form, requirementIdFilter]);

  const createMutation = useMutation({
    mutationFn: async (values: CreateMeetingValues) => {
      const linkedRequirement = requirements.find((item) => item.id === values.requirementId);
      const title = values.title?.trim() || (linkedRequirement ? `关于「${linkedRequirement.title}」的设计会议` : '设计会议');
      const objective = values.objective?.trim()
        || (linkedRequirement ? `围绕「${linkedRequirement.title}」推进设计判断、行动项和风险确认。` : '推进设计任务讨论，沉淀决策、行动项和风险。');
      const projectId = linkedRequirement?.design_project_id || linkedRequirement?.project_id || linkedRequirement?.projectId || undefined;

      const expectedOutputs = linesToArray(values.expectedOutputs);
      const goal = await createMeetingGoal({
        projectId: projectId || undefined,
        requirementId: linkedRequirement?.id,
        title,
        objective,
        expectedOutputs: expectedOutputs.length > 0 ? expectedOutputs : ['决策记录', '行动项', '风险与待确认问题'],
        constraints: linesToArray(values.constraints),
        openQuestions: linesToArray(values.openQuestions),
        successCriteria: (() => {
          const parsed = linesToArray(values.successCriteria);
          return parsed.length > 0 ? parsed : ['会议结束后可生成可确认的会议总结'];
        })(),
        presetKey: values.presetKey || undefined,
        scheduledAt: values.scheduledAt ? values.scheduledAt.toISOString() : undefined,
        durationMinutes: values.durationMinutes || undefined,
      });
      const meeting = await createMeeting({ goalId: goal.id, title });
      return meeting;
    },
    onSuccess: (meeting) => {
      message.success('会议已创建');
      form.resetFields();
      queryClient.invalidateQueries({ queryKey: ['meetings'] });
      navigate(`/meetings/${meeting.id}`);
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '创建会议失败');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteMeeting,
    onSuccess: () => {
      message.success('会议已删除');
      queryClient.invalidateQueries({ queryKey: ['meetings'] });
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '删除会议失败');
    },
  });

  const meetings = meetingsResponse?.data || [];
  const meta = meetingsResponse?.meta;

  return (
    <div className="animate-fade-in space-y-5">
      <div>
        <div>
          <h2 className="text-[22px] font-semibold text-[var(--color-text)]">会议</h2>
          <p className="mt-1 text-[13px] text-[var(--color-text-secondary)]">
            发起设计会议，并把会议记录、AI 推荐和总结绑定到正在执行的设计任务。
          </p>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-card">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--color-surface-muted)] text-[var(--color-text)]">
              <SoundOutlined />
            </div>
            <div>
              <h3 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">新建会议</h3>
              <p className="m-0 mt-0.5 text-[12px] text-[var(--color-text-secondary)]">默认进入实时会议工作台</p>
            </div>
          </div>

          <Form
            form={form}
            layout="vertical"
            onFinish={(values) => createMutation.mutate(values)}
            initialValues={{ requirementId: undefined }}
          >
            <Form.Item label="会议预设" name="presetKey">
              <Select
                allowClear
                placeholder="选择固定会议类型（可选，选后自动预填目标）"
                onChange={(value) => applyPreset(value)}
                options={presets.map((preset: MeetingGoalPreset) => ({
                  value: preset.key,
                  label: preset.title,
                }))}
              />
            </Form.Item>

            <Form.Item label="关联任务" name="requirementId">
              <Select
                allowClear
                showSearch
                loading={loadingRequirements}
                placeholder="选择正在执行的设计任务"
                optionFilterProp="title"
                options={requirements.map(toRequirementOption)}
              />
            </Form.Item>

            {selectedRequirement && (
              <div className="mb-4 rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-muted)] px-3 py-2.5">
                <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--color-text)]">
                  <LinkOutlined />
                  <span className="truncate">{selectedRequirement.title}</span>
                </div>
                <div className="mt-2">
                  <Tag color={getRequirementStatusMeta(selectedRequirement.status).color} className="!m-0">
                    {getRequirementStatusMeta(selectedRequirement.status).label}
                  </Tag>
                </div>
              </div>
            )}

            <Form.Item label="会议标题" name="title">
              <Input placeholder="不填则根据关联任务自动生成" />
            </Form.Item>

            <Form.Item label="会议目标" name="objective">
              <Input.TextArea
                rows={3}
                placeholder="不填则使用默认目标：推进设计判断、行动项和风险确认"
                maxLength={5000}
              />
            </Form.Item>

            <Form.Item label="预期产出" name="expectedOutputs" extra="每行一条">
              <Input.TextArea rows={3} placeholder="每行一条预期产出" />
            </Form.Item>

            <Form.Item label="约束条件" name="constraints" extra="每行一条">
              <Input.TextArea rows={2} placeholder="每行一条约束" />
            </Form.Item>

            <Form.Item label="成功标准" name="successCriteria" extra="每行一条">
              <Input.TextArea rows={2} placeholder="每行一条成功标准" />
            </Form.Item>

            <div className="grid grid-cols-2 gap-3">
              <Form.Item label="计划时间" name="scheduledAt">
                <DatePicker showTime format="MM-DD HH:mm" className="w-full" placeholder="可选" />
              </Form.Item>
              <Form.Item label="时长(分钟)" name="durationMinutes">
                <InputNumber min={15} max={480} step={15} className="w-full" placeholder="15-480" />
              </Form.Item>
            </div>

            <Button
              type="primary"
              htmlType="submit"
              icon={<PlusOutlined />}
              loading={createMutation.isPending}
              block
              className="!h-11 !font-medium"
            >
              创建并进入会议
            </Button>
          </Form>
        </section>

        <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-card">
          <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
            <div>
              <h3 className="m-0 text-[16px] font-semibold text-[var(--color-text)]">历史会议记录</h3>
              <p className="m-0 mt-0.5 text-[12px] text-[var(--color-text-secondary)]">
                {requirementIdFilter
                  ? `仅显示关联任务${filteredRequirement ? `「${filteredRequirement.title}」` : ''}的会议。`
                  : '查看已创建会议，并继续进入会议工作台。'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {requirementIdFilter && (
                <Button size="small" onClick={() => navigate('/meetings')} className="btn-ghost !h-7 !px-3 !text-[12px]">
                  查看全部
                </Button>
              )}
              {meta && (
                <Tag className="!m-0 !rounded-full !px-3 !py-1">
                  共 {meta.total} 场
                </Tag>
              )}
            </div>
          </div>

          {loadingMeetings ? (
            <div className="flex h-72 items-center justify-center">
              <Spin />
            </div>
          ) : meetings.length === 0 ? (
            <div className="flex h-72 items-center justify-center">
              <Empty description="暂无会议记录" />
            </div>
          ) : (
            <div className="space-y-2">
              {meetings.map((meeting: MeetingListItem) => {
                const requirementStatus = getRequirementStatusMeta(meeting.requirement_status || undefined);
                return (
                  <div
                    key={meeting.id}
                    className="group flex w-full items-start gap-3 rounded-xl border border-[var(--color-border-secondary)] bg-[var(--color-surface-elevated)] px-4 py-3 transition hover:border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]"
                  >
                    <button
                      type="button"
                      onClick={() => navigate(`/meetings/${meeting.id}`)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-[14px] font-semibold text-[var(--color-text)]">
                            {meeting.title}
                          </span>
                          <Tag className="!m-0" color={meeting.status === 'running' ? 'green' : undefined}>
                            {getMeetingStatusLabel(meeting.status)}
                          </Tag>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-[var(--color-text-secondary)]">
                          <span className="inline-flex items-center gap-1">
                            <CalendarOutlined />
                            {formatDateTime(meeting.updated_at || meeting.created_at)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <ClockCircleOutlined />
                            {meeting.utterance_count} 条记录
                          </span>
                          <span>{meeting.suggestion_count} 条 AI 推荐</span>
                        </div>
                        {meeting.requirement_title && (
                          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
                            <Tag className="!m-0" color={requirementStatus.color}>
                              {requirementStatus.shortLabel}
                            </Tag>
                            <span className="truncate text-[12px] text-[var(--color-text-secondary)]">
                              {meeting.requirement_title}
                            </span>
                          </div>
                        )}
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <RightOutlined className="mt-1 text-[var(--color-text-tertiary)] transition group-hover:translate-x-0.5 group-hover:text-[var(--color-text)]" />
                      <Popconfirm
                        title="删除会议记录"
                        description="删除后会议记录、转写和 AI 推荐将一起移除。"
                        okText="删除"
                        cancelText="取消"
                        okButtonProps={{ danger: true, loading: deleteMutation.isPending }}
                        onConfirm={() => deleteMutation.mutate(meeting.id)}
                      >
                        <Button
                          type="text"
                          danger
                          aria-label="删除会议"
                          icon={<DeleteOutlined />}
                          loading={deleteMutation.isPending}
                          className="!h-8 !w-8 !min-w-8 !rounded-full"
                        />
                      </Popconfirm>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {meta && meta.total > PAGE_SIZE && (
            <div className="mt-4 flex justify-end">
              <Pagination
                current={page}
                pageSize={PAGE_SIZE}
                total={meta.total}
                showSizeChanger={false}
                onChange={setPage}
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default Meetings;
