import {
  ExecutionPlanSnapshot,
  PersistedDecisionState,
  ResearchApprovalState,
  ResearchRunStatus,
  ResearchTask,
  executionPlanSnapshotSchema,
  persistedDecisionStateSchema,
  researchTaskSchema,
} from './researchSchemas';

const allowedTransitions: Record<ResearchRunStatus, readonly ResearchRunStatus[]> = {
  draft: ['plan_pending_confirmation', 'cancelled'],
  plan_pending_confirmation: ['confirmed', 'cancelled'],
  confirmed: ['running', 'cancelled'],
  running: ['completed', 'failed', 'cancelled'],
  failed: ['running', 'plan_pending_confirmation', 'cancelled'],
  completed: [],
  cancelled: [],
};

export type ResearchRunGuardContext = {
  structuredTask?: ResearchTask | null;
  decisionStates?: PersistedDecisionState[];
  expectedDecisionNodeKeys?: string[];
  planSnapshot?: ExecutionPlanSnapshot | null;
  approvalState?: ResearchApprovalState;
  planVersion?: number;
  confirmedPlanVersion?: number | null;
  hasFailedStep?: boolean;
  hasOrchestrationError?: boolean;
  allRequiredStepsSettled?: boolean;
};

export class ResearchRunTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResearchRunTransitionError';
  }
}

function assertPlanReady(context: ResearchRunGuardContext) {
  const task = researchTaskSchema.safeParse(context.structuredTask);
  if (!task.success) throw new ResearchRunTransitionError('structured task is required before plan confirmation');

  const plan = executionPlanSnapshotSchema.safeParse(context.planSnapshot);
  if (!plan.success) throw new ResearchRunTransitionError('valid plan snapshot is required before plan confirmation');

  const expectedKeys = context.expectedDecisionNodeKeys || [];
  const decisions = context.decisionStates || [];
  if (expectedKeys.length === 0) throw new ResearchRunTransitionError('eligible decision nodes are required');
  const parsedDecisions = decisions.map((decision) => persistedDecisionStateSchema.parse(decision));
  const actualKeys = parsedDecisions.map((decision) => decision.node_key);
  if (new Set(actualKeys).size !== actualKeys.length) {
    throw new ResearchRunTransitionError('decision node keys must be unique');
  }
  if (
    actualKeys.length !== expectedKeys.length
    || expectedKeys.some((key) => !actualKeys.includes(key))
  ) {
    throw new ResearchRunTransitionError('decision states must cover every eligible node exactly once');
  }
}

function assertConfirmedPlan(context: ResearchRunGuardContext) {
  if (context.approvalState !== 'approved') {
    throw new ResearchRunTransitionError('approved plan is required');
  }
  if (
    !context.planVersion
    || context.confirmedPlanVersion === null
    || context.confirmedPlanVersion === undefined
    || context.planVersion !== context.confirmedPlanVersion
  ) {
    throw new ResearchRunTransitionError('confirmed plan version must match current plan version');
  }
}

function assertReplannedVersion(context: ResearchRunGuardContext) {
  if (
    !context.planVersion
    || !context.confirmedPlanVersion
    || context.planVersion <= context.confirmedPlanVersion
  ) {
    throw new ResearchRunTransitionError('replanned version must be newer than the confirmed plan version');
  }
  if (context.approvalState !== 'pending') {
    throw new ResearchRunTransitionError('replanned version must require confirmation');
  }
}

export function assertResearchRunTransition(
  from: ResearchRunStatus,
  to: ResearchRunStatus,
  context: ResearchRunGuardContext = {}
) {
  if (!allowedTransitions[from].includes(to)) {
    throw new ResearchRunTransitionError(`illegal research run transition: ${from} -> ${to}`);
  }

  if (to === 'plan_pending_confirmation') {
    assertPlanReady(context);
    if (from === 'failed') assertReplannedVersion(context);
  }
  if (to === 'confirmed' || to === 'running') assertConfirmedPlan(context);
  if (to === 'completed' && !context.allRequiredStepsSettled) {
    throw new ResearchRunTransitionError('all required steps must be settled before completion');
  }
  if (to === 'failed' && !context.hasFailedStep && !context.hasOrchestrationError) {
    throw new ResearchRunTransitionError('failed run requires a failed step or orchestration error');
  }
}

export function canResearchRunTransition(
  from: ResearchRunStatus,
  to: ResearchRunStatus,
  context: ResearchRunGuardContext = {}
) {
  try {
    assertResearchRunTransition(from, to, context);
    return true;
  } catch {
    return false;
  }
}
