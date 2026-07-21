import { MeetingGoal, MeetingState, SemanticEvent, SuggestionCard } from './types';

interface CreateSuggestionInput {
  meetingId: string;
  goal: MeetingGoal;
  event: SemanticEvent;
  state: MeetingState;
  createdAt: string;
  idFactory?: () => string;
}

function hasOwnerAndDeadline(summary: string) {
  return /负责|owner|Owner/i.test(summary) && /截止|deadline|前|今天|明天|本周|下周/i.test(summary);
}

function buildDecisionSuggestion(input: CreateSuggestionInput): SuggestionCard | null {
  if (hasOwnerAndDeadline(input.event.summary)) return null;

  const goalRelevance = input.goal.objective ? 2 : 1;
  const informationGain = 2;
  const urgency = 2;
  const evidenceStrength = 1;
  const decisionImpact = 2;
  const interruptionCost = 1;
  const repetitionPenalty = input.state.decisionCandidates.length > 3 ? 1 : 0;
  const score = goalRelevance + informationGain + urgency + evidenceStrength + decisionImpact - interruptionCost - repetitionPenalty;

  if (score < 5) return null;

  return {
    id: input.idFactory ? input.idFactory() : `sug_${Date.now()}`,
    meetingId: input.meetingId,
    type: 'decision',
    title: '建议补齐决策条件',
    body: '当前已经形成方向，建议确认 owner、截止时间和验收标准。',
    suggestedQuestion: '这个方向是否现在确认？如果确认，谁负责，什么时候交付，验收标准是什么？',
    relatedEvidenceIds: [input.event.id],
    score,
    status: 'pending',
    createdAt: input.createdAt,
  };
}

function buildRiskSuggestion(input: CreateSuggestionInput): SuggestionCard {
  return {
    id: input.idFactory ? input.idFactory() : `sug_${Date.now()}`,
    meetingId: input.meetingId,
    type: 'risk',
    title: '建议确认风险处理方式',
    body: '当前出现风险信号，建议确认影响范围、负责人和降级方案。',
    suggestedQuestion: '这个风险由谁跟进？最坏影响是什么？需要什么降级方案？',
    relatedEvidenceIds: [input.event.id],
    score: 6,
    status: 'pending',
    createdAt: input.createdAt,
  };
}

export function createSuggestionFromEvent(input: CreateSuggestionInput): SuggestionCard | null {
  if (input.event.type === 'decision_candidate') {
    return buildDecisionSuggestion(input);
  }
  if (input.event.type === 'risk') {
    return buildRiskSuggestion(input);
  }
  return null;
}
