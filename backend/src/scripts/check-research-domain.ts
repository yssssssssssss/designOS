import assert from 'assert';
import {
  decisionStateDraftSchema,
  executionPlanDraftSchema,
  executionPlanSnapshotSchema,
  persistedDecisionStateSchema,
  researchTaskSchema,
} from '../modules/research/domain/researchSchemas';
import {
  getEligibleNodes,
  loadDecisionGraph,
  parseDecisionGraph,
} from '../modules/research/domain/decisionGraph';
import {
  assertResearchRunTransition,
  canResearchRunTransition,
  ResearchRunTransitionError,
} from '../modules/research/domain/researchRun';
import {
  availableCapabilities,
  buildCapabilityCatalog,
} from '../modules/research/application/capabilityCatalog';
import {
  planResearchRun,
  ResearchPlanningNeedsInputError,
} from '../modules/research/application/researchPlanner';
import { ChatCompletionFn } from '../modules/research/application/structuredCompletion';
import { listTools } from '../services/toolRegistry';
import { listMarkdownSkills } from '../services/markdownSkillRegistry';

const runId = '11111111-1111-4111-8111-111111111111';

function validTask() {
  return researchTaskSchema.parse({
    original_input: '对标直播竞品体验',
    task_type: 'competitive_research',
    research_goal: '比较直播竞品核心体验链路',
    assumptions: [],
    confirmations: [],
    blocking_issues: [],
  });
}

function validDecisions() {
  return ['D1_research_goal', 'D7_output_standard', 'D5_competitive'].map((nodeKey) => (
    persistedDecisionStateSchema.parse({
      research_run_id: runId,
      revision_no: 1,
      node_key: nodeKey,
      state: 'need_execute',
      reason: '需要补充分析',
      confidence: 0.8,
      user_override: null,
      final_state: 'need_execute',
    })
  ));
}

function validPlan() {
  return executionPlanSnapshotSchema.parse({
    research_run_id: runId,
    task_type: 'competitive_research',
    plan_version: 1,
    generated_at: new Date().toISOString(),
    plan_summary: '完成竞品体验对标',
    outcome: 'execution_required',
    assumptions: [],
    steps: [{
      step_no: 1,
      for_node: 'D5_competitive',
      actor_type: 'skill',
      actor_id: '$competitor-analysis',
      purpose: '分析竞品差异',
      input_hint: {},
      rationale: '该能力与竞品分析匹配',
      risk: 'low',
      approval_required: false,
      availability: 'ready',
      degradation_notice: null,
      knowledge_refs: [],
    }],
  });
}

function expectTransitionError(run: () => void) {
  let error: unknown;
  try {
    run();
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof ResearchRunTransitionError);
}

function fakeChat(outputs: string[]): ChatCompletionFn & { calls: number } {
  const fn: any = async () => {
    const output = outputs[Math.min(fn.calls, outputs.length - 1)];
    fn.calls += 1;
    return output;
  };
  fn.calls = 0;
  return fn;
}

