import assert from 'assert';
import fs from 'fs';
import path from 'path';
import {
  decisionStateDraftSchema,
  executionPlanDraftSchema,
  researchReportSchema,
  researchTaskDraftSchema,
  researchTaskSchema,
  researchTaskTypeSchema,
} from '../modules/research/domain/researchSchemas';
import { loadDecisionGraph } from '../modules/research/domain/decisionGraph';

const ROOT = path.resolve(__dirname, '../../..');
const SCHEMA_DIR = path.join(ROOT, 'schemas');
const EXAMPLE_DIR = path.join(SCHEMA_DIR, 'examples');

function readJson(filePath: string) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

async function main() {
  const schemaFiles = fs.readdirSync(SCHEMA_DIR).filter((file) => file.endsWith('.schema.json'));
  assert.ok(schemaFiles.length >= 6, `expect at least 6 schemas, got ${schemaFiles.length}`);

  const schemas = new Map<string, any>();
  for (const file of schemaFiles) {
    const schema = readJson(path.join(SCHEMA_DIR, file));
    assert.ok(schema.$id && schema.title, `${file}: missing $id/title`);
    schemas.set(file, schema);
  }

  for (const file of [
    'research-task.schema.json',
    'research-run.schema.json',
    'decision-state.schema.json',
    'execution-plan.schema.json',
    'research-report.schema.json',
  ]) {
    assert.ok(schemas.get(file)?.['x-runtime-authority'], `${file}: missing x-runtime-authority`);
  }

  const taskTypes = researchTaskTypeSchema.options;
  assert.deepStrictEqual(
    schemas.get('research-task.schema.json').properties.task_type.enum,
    taskTypes
  );
  const runTaskTypes = schemas.get('research-run.schema.json').properties.task_type.enum.filter(Boolean);
  assert.deepStrictEqual(runTaskTypes, taskTypes);

  const graph = loadDecisionGraph();
  graph.nodes.forEach((node) => {
    node.applies_to.forEach((taskType) => assert.ok(taskTypes.includes(taskType)));
  });

  const validTask = readJson(path.join(EXAMPLE_DIR, 'research-task.valid.json'));
  const invalidTask = readJson(path.join(EXAMPLE_DIR, 'research-task.invalid.json'));
  assert.ok(researchTaskSchema.safeParse(validTask).success);
  assert.ok(!researchTaskSchema.safeParse(invalidTask).success);
  assert.ok(researchTaskSchema.safeParse({
    original_input: '目标还不明确',
    task_type: 'competitive_research',
    research_goal: null,
    assumptions: [],
    confirmations: [{ key: 'research_goal', question: '本次研究目标是什么?' }],
    blocking_issues: [],
  }).success);
  assert.ok(!researchTaskSchema.safeParse({
    original_input: '目标还不明确',
    task_type: 'competitive_research',
    research_goal: null,
    assumptions: [],
    confirmations: [],
    blocking_issues: [],
  }).success);

  assert.ok(!decisionStateDraftSchema.safeParse({
    research_run_id: '11111111-1111-4111-8111-111111111111',
    node_key: 'D1_research_goal',
    state: 'satisfied',
    reason: '已明确',
  }).success);
  assert.ok(!researchTaskDraftSchema.safeParse({
    original_input: 'must be backend stamped',
    task_type: 'competitive_research',
    research_goal: '目标',
    assumptions: [],
    confirmations: [],
    blocking_issues: [],
  }).success);
  assert.ok(!executionPlanDraftSchema.safeParse({
    plan_summary: '非法计划',
    outcome: 'execution_required',
    generated_at: new Date().toISOString(),
    steps: [],
  }).success);
  assert.ok(executionPlanDraftSchema.safeParse({
    plan_summary: '无需执行额外能力',
    outcome: 'no_execution_needed',
    steps: [],
  }).success);
  assert.ok(researchReportSchema.safeParse({
    research_run_id: '11111111-1111-4111-8111-111111111111',
    title: '零步骤报告',
    research_goal: '确认无需额外执行',
    capability_orchestration: [],
    findings: [{
      statement: '当前计划无需额外执行能力',
      source_provenance: 'pending_human_confirm',
      source_refs: [{ citation_status: 'pending' }],
    }],
  }).success);
  assert.ok(!researchReportSchema.safeParse({
    research_run_id: '11111111-1111-4111-8111-111111111111',
    title: '伪引用报告',
    research_goal: '拒绝伪引用',
    capability_orchestration: [],
    findings: [{
      statement: '没有 source id 却声称 cited',
      source_provenance: 'tool_result',
      source_refs: [{ citation_status: 'cited' }],
    }],
  }).success);

  console.log('research schemas: ALL CHECKS PASSED');
}

main().catch((error) => {
  console.error('FAILED:', error instanceof Error ? error.message : error);
  process.exit(1);
});
