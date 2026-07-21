import { ChatCompletionFn, structuredCompletion } from './structuredCompletion';
import {
  DecisionStateDraft,
  ExecutionPlanSnapshot,
  ResearchTask,
  executionPlanDraftSchema,
  executionPlanSnapshotSchema,
} from '../domain/researchSchemas';
import {
  CapabilityDescriptor,
  availableCapabilities,
} from './capabilityCatalog';
import { ResearchPlanValidationError } from './researchPlanningError';

export type BuildPlanInput = {
  researchRunId: string;
  planVersion: number;
  task: ResearchTask;
  decisions: DecisionStateDraft[];
  decisionTags: Record<string, string[]>;
  capabilities: CapabilityDescriptor[];
  chatCompletion?: ChatCompletionFn;
};

function assertExactExecutionNodes(
  expectedNodes: string[],
  actualNodes: string[]
) {
  if (new Set(actualNodes).size !== actualNodes.length) {
    throw new ResearchPlanValidationError('plan contains duplicate decision nodes');
  }
  if (
    actualNodes.length !== expectedNodes.length
    || expectedNodes.some((nodeKey) => !actualNodes.includes(nodeKey))
  ) {
    throw new ResearchPlanValidationError('plan must cover every execution node exactly once');
  }
}

export async function buildExecutionPlan(input: BuildPlanInput): Promise<ExecutionPlanSnapshot> {
  const executionDecisions = input.decisions.filter((decision) => (
    decision.state === 'need_execute' || decision.state === 'need_approval'
  ));

  if (executionDecisions.length === 0) {
    return executionPlanSnapshotSchema.parse({
      research_run_id: input.researchRunId,
      task_type: input.task.task_type,
      plan_version: input.planVersion,
      generated_at: new Date().toISOString(),
      plan_summary: '当前研究任务不需要执行额外能力。',
      outcome: 'no_execution_needed',
      assumptions: input.task.assumptions,
      steps: [],
    });
  }

  const allAvailableCapabilities = availableCapabilities(input.capabilities);
  const relevantTags = new Set(executionDecisions.flatMap((decision) => (
    input.decisionTags[decision.node_key] || []
  )).map((tag) => tag.toLowerCase()));
  const taggedCapabilities = allAvailableCapabilities.filter((capability) => (
    capability.tags.some((tag) => relevantTags.has(tag))
  ));
  const candidates = taggedCapabilities.length > 0 ? taggedCapabilities : allAvailableCapabilities;
  if (candidates.length === 0) throw new Error('no active research capabilities are available');
  const allowedActorIds = new Set(candidates.map((capability) => capability.id));
  const allowedNodeKeys = new Set(executionDecisions.map((decision) => decision.node_key));
  const constrainedPlanSchema = executionPlanDraftSchema.superRefine((plan, ctx) => {
    plan.steps.forEach((step, index) => {
      if (!allowedActorIds.has(step.actor_id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['steps', index, 'actor_id'],
          message: `unknown or unavailable actor: ${step.actor_id}`,
        });
      }
      if (!allowedNodeKeys.has(step.for_node)) {
        ctx.addIssue({
          code: 'custom',
          path: ['steps', index, 'for_node'],
          message: `invalid execution node: ${step.for_node}`,
        });
      }
    });
    const actualNodes = plan.steps.map((step) => step.for_node);
    if (
      new Set(actualNodes).size !== actualNodes.length
      || actualNodes.length !== allowedNodeKeys.size
      || [...allowedNodeKeys].some((nodeKey) => !actualNodes.includes(nodeKey))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['steps'],
        message: 'plan must cover every execution node exactly once',
      });
    }
  });

  const messages = [{
    role: 'system' as const,
    content: [
      '你是 DesignOS 用研计划生成器。',
      '只能从 capability_candidates 中选择 actor_id。',
      '为每个 execution_decision 生成且只生成一个 step。',
      '只输出 JSON 对象,不得输出 actor_type、risk、approval、availability、系统 id、时间戳或 source id。',
    ].join('\n'),
  }, {
    role: 'user' as const,
    content: JSON.stringify({
      research_task: input.task,
      execution_decisions: executionDecisions.map((decision) => ({
        ...decision,
        related_tags: input.decisionTags[decision.node_key] || [],
      })),
      capability_candidates: candidates.map((capability) => ({
        actor_id: capability.id,
        type: capability.type,
        title: capability.title,
        description: capability.description,
        tags: capability.tags,
        input_schema_summary: capability.input_schema_summary,
      })),
    }),
  }];

  const draft = await structuredCompletion(messages, constrainedPlanSchema, {
    chatCompletion: input.chatCompletion,
    retries: 1,
  });
  if (draft.outcome !== 'execution_required') {
    throw new ResearchPlanValidationError('plan outcome must be execution_required when execution nodes exist');
  }

  assertExactExecutionNodes(
    executionDecisions.map((decision) => decision.node_key),
    draft.steps.map((step) => step.for_node)
  );

  const capabilityById = new Map(candidates.map((capability) => [capability.id, capability]));
  const decisionByNode = new Map(executionDecisions.map((decision) => [decision.node_key, decision]));
  const steps = draft.steps.map((step, index) => {
    const capability = capabilityById.get(step.actor_id);
    if (!capability) throw new ResearchPlanValidationError(`plan selected unknown or unavailable actor: ${step.actor_id}`);
    const decision = decisionByNode.get(step.for_node);
    if (!decision) throw new ResearchPlanValidationError(`plan selected invalid decision node: ${step.for_node}`);

    return {
      step_no: index + 1,
      for_node: step.for_node,
      actor_type: capability.type,
      actor_id: capability.id,
      purpose: step.purpose,
      input_hint: step.input_hint,
      rationale: step.rationale,
      risk: capability.risk,
      approval_required: capability.risk === 'high' || decision.state === 'need_approval',
      availability: capability.availability,
      degradation_notice: capability.availability === 'degraded'
        ? capability.degradation_notice
        : null,
      knowledge_refs: [],
    };
  });

  return executionPlanSnapshotSchema.parse({
    research_run_id: input.researchRunId,
    task_type: input.task.task_type,
    plan_version: input.planVersion,
    generated_at: new Date().toISOString(),
    plan_summary: draft.plan_summary,
    outcome: draft.outcome,
    assumptions: input.task.assumptions,
    steps,
  });
}
