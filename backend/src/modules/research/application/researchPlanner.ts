import { getEligibleNodes } from '../domain/decisionGraph';
import {
  DecisionStateDraft,
  ExecutionPlanSnapshot,
  ResearchTask,
  decisionStateBatchSchema,
  researchTaskDraftSchema,
  researchTaskSchema,
} from '../domain/researchSchemas';
import { CapabilityDescriptor } from './capabilityCatalog';
import { buildExecutionPlan } from './planBuilder';
import { ChatCompletionFn, structuredCompletion } from './structuredCompletion';
import { ResearchPlanValidationError } from './researchPlanningError';

export class ResearchPlanningNeedsInputError extends Error {
  readonly task: ResearchTask;

  constructor(message: string, task: ResearchTask) {
    super(message);
    this.name = 'ResearchPlanningNeedsInputError';
    this.task = task;
  }
}

export type ResearchPlanPreview = {
  task: ResearchTask;
  decisions: DecisionStateDraft[];
  plan: ExecutionPlanSnapshot;
  eligibleNodeKeys: string[];
};

export type ResearchPlannerInput = {
  researchRunId: string;
  originalInput: string;
  planVersion: number;
  capabilities: CapabilityDescriptor[];
  chatCompletion?: ChatCompletionFn;
};

function assertExactDecisionSet(expectedKeys: string[], decisions: DecisionStateDraft[]) {
  const actualKeys = decisions.map((decision) => decision.node_key);
  if (new Set(actualKeys).size !== actualKeys.length) {
    throw new ResearchPlanValidationError('decision evaluation contains duplicate node keys');
  }
  if (
    actualKeys.length !== expectedKeys.length
    || expectedKeys.some((key) => !actualKeys.includes(key))
  ) {
    throw new ResearchPlanValidationError('decision evaluation must cover every eligible node exactly once');
  }
}

export async function planResearchRun(input: ResearchPlannerInput): Promise<ResearchPlanPreview> {
  const taskDraft = await structuredCompletion([{
    role: 'system',
    content: [
      '你是 DesignOS 用研任务理解器。',
      '将用户输入转换为 ResearchTask draft JSON。',
      '不得输出 original_input,原始输入由后端保存。',
      '研究目标缺失时 research_goal 必须为 null,并在 confirmations 中加入 key=research_goal。',
      '不得用“待确认”“未知”等占位字符串伪装研究目标。',
    ].join('\n'),
  }, {
    role: 'user',
    content: input.originalInput,
  }], researchTaskDraftSchema, {
    chatCompletion: input.chatCompletion,
    retries: 1,
  });
  const task = researchTaskSchema.parse({ original_input: input.originalInput, ...taskDraft });

  if (task.research_goal === null || task.blocking_issues.length > 0) {
    throw new ResearchPlanningNeedsInputError('research task requires user confirmation before planning', task);
  }

  const eligibleNodes = [...getEligibleNodes(task.task_type)];
  const eligibleNodeKeys = eligibleNodes.map((node) => node.key);
  const eligibleNodeKeySet = new Set(eligibleNodeKeys);
  const constrainedDecisionBatchSchema = decisionStateBatchSchema.superRefine((batch, ctx) => {
    const actualKeys = batch.decisions.map((decision) => decision.node_key);
    if (
      new Set(actualKeys).size !== actualKeys.length
      || actualKeys.length !== eligibleNodeKeySet.size
      || [...eligibleNodeKeySet].some((nodeKey) => !actualKeys.includes(nodeKey))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['decisions'],
        message: 'decisions must cover every eligible node exactly once',
      });
    }
  });
  const decisionBatch = await structuredCompletion([{
    role: 'system',
    content: [
      '你是 DesignOS 用研决策节点评估器。',
      '必须为每个 eligible_node 返回且只返回一个 decision。',
      '只输出 JSON 对象,不得输出 research_run_id、final_state、user_override 或时间戳。',
    ].join('\n'),
  }, {
    role: 'user',
    content: JSON.stringify({ research_task: task, eligible_nodes: eligibleNodes }),
  }], constrainedDecisionBatchSchema, {
    chatCompletion: input.chatCompletion,
    retries: 1,
  });
  assertExactDecisionSet(eligibleNodeKeys, decisionBatch.decisions);

  const plan = await buildExecutionPlan({
    researchRunId: input.researchRunId,
    planVersion: input.planVersion,
    task,
    decisions: decisionBatch.decisions,
    decisionTags: Object.fromEntries(eligibleNodes.map((node) => [node.key, [...node.related_tags]])),
    capabilities: input.capabilities,
    chatCompletion: input.chatCompletion,
  });

  return {
    task,
    decisions: decisionBatch.decisions,
    plan,
    eligibleNodeKeys,
  };
}
