import { z } from 'zod';

export const researchTaskTypeSchema = z.enum([
  'competitive_research',
  'user_research_planning',
  'voc_diagnosis',
]);

export type ResearchTaskType = z.infer<typeof researchTaskTypeSchema>;

export const researchOriginalInputSchema = z.string()
  .max(10000)
  .refine((value) => value.trim().length > 0, 'original_input must not be blank');

const assumptionSchema = z.object({
  key: z.string().trim().min(1).max(120),
  value: z.unknown(),
  editable: z.boolean().default(true),
}).strict();

const confirmationSchema = z.object({
  key: z.string().trim().min(1).max(120),
  question: z.string().trim().min(1).max(1000),
  suggested: z.unknown().optional(),
}).strict();

const blockingIssueSchema = z.object({
  key: z.string().trim().min(1).max(120),
  reason: z.string().trim().min(1).max(2000),
  kind: z.enum(['approval', 'blocked']).default('blocked'),
}).strict();

const researchTaskContentFields = {
  task_type: researchTaskTypeSchema,
  business_domain: z.string().trim().min(1).max(160).optional(),
  research_goal: z.string().trim().min(1).max(4000).nullable(),
  target_users: z.string().trim().min(1).max(2000).optional(),
  assumptions: z.array(assumptionSchema).max(30).default([]),
  confirmations: z.array(confirmationSchema).max(30).default([]),
  blocking_issues: z.array(blockingIssueSchema).max(30).default([]),
};

function validateResearchGoal(
  task: { research_goal: string | null; confirmations?: Array<{ key: string }> },
  ctx: z.RefinementCtx
) {
  if (task.research_goal === null && !task.confirmations?.some((item) => item.key === 'research_goal')) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['confirmations'],
      message: 'research_goal confirmation is required when research_goal is null',
    });
  }
}

export const researchTaskDraftSchema = z.object(researchTaskContentFields)
  .strict()
  .superRefine(validateResearchGoal);

export const researchTaskSchema = z.object({
  original_input: researchOriginalInputSchema,
  ...researchTaskContentFields,
}).strict().superRefine(validateResearchGoal);

export type ResearchTaskDraft = z.infer<typeof researchTaskDraftSchema>;

export type ResearchTask = z.infer<typeof researchTaskSchema>;

export const decisionStateValueSchema = z.enum([
  'satisfied',
  'need_clarify',
  'need_execute',
  'need_annotate',
  'need_approval',
  'blocked',
]);

export type DecisionStateValue = z.infer<typeof decisionStateValueSchema>;

export const decisionStateDraftSchema = z.object({
  node_key: z.string().trim().min(1).max(120),
  state: decisionStateValueSchema,
  reason: z.string().trim().min(1).max(4000),
  confidence: z.number().min(0).max(1).optional(),
}).strict();

export const decisionStateBatchSchema = z.object({
  decisions: z.array(decisionStateDraftSchema).min(1).max(30),
}).strict();

export type DecisionStateDraft = z.infer<typeof decisionStateDraftSchema>;

export const persistedDecisionStateSchema = decisionStateDraftSchema.extend({
  research_run_id: z.string().uuid(),
  revision_no: z.number().int().positive(),
  user_override: z.record(z.unknown()).nullable().default(null),
  final_state: decisionStateValueSchema,
}).strict();

export type PersistedDecisionState = z.infer<typeof persistedDecisionStateSchema>;

export const planOutcomeSchema = z.enum(['execution_required', 'no_execution_needed']);

export const planStepDraftSchema = z.object({
  for_node: z.string().trim().min(1).max(120),
  actor_id: z.string().trim().min(1).max(160),
  purpose: z.string().trim().min(1).max(2000),
  input_hint: z.record(z.unknown()).default({}),
  rationale: z.string().trim().min(1).max(4000),
}).strict();

export const executionPlanDraftSchema = z.object({
  plan_summary: z.string().trim().min(1).max(2000),
  outcome: planOutcomeSchema,
  steps: z.array(planStepDraftSchema).max(30),
}).strict().superRefine((plan, ctx) => {
  if (plan.outcome === 'execution_required' && plan.steps.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['steps'],
      message: 'execution_required plan must contain at least one step',
    });
  }
  if (plan.outcome === 'no_execution_needed' && plan.steps.length > 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['steps'],
      message: 'no_execution_needed plan must not contain steps',
    });
  }
});

export type ExecutionPlanDraft = z.infer<typeof executionPlanDraftSchema>;

export const capabilityTypeSchema = z.enum(['skill', 'tool']);
export const capabilityRiskSchema = z.enum(['low', 'medium', 'high']);
export const capabilityAvailabilitySchema = z.enum(['ready', 'degraded', 'unavailable']);