async function main() {
  const graph = loadDecisionGraph();
  assert.deepStrictEqual(
    new Set(getEligibleNodes('competitive_research', graph).map((node) => node.key)),
    new Set(['D1_research_goal', 'D5_competitive', 'D7_output_standard'])
  );
  assert.strictEqual(getEligibleNodes('user_research_planning', graph).length, 7);
  const vocKeys = getEligibleNodes('voc_diagnosis', graph).map((node) => node.key);
  assert.ok(!vocKeys.includes('D4_eye_tracking'));
  assert.ok(!vocKeys.includes('D5_competitive'));

  assert.throws(() => parseDecisionGraph('nodes:\n  - key: duplicate'));
  assert.throws(() => parseDecisionGraph(`
nodes:
  - key: D1
    question: one
    applies_to: [competitive_research]
    tier: core
    trigger_conditions: [always]
    related_tags: [research]
  - key: D1
    question: two
    applies_to: [competitive_research]
    tier: core
    trigger_conditions: [always]
    related_tags: [research]
`));

  assert.ok(researchTaskSchema.safeParse({
    original_input: '需要先明确目标',
    task_type: 'competitive_research',
    research_goal: null,
    assumptions: [],
    confirmations: [{ key: 'research_goal', question: '本次研究目标是什么?' }],
    blocking_issues: [],
  }).success);
  assert.ok(!researchTaskSchema.safeParse({
    original_input: '需要先明确目标',
    task_type: 'competitive_research',
    research_goal: null,
    assumptions: [],
    confirmations: [],
    blocking_issues: [],
  }).success);

  assert.ok(!decisionStateDraftSchema.safeParse({
    research_run_id: runId,
    node_key: 'D1_research_goal',
    state: 'satisfied',
    reason: '已满足',
  }).success);
  assert.ok(!executionPlanDraftSchema.safeParse({
    plan_summary: 'bad system fields',
    outcome: 'execution_required',
    steps: [{
      for_node: 'D5_competitive',
      actor_id: '$competitor-analysis',
      purpose: '分析',
      input_hint: {},
      rationale: '匹配',
      risk: 'low',
    }],
  }).success);
  assert.ok(executionPlanDraftSchema.safeParse({
    plan_summary: '无需执行',
    outcome: 'no_execution_needed',
    steps: [],
  }).success);

  const transitionContext = {
    structuredTask: validTask(),
    decisionStates: validDecisions(),
    expectedDecisionNodeKeys: ['D1_research_goal', 'D5_competitive', 'D7_output_standard'],
    planSnapshot: validPlan(),
  };
  assert.doesNotThrow(() => assertResearchRunTransition('draft', 'plan_pending_confirmation', transitionContext));
  expectTransitionError(() => assertResearchRunTransition('draft', 'plan_pending_confirmation', {
    ...transitionContext,
    planSnapshot: null,
  }));
  expectTransitionError(() => assertResearchRunTransition('draft', 'running', transitionContext));
  assert.ok(canResearchRunTransition('plan_pending_confirmation', 'confirmed', {
    approvalState: 'approved',
    planVersion: 1,
    confirmedPlanVersion: 1,
  }));
  assert.ok(!canResearchRunTransition('confirmed', 'running', {
    approvalState: 'approved',
    planVersion: 2,
    confirmedPlanVersion: 1,
  }));
  assert.ok(canResearchRunTransition('running', 'failed', { hasFailedStep: true }));
  assert.ok(canResearchRunTransition('running', 'completed', { allRequiredStepsSettled: true }));
  assert.ok(canResearchRunTransition('failed', 'plan_pending_confirmation', {
    ...transitionContext,
    approvalState: 'pending',
    planVersion: 2,
    confirmedPlanVersion: 1,
  }));
  assert.ok(!canResearchRunTransition('failed', 'plan_pending_confirmation', {
    ...transitionContext,
    approvalState: 'pending',
    planVersion: 1,
    confirmedPlanVersion: 1,
  }));
  assert.ok(!canResearchRunTransition('failed', 'plan_pending_confirmation', {
    ...transitionContext,
    approvalState: 'approved',
    planVersion: 2,
    confirmedPlanVersion: 1,
  }));

  const tools = listTools();
  const skills = await listMarkdownSkills({ includeDisabled: true });
  const runtimeStatuses: any = {
    generatedAt: new Date().toISOString(),
    tools: tools.map((tool) => ({
      command: tool.command,
      title: tool.title,
      status: tool.command.startsWith('$oxygen.')
        ? 'unavailable'
        : tool.command.startsWith('$research.') ? 'degraded' : 'ready',
      message: tool.command.startsWith('$research.') ? 'Using local fallback' : 'Ready',
      dependencies: [],
    })),
    dependencies: {
      oxygen: null,
      researchTools: { ready: false, baseUrlConfigured: false, timeoutMs: 1000 },
    },
  };
  const catalog = await buildCapabilityCatalog({ tools, skills, runtimeStatuses });
  const competitorSkill = catalog.find((capability) => capability.id === '$competitor-analysis');
  assert.ok(competitorSkill);
  assert.ok(competitorSkill?.tags.includes('competitor'));
  assert.ok(!availableCapabilities(catalog).some((capability) => capability.id === '$oxygen.search'));
  assert.ok(availableCapabilities(catalog).some((capability) => capability.id === '$research.experience'));
  await assert.rejects(
    () => buildCapabilityCatalog({
      tools,
      skills: [{ ...skills[0], command: '$research.experience' }],
      runtimeStatuses,
    }),
    /ids must be globally unique/
  );

  const plannerChat = fakeChat([
    JSON.stringify({
      task_type: 'competitive_research',
      research_goal: '比较直播竞品核心体验链路',
      assumptions: [],
      confirmations: [],
      blocking_issues: [],
    }),
    JSON.stringify({
      decisions: [
        { node_key: 'D1_research_goal', state: 'satisfied', reason: '目标明确' },
        { node_key: 'D7_output_standard', state: 'satisfied', reason: '输出明确' },
        { node_key: 'D5_competitive', state: 'need_execute', reason: '需要竞品分析' },
      ],
    }),
    JSON.stringify({
      plan_summary: '执行竞品分析',
      outcome: 'execution_required',
      steps: [{
        for_node: 'D5_competitive',
        actor_id: '$does-not-exist',
        purpose: '分析竞品',
        input_hint: {},
        rationale: '错误能力用于验证重试',
      }],
    }),
    JSON.stringify({
      plan_summary: '执行竞品分析',
      outcome: 'execution_required',
      steps: [{
        for_node: 'D5_competitive',
        actor_id: '$competitor-analysis',
        purpose: '分析竞品',
        input_hint: {},
        rationale: '竞品分析 Skill 与节点匹配',
      }],
    }),
  ]);
  const preview = await planResearchRun({
    researchRunId: runId,
    originalInput: '对标直播竞品体验',
    planVersion: 1,
    capabilities: catalog,
    chatCompletion: plannerChat,
  });
  assert.strictEqual(plannerChat.calls, 4, 'unknown actor should trigger one structured retry');
  assert.strictEqual(preview.plan.steps[0].actor_type, 'skill');
  assert.strictEqual(preview.plan.steps[0].risk, 'low');
  assert.strictEqual(preview.plan.steps[0].approval_required, false);

  const needsInputChat = fakeChat([JSON.stringify({
    task_type: 'competitive_research',
    research_goal: null,
    assumptions: [],
    confirmations: [{ key: 'research_goal', question: '本次研究目标是什么?' }],
    blocking_issues: [],
  })]);
  let needsInputError: unknown;
  try {
    await planResearchRun({
      researchRunId: runId,
      originalInput: '随便看看竞品',
      planVersion: 1,
      capabilities: catalog,
      chatCompletion: needsInputChat,
    });
  } catch (error) {
    needsInputError = error;
  }
  assert.ok(needsInputError instanceof ResearchPlanningNeedsInputError);

  console.log('research domain: ALL CHECKS PASSED');
}

main().catch((error) => {
  console.error('FAILED:', error instanceof Error ? error.message : error);
  process.exit(1);
});
