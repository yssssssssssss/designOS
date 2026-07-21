export type RequirementStatus =
  | 'draft'
  | 'clarifying'
  | 'clarified'
  | 'pending_review'
  | 'review_rejected'
  | 'full_doc_ready'
  | 'designing'
  | 'design_review'
  | 'design_rejected'
  | 'pending_acceptance'
  | 'completed'
  | 'cancelled';

export type RequirementPriority = 'urgent' | 'high' | 'medium' | 'low';

export type RequirementStatusMeta = {
  color: string;
  label: string;
  shortLabel: string;
};

export type RequirementPriorityMeta = {
  bg: string;
  color: string;
  label: string;
};

export const requirementStatusOrder: RequirementStatus[] = [
  'draft',
  'clarifying',
  'clarified',
  'pending_review',
  'review_rejected',
  'full_doc_ready',
  'designing',
  'design_review',
  'design_rejected',
  'pending_acceptance',
  'completed',
  'cancelled',
];

export const kanbanStatusOrder: RequirementStatus[] = [
  'draft',
  'clarifying',
  'clarified',
  'pending_review',
  'full_doc_ready',
  'designing',
  'design_review',
  'design_rejected',
  'pending_acceptance',
  'completed',
];

export const dashboardStatusOrder = requirementStatusOrder.filter(
  (status) => status !== 'cancelled'
);

export const requirementStatusMeta: Record<RequirementStatus, RequirementStatusMeta> = {
  draft: { color: '#aeaeb2', label: '草稿', shortLabel: '草稿' },
  clarifying: { color: '#4c1d95', label: '需求澄清中', shortLabel: '澄清中' },
  clarified: { color: '#34c759', label: '已澄清', shortLabel: '已澄清' },
  pending_review: { color: '#ff9f0a', label: '待初审', shortLabel: '待初审' },
  review_rejected: { color: '#ff3b30', label: '初审退回', shortLabel: '初审退回' },
  full_doc_ready: { color: '#5856d6', label: '全周期文档就绪', shortLabel: '文档就绪' },
  designing: { color: '#007aff', label: '设计中', shortLabel: '设计中' },
  design_review: { color: '#ff9f0a', label: '设计审核中', shortLabel: '审核中' },
  design_rejected: { color: '#ff3b30', label: '设计被退回', shortLabel: '被退回' },
  pending_acceptance: { color: '#ff9f0a', label: '待验收', shortLabel: '待验收' },
  completed: { color: '#34c759', label: '已完成', shortLabel: '已完成' },
  cancelled: { color: '#aeaeb2', label: '已取消', shortLabel: '已取消' },
};

export const requirementPriorityMeta: Record<RequirementPriority, RequirementPriorityMeta> = {
  urgent: { bg: '#ff3b3012', color: '#ff3b30', label: '紧急' },
  high: { bg: '#ff9f0a12', color: '#ff9f0a', label: '高' },
  medium: { bg: '#007aff12', color: '#007aff', label: '中' },
  low: { bg: '#aeaeb212', color: '#aeaeb2', label: '低' },
};

export const requirementStatusOptions = requirementStatusOrder.map((status) => ({
  value: status,
  label: requirementStatusMeta[status].label,
}));

export const requirementPriorityOptions = (['low', 'medium', 'high', 'urgent'] as RequirementPriority[])
  .map((priority) => ({
    value: priority,
    label: requirementPriorityMeta[priority].label,
  }));

export function getRequirementStatusMeta(status?: string) {
  if (status && status in requirementStatusMeta) {
    return requirementStatusMeta[status as RequirementStatus];
  }
  return requirementStatusMeta.draft;
}

export function getRequirementPriorityMeta(priority?: string) {
  if (priority && priority in requirementPriorityMeta) {
    return requirementPriorityMeta[priority as RequirementPriority];
  }
  return requirementPriorityMeta.medium;
}