const executionPlanStepSchema = z.object({
  step_no: z.number().int().positive(),
  for_node: z.string().trim().min(1).max(120),
  actor_type: capabilityTypeSchema,
  actor_id: z.string().trim().min(1).max(160),
  purpose: z.string().trim().min(1).max(2000),
  input_hint: z.record(z.unknown()),
  rationale: z.string().trim().min(1).max(4000),
  risk: capabilityRiskSchema,
  approval_required: z.boolean(),
  availability: z.enum(['ready', 'degraded']),
  degradation_notice: z.string().trim().min(1).max(1000).nullable(),
  knowledge_refs: z.array(z.object({
    source_id: z.string().uuid(),
    uri: z.string().trim().min(1).max(4000).optional(),
    title: z.string().trim().min(1).max(500).optional(),
  }).strict()).default([]),
}).strict().superRefine((step, ctx) => {
  if (step.risk === 'high' && !step.approval_required) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['approval_required'],
      message: 'high risk step requires approval',
    });
  }
  if (step.availability === 'degraded' && !step.degradation_notice) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['degradation_notice'],
      message: 'degraded step requires degradation_notice',
    });
  }
});

export const executionPlanSnapshotSchema = z.object({
  research_run_id: z.string().uuid(),
  task_type: researchTaskTypeSchema,
  plan_version: z.number().int().positive(),
  generated_at: z.string().datetime(),
  plan_summary: z.string().trim().min(1).max(2000),
  outcome: planOutcomeSchema,
  assumptions: z.array(assumptionSchema).max(30),
  steps: z.array(executionPlanStepSchema).max(30),
}).strict().superRefine((plan, ctx) => {
  if (plan.outcome === 'execution_required' && plan.steps.length === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['steps'], message: 'steps are required' });
  }
  if (plan.outcome === 'no_execution_needed' && plan.steps.length > 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['steps'], message: 'steps must be empty' });
  }
  const stepNumbers = plan.steps.map((step) => step.step_no);
  if (new Set(stepNumbers).size !== stepNumbers.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['steps'], message: 'step_no must be unique' });
  }
});

export type ExecutionPlanSnapshot = z.infer<typeof executionPlanSnapshotSchema>;

export const researchRunStatusSchema = z.enum([
  'draft',
  'plan_pending_confirmation',
  'confirmed',
  'running',
  'completed',
  'failed',
  'cancelled',
]);

export const researchApprovalStateSchema = z.enum(['none', 'pending', 'approved', 'rejected']);

export type ResearchRunStatus = z.infer<typeof researchRunStatusSchema>;
export type ResearchApprovalState = z.infer<typeof researchApprovalStateSchema>;

export const researchExecutionStepStatusSchema = z.enum([
  'pending',
  'waiting_approval',
  'running',
  'completed',
  'failed',
  'skipped',
  'cancelled',
]);

export const researchStepApprovalStateSchema = z.enum([
  'not_required',
  'pending',
  'approved',
  'rejected',
]);

export type ResearchExecutionStepStatus = z.infer<typeof researchExecutionStepStatusSchema>;
export type ResearchStepApprovalState = z.infer<typeof researchStepApprovalStateSchema>;

const researchReportSourceRefSchema = z.object({
  source_id: z.string().uuid().optional(),
  uri: z.string().trim().min(1).max(4000).optional(),
  title: z.string().trim().min(1).max(500).optional(),
  citation_status: z.enum(['cited', 'no_source', 'pending']),
}).strict().superRefine((source, ctx) => {
  if (source.citation_status === 'cited' && !source.source_id) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['source_id'],
      message: 'cited source reference requires source_id',
    });
  }
});

export const researchReportSchema = z.object({
  research_run_id: z.string().uuid(),
  title: z.string().trim().min(1).max(500),
  research_goal: z.string().trim().min(1).max(4000),
  method_summary: z.string().trim().max(4000).default(''),
  timeline: z.array(z.object({
    phase: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(4000),
    duration: z.string().trim().min(1).max(120).optional(),
  }).strict()).max(100).default([]),
  deliverables: z.array(z.object({
    name: z.string().trim().min(1).max(500),
    format: z.string().trim().min(1).max(160).optional(),
  }).strict()).max(100).default([]),
  capability_orchestration: z.array(z.object({
    actor_type: capabilityTypeSchema,
    actor_id: z.string().trim().min(1).max(160),
    purpose: z.string().trim().min(1).max(2000),
  }).strict()).max(30),
  findings: z.array(z.object({
    statement: z.string().trim().min(1).max(10000),
    source_provenance: z.enum([
      'user_input',
      'knowledge_base',
      'tool_result',
      'llm_inference',
      'pending_human_confirm',
    ]),
    source_refs: z.array(researchReportSourceRefSchema).max(30).default([]),
  }).strict()).min(1).max(100),
}).strict();

export type ResearchReport = z.infer<typeof researchReportSchema>;
