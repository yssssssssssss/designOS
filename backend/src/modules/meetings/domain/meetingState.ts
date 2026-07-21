import {
  ActionItem,
  DecisionCandidate,
  MeetingState,
  Milestone,
  OpenQuestion,
  ProgressChange,
  RiskItem,
  SemanticEvent,
} from './types';

interface EmptyMeetingStateInput {
  meetingId: string;
  goalId: string;
  updatedAt: string;
}

function normalizeKey(value: string) {
  return value.replace(/\s+/g, '').replace(/[，。！？,.!?]/g, '').toLowerCase();
}

function hasSummary<T extends { summary: string }>(items: T[], summary: string) {
  const key = normalizeKey(summary);
  return items.some((item) => normalizeKey(item.summary) === key);
}

export function createEmptyMeetingState(input: EmptyMeetingStateInput): MeetingState {
  return {
    meetingId: input.meetingId,
    goalId: input.goalId,
    agendaProgress: [],
    openQuestions: [],
    decisionCandidates: [],
    confirmedDecisions: [],
    actionItems: [],
    risks: [],
    milestones: [],
    progressChanges: [],
    updatedAt: input.updatedAt,
  };
}

function toOpenQuestion(event: SemanticEvent): OpenQuestion {
  return {
    id: `question_${event.id}`,
    summary: event.summary,
    sourceEventIds: [event.id],
    createdAt: event.createdAt,
  };
}

function toDecisionCandidate(event: SemanticEvent): DecisionCandidate {
  return {
    id: `decision_${event.id}`,
    summary: event.summary,
    sourceEventIds: [event.id],
    createdAt: event.createdAt,
  };
}

function toActionItem(event: SemanticEvent): ActionItem {
  return {
    id: `action_${event.id}`,
    summary: event.summary,
    owner: event.metadata?.owner,
    deadline: event.metadata?.deadline,
    status: 'open',
    sourceEventIds: [event.id],
    createdAt: event.createdAt,
  };
}

function toRiskItem(event: SemanticEvent): RiskItem {
  return {
    id: `risk_${event.id}`,
    summary: event.summary,
    sourceEventIds: [event.id],
    createdAt: event.createdAt,
  };
}

function toMilestone(event: SemanticEvent): Milestone {
  return {
    id: `milestone_${event.id}`,
    summary: event.summary,
    sourceEventIds: [event.id],
    createdAt: event.createdAt,
  };
}

function toProgressChange(event: SemanticEvent): ProgressChange {
  return {
    id: `progress_${event.id}`,
    type: event.metadata?.progressType || 'needs_confirm',
    summary: event.summary,
    sourceEventIds: [event.id],
    createdAt: event.createdAt,
  };
}

export function reduceMeetingState(state: MeetingState, events: SemanticEvent[], updatedAt: string): MeetingState {
  const next: MeetingState = {
    ...state,
    agendaProgress: [...state.agendaProgress],
    openQuestions: [...state.openQuestions],
    decisionCandidates: [...state.decisionCandidates],
    confirmedDecisions: [...state.confirmedDecisions],
    actionItems: [...state.actionItems],
    risks: [...state.risks],
    milestones: [...state.milestones],
    progressChanges: [...state.progressChanges],
    updatedAt,
  };

  for (const event of events) {
    if (event.type === 'topic') {
      next.currentTopic = event.summary;
    }
    if (event.type === 'question' && !hasSummary(next.openQuestions, event.summary)) {
      next.openQuestions.push(toOpenQuestion(event));
    }
    if (event.type === 'evidence_needed' && !hasSummary(next.openQuestions, event.summary)) {
      next.openQuestions.push(toOpenQuestion(event));
    }
    if (event.type === 'decision_candidate' && !hasSummary(next.decisionCandidates, event.summary)) {
      next.decisionCandidates.push(toDecisionCandidate(event));
    }
    if (event.type === 'confirmed_decision' && !hasSummary(next.confirmedDecisions, event.summary)) {
      next.confirmedDecisions.push(toDecisionCandidate(event));
    }
    if (event.type === 'action_item' && !hasSummary(next.actionItems, event.summary)) {
      next.actionItems.push(toActionItem(event));
    }
    if (event.type === 'risk' && !hasSummary(next.risks, event.summary)) {
      next.risks.push(toRiskItem(event));
    }
    if (event.type === 'milestone' && !hasSummary(next.milestones, event.summary)) {
      next.milestones.push(toMilestone(event));
    }
    if (event.type === 'progress_change' && !hasSummary(next.progressChanges, event.summary)) {
      next.progressChanges.push(toProgressChange(event));
    }
  }

  return next;
}
