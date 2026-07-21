export type PersonProfileRole = 'requester' | 'designer';

export type ProfileStatus = 'ready' | 'refreshing' | 'insufficient_data' | 'failed';

export type RequirementFact = {
  id: string;
  title: string;
  status: string;
  priority: string;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
  deadline?: Date | null;
  completedAt?: Date | null;
  changeCount: number;
  meetingCount: number;
  deliveryCount: number;
  rejectionCount: number;
};

export type ProfileMetricBucket = {
  label: string;
  count: number;
};

export type PersonProfileMetrics = {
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
  commonTags: ProfileMetricBucket[];
  priorityDistribution: ProfileMetricBucket[];
};

export type PersonProfileSummary = {
  timeStability: string;
  planStability: string;
  decisionPreference: string;
  projectPattern: string;
  collaborationTips: string[];
};

export type PersonProfileEvidence = {
  requirementId: string;
  title: string;
  reason: string;
  occurredAt: string;
};

export type ComputedPersonProfile = {
  metrics: PersonProfileMetrics;
  summary: PersonProfileSummary;
  evidence: PersonProfileEvidence[];
  confidence: number;
  status: ProfileStatus;
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function round(value: number, precision = 2) {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

function daysBetween(later: Date, earlier: Date) {
  return Math.max(0, Math.ceil((later.getTime() - earlier.getTime()) / MS_PER_DAY));
}

function isCompleted(fact: RequirementFact) {
  return fact.status === 'completed' || Boolean(fact.completedAt);
}

function getDoneAt(fact: RequirementFact) {
  return fact.completedAt || (fact.status === 'completed' ? fact.updatedAt : new Date());
}

function countBy(values: string[]) {
  const counts = new Map<string, number>();
  values
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .forEach((value) => counts.set(value, (counts.get(value) || 0) + 1));

  return Array.from(counts.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'));
}

function topEvidence(facts: RequirementFact[]) {
  const items: PersonProfileEvidence[] = [];
  facts.forEach((fact) => {
    if (fact.deadline) {
      const doneAt = getDoneAt(fact);
      if (doneAt > fact.deadline) {
        items.push({
          requirementId: fact.id,
          title: fact.title,
          reason: `延期 ${daysBetween(doneAt, fact.deadline)} 天`,
          occurredAt: doneAt.toISOString(),
        });
      }
    }
    if (fact.changeCount > 0) {
      items.push({
        requirementId: fact.id,
        title: fact.title,
        reason: `记录 ${fact.changeCount} 次需求变更`,
        occurredAt: fact.updatedAt.toISOString(),
      });
    }
    if (fact.rejectionCount > 0) {
      items.push({
        requirementId: fact.id,
        title: fact.title,
        reason: `出现 ${fact.rejectionCount} 次设计退回`,
        occurredAt: fact.updatedAt.toISOString(),
      });
    }
  });

  return items
    .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
    .slice(0, 6);
}

function summarizeTime(metrics: PersonProfileMetrics) {
  if (metrics.taskCount === 0) return '样本不足，暂不判断时间稳定性。';
  if (metrics.overdueRate >= 0.5) {
    return `时间稳定性偏低，近 ${metrics.taskCount} 个任务中 ${metrics.overdueTaskCount} 个出现延期。`;
  }
  if (metrics.overdueRate >= 0.25) {
    return `时间稳定性中等，延期主要集中在少数任务，平均延期 ${metrics.averageOverdueDays} 天。`;
  }
  return '时间稳定性较好，近周期内延期任务占比较低。';
}

function summarizePlan(metrics: PersonProfileMetrics) {
  if (metrics.taskCount === 0) return '样本不足，暂不判断计划稳定性。';
  if (metrics.averageChangeCount >= 2) {
    return `计划调整频率较高，平均每个任务约 ${metrics.averageChangeCount} 次变更。`;
  }
  if (metrics.averageChangeCount >= 0.8) {
    return `计划调整频率中等，建议在启动阶段补齐边界和验收口径。`;
  }
  return '计划稳定性较好，近周期内需求变更记录较少。';
}

function summarizeDecision(role: PersonProfileRole, metrics: PersonProfileMetrics) {
  const highPriority = metrics.priorityDistribution.find((item) => item.label === 'high' || item.label === 'urgent');
  const highPriorityCount = highPriority?.count || 0;

  if (role === 'requester') {
    if (metrics.changeCount >= 3 || highPriorityCount >= Math.ceil(metrics.taskCount / 2)) {
      return '决策偏好偏快速推进，后续需要更早明确范围、优先级和验收标准。';
    }
    return '决策偏好相对稳健，任务推进中较少出现高频变更信号。';
  }

  if (metrics.rejectionCount > 0) {
    return '设计决策需要更多前置对齐，近期出现过设计退回信号。';
  }
  return '设计决策执行较稳定，近期交付退回信号较少。';
}

function summarizeProjectPattern(metrics: PersonProfileMetrics) {
  const tags = metrics.commonTags.slice(0, 3).map((item) => item.label);
  if (tags.length === 0) return '暂未形成明确项目类型特征。';
  return `常见项目特征集中在 ${tags.join('、')}。`;
}

function buildTips(role: PersonProfileRole, metrics: PersonProfileMetrics) {
  const tips: string[] = [];
  if (metrics.overdueRate >= 0.25) {
    tips.push('启动时预留排期缓冲，并把延期风险提前写入任务约束。');
  }
  if (metrics.averageChangeCount >= 0.8) {
    tips.push(role === 'requester'
      ? '需求启动前增加范围冻结点，减少执行中反复改口。'
      : '设计启动前确认不可变更项和可探索项，降低返工。');
  }
  if (role === 'designer' && metrics.rejectionCount > 0) {
    tips.push('关键方案进入细化前，先做一次低成本方案评审。');
  }
  if (tips.length === 0) {
    tips.push('保持当前协作节奏，继续沉淀可复用的项目经验。');
  }
  return tips.slice(0, 3);
}

export function computePersonProfile(facts: RequirementFact[], role: PersonProfileRole): ComputedPersonProfile {
  const taskCount = facts.length;
  const completedTaskCount = facts.filter(isCompleted).length;
  const overdueDays = facts
    .filter((fact) => Boolean(fact.deadline))
    .map((fact) => {
      const doneAt = getDoneAt(fact);
      return fact.deadline && doneAt > fact.deadline ? daysBetween(doneAt, fact.deadline) : 0;
    })
    .filter((days) => days > 0);
  const overdueTaskCount = overdueDays.length;
  const changeCount = facts.reduce((sum, fact) => sum + fact.changeCount, 0);
  const meetingCount = facts.reduce((sum, fact) => sum + fact.meetingCount, 0);
  const deliveryCount = facts.reduce((sum, fact) => sum + fact.deliveryCount, 0);
  const rejectionCount = facts.reduce((sum, fact) => sum + fact.rejectionCount, 0);

  const metrics: PersonProfileMetrics = {
    taskCount,
    completedTaskCount,
    overdueTaskCount,
    overdueRate: taskCount ? round(overdueTaskCount / taskCount) : 0,
    averageOverdueDays: overdueDays.length ? round(overdueDays.reduce((sum, days) => sum + days, 0) / overdueDays.length) : 0,
    changeCount,
    averageChangeCount: taskCount ? round(changeCount / taskCount) : 0,
    meetingCount,
    deliveryCount,
    rejectionCount,
    commonTags: countBy(facts.flatMap((fact) => fact.tags || [])).slice(0, 6),
    priorityDistribution: countBy(facts.map((fact) => fact.priority)),
  };

  const status: ProfileStatus = taskCount < 2 ? 'insufficient_data' : 'ready';
  const confidence = taskCount === 0 ? 0 : Math.min(0.92, round(0.35 + taskCount * 0.08 + Math.min(0.2, (meetingCount + changeCount) * 0.02), 3));
  return {
    metrics,
    summary: {
      timeStability: summarizeTime(metrics),
      planStability: summarizePlan(metrics),
      decisionPreference: summarizeDecision(role, metrics),
      projectPattern: summarizeProjectPattern(metrics),
      collaborationTips: buildTips(role, metrics),
    },
    evidence: topEvidence(facts),
    confidence,
    status,
  };
}
