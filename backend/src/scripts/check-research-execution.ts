import assert from 'assert';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { config } from '../config';
import { JWTPayload, UserRole } from '../types';
import { pool, query } from '../utils/db';
import { createResearchRouter } from '../modules/research/transport/researchRoutes';
import { ChatCompletionFn } from '../modules/research/application/structuredCompletion';
import { assertResearchReportSources } from '../modules/research/application/researchReport';
import { researchReportSchema } from '../modules/research/domain/researchSchemas';

type SeedUser = { id: string; username: string; role: UserRole };

function token(user: SeedUser) {
  const payload: JWTPayload = { userId: user.id, username: user.username, role: user.role };
  return jwt.sign(payload, config.jwt.secret);
}

async function loadUser(username: string): Promise<SeedUser> {
  const result = await query('SELECT id, username, role FROM users WHERE username = $1', [username]);
  assert.ok(result.rows[0], `seed user ${username} not found`);
  return result.rows[0];
}

function auth(api: any, authToken: string) {
  return (method: 'get' | 'post', url: string) => api[method](url).set('Authorization', `Bearer ${authToken}`);
}

function planStep(input: {
  stepNo: number;
  node: string;
  actorType: 'skill' | 'tool';
  actorId: string;
  approvalRequired?: boolean;
}) {
  return {
    step_no: input.stepNo,
    for_node: input.node,
    actor_type: input.actorType,
    actor_id: input.actorId,
    purpose: `执行 ${input.actorId}`,
    input_hint: {},
    rationale: 'P1 execution check',
    risk: input.approvalRequired ? 'high' : 'low',
    approval_required: Boolean(input.approvalRequired),
    availability: 'ready',
    degradation_notice: null,
    knowledge_refs: [],
  };
}

async function createPlannedRun(
  projectId: string,
  userId: string,
  marker: string,
  steps: ReturnType<typeof planStep>[]
) {
  const task = {
    original_input: marker,
    task_type: 'competitive_research',
    research_goal: `验证 ${marker}`,
    assumptions: [],
    confirmations: [],
    blocking_issues: [],
  };
  const inserted = await query(
    `
    INSERT INTO research_runs
      (project_id, created_by, original_input, task_type, structured_task,
       plan_snapshot, plan_version, status, approval_state)
    VALUES ($1, $2, $3, 'competitive_research', $4, $5, 1,
            'plan_pending_confirmation', 'pending')
    RETURNING id
    `,
    [
      projectId,
      userId,
      marker,
      JSON.stringify(task),
      JSON.stringify({
        research_run_id: '00000000-0000-4000-8000-000000000000',
        task_type: 'competitive_research',
        plan_version: 1,
        generated_at: new Date().toISOString(),
        plan_summary: `P1 plan for ${marker}`,
        outcome: steps.length ? 'execution_required' : 'no_execution_needed',
        assumptions: [],
        steps,
      }),
    ]
  );
  const runId = inserted.rows[0].id;
  await query(
    `
    UPDATE research_runs
    SET plan_snapshot = jsonb_set(plan_snapshot, '{research_run_id}', to_jsonb($1::text))
    WHERE id = $1
    `,
    [runId]
  );
  const nodes = Array.from(new Set(steps.map((step) => step.for_node)));
  for (const node of nodes) {
    await query(
      `
      INSERT INTO task_decision_states
        (research_run_id, revision_no, node_key, state, reason, final_state)
      VALUES ($1, 1, $2, 'need_execute', 'P1 check', 'need_execute')
      `,
      [runId, node]
    );
  }
  return runId as string;
}

async function waitForRun(
  api: ReturnType<typeof auth>,
  runId: string,
  predicate: (detail: any) => boolean
) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const response = await api('get', `/api/research/runs/${runId}`);
    assert.strictEqual(response.status, 200, JSON.stringify(response.body));
    if (predicate(response.body.data)) return response.body.data;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`research run ${runId} did not reach expected state`);
}

async function main() {
  const admin = await loadUser('admin');
  const otherDesigner = await loadUser('designer2');
  const runIds: string[] = [];
  let projectId: string | null = null;
  const skillCalls = new Map<string, number>();
  const skillCompletion: ChatCompletionFn = async (messages) => {
    const prompt = messages.map((message) => message.content).join('\n');
    const marker = ['retry-failure', 'stuck-recovery', 'skill-success', 'sequential']
      .find((value) => prompt.includes(value)) || 'generic';
    const calls = (skillCalls.get(marker) || 0) + 1;
    skillCalls.set(marker, calls);
    if (marker === 'retry-failure' && calls === 1) throw new Error('injected skill failure token=secret-value');
    return `Skill result for ${marker}, attempt ${calls}`;
  };

  try {
    const project = await query(
      `
      INSERT INTO design_projects (name, description, owner_id, created_by)
      VALUES ($1, 'P1 research execution check', $2, $2)
      RETURNING id
      `,
      [`Research P1 ${Date.now()}`, admin.id]
    );
    const activeProjectId = project.rows[0].id as string;
    projectId = activeProjectId;

    const app = express();
    app.use(express.json());
    app.use('/api/research', createResearchRouter({
      execution: { skillCompletion, skillModelVersion: 'test-skill-model' },
    }));
    const rawApi = request(app);
    const adminApi = auth(rawApi, token(admin));
    const otherApi = auth(rawApi, token(otherDesigner));

    const skillRunId = await createPlannedRun(activeProjectId, admin.id, 'skill-success', [
      planStep({ stepNo: 1, node: 'D5_competitive', actorType: 'skill', actorId: '$competitor-analysis' }),
    ]);
    runIds.push(skillRunId);
    const unauthorized = await rawApi.post(`/api/research/runs/${skillRunId}/confirm`).send({ planVersion: 1 });
    assert.strictEqual(unauthorized.status, 401);
    const forbidden = await otherApi('post', `/api/research/runs/${skillRunId}/confirm`).send({ planVersion: 1 });
    assert.strictEqual(forbidden.status, 403);
    const stale = await adminApi('post', `/api/research/runs/${skillRunId}/confirm`).send({ planVersion: 2 });
    assert.strictEqual(stale.status, 409);

    const confirmations = await Promise.all([
      adminApi('post', `/api/research/runs/${skillRunId}/confirm`).send({ planVersion: 1 }),
      adminApi('post', `/api/research/runs/${skillRunId}/confirm`).send({ planVersion: 1 }),
    ]);
    assert.ok(confirmations.every((response) => response.status === 200));
    assert.deepStrictEqual(
      confirmations.map((response) => response.body.data.created).sort(),
      [false, true],
      'concurrent confirmation must create execution steps exactly once'
    );
    const skillCompleted = await waitForRun(adminApi, skillRunId, (detail) => detail.run.status === 'completed');
    assert.strictEqual(skillCompleted.steps.length, 1);
    assert.strictEqual(skillCompleted.steps[0].status, 'completed');
    assert.ok(skillCompleted.steps[0].manifest_hash);
    assert.ok(skillCompleted.steps[0].prompt_hash);
    assert.strictEqual(skillCompleted.steps[0].model_version, 'test-skill-model');
    assert.strictEqual(skillCompleted.steps[0].tool_run_id, null, 'Skill execution must not create a fake tool run');
    assert.strictEqual(skillCompleted.run.report_snapshot.findings[0].source_provenance, 'llm_inference');

    const toolRunId = await createPlannedRun(activeProjectId, admin.id, 'tool-source', [
      planStep({ stepNo: 1, node: 'D1_research_goal', actorType: 'tool', actorId: '$project.context' }),
    ]);
    runIds.push(toolRunId);
    const toolConfirm = await adminApi('post', `/api/research/runs/${toolRunId}/confirm`).send({ planVersion: 1 });
    assert.strictEqual(toolConfirm.status, 200, JSON.stringify(toolConfirm.body));
    const toolCompleted = await waitForRun(adminApi, toolRunId, (detail) => detail.run.status === 'completed');
    assert.ok(toolCompleted.steps[0].tool_run_id, 'Tool execution keeps the real tool_run id');
    assert.strictEqual(toolCompleted.run.report_snapshot.findings[0].source_provenance, 'tool_result');
    assert.strictEqual(toolCompleted.run.report_snapshot.findings[0].source_refs[0].citation_status, 'cited');
    const timeline = await adminApi('get', `/api/research/runs/${toolRunId}/timeline`);
    assert.strictEqual(timeline.status, 200);
    assert.strictEqual(timeline.body.data.toolRuns.length, 1);
    assert.ok(timeline.body.data.sources.some((source: any) => source.citationStatus === 'cited'));
    assert.ok(timeline.body.data.events.some((event: any) => event.type === 'execution_attempt'));

    const approvalRunId = await createPlannedRun(activeProjectId, admin.id, 'approval', [
      planStep({
        stepNo: 1,
        node: 'D7_output_standard',
        actorType: 'tool',
        actorId: '$project.context',
        approvalRequired: true,
      }),
    ]);
    runIds.push(approvalRunId);
    await adminApi('post', `/api/research/runs/${approvalRunId}/confirm`).send({ planVersion: 1 });
    const waiting = await waitForRun(
      adminApi,
      approvalRunId,
      (detail) => detail.run.status === 'running' && detail.steps[0]?.status === 'waiting_approval'
    );
    const approve = await adminApi(
      'post',
      `/api/research/runs/${approvalRunId}/steps/${waiting.steps[0].id}/approve`
    ).send({});
    assert.strictEqual(approve.status, 200);
    assert.strictEqual(approve.body.data.approval_state, 'approved');
    const approvalCompleted = await waitForRun(adminApi, approvalRunId, (detail) => detail.run.status === 'completed');
    assert.strictEqual(approvalCompleted.steps[0].approved_by, admin.id);

    const sequentialRunId = await createPlannedRun(activeProjectId, admin.id, 'sequential', [
      planStep({ stepNo: 1, node: 'D1_research_goal', actorType: 'skill', actorId: '$competitor-analysis' }),
      planStep({
        stepNo: 2,
        node: 'D7_output_standard',
        actorType: 'tool',
        actorId: '$project.context',
        approvalRequired: true,
      }),
    ]);
    runIds.push(sequentialRunId);
    await adminApi('post', `/api/research/runs/${sequentialRunId}/confirm`).send({ planVersion: 1 });
    const sequentialWaiting = await waitForRun(
      adminApi,
      sequentialRunId,
      (detail) => detail.steps[0]?.status === 'completed' && detail.steps[1]?.status === 'waiting_approval'
    );
    assert.strictEqual(skillCalls.get('sequential'), 1, 'step 1 must execute before step 2 waits for approval');
    await adminApi(
      'post',
      `/api/research/runs/${sequentialRunId}/steps/${sequentialWaiting.steps[1].id}/approve`
    ).send({});
    const sequentialCompleted = await waitForRun(
      adminApi,
      sequentialRunId,
      (detail) => detail.run.status === 'completed'
    );
    assert.deepStrictEqual(
      sequentialCompleted.steps.map((step: any) => step.status),
      ['completed', 'completed']
    );

    const retryRunId = await createPlannedRun(activeProjectId, admin.id, 'retry-failure', [
      planStep({ stepNo: 1, node: 'D5_competitive', actorType: 'skill', actorId: '$competitor-analysis' }),
    ]);
    runIds.push(retryRunId);
    await adminApi('post', `/api/research/runs/${retryRunId}/confirm`).send({ planVersion: 1 });
    const failed = await waitForRun(adminApi, retryRunId, (detail) => detail.run.status === 'failed');
    assert.strictEqual(failed.steps[0].status, 'failed');
    assert.ok(!failed.steps[0].error.includes('secret-value'), 'persisted execution error must redact secrets');
    const retry = await adminApi('post', `/api/research/runs/${retryRunId}/retry`).send({});
    assert.strictEqual(retry.status, 200);
    const retried = await waitForRun(adminApi, retryRunId, (detail) => detail.run.status === 'completed');
    assert.deepStrictEqual(retried.steps.map((step: any) => step.status), ['failed', 'completed']);
    assert.deepStrictEqual(retried.steps.map((step: any) => step.attempt_no), [1, 2]);

    const stuckRunId = await createPlannedRun(activeProjectId, admin.id, 'stuck-recovery', [
      planStep({ stepNo: 1, node: 'D5_competitive', actorType: 'skill', actorId: '$competitor-analysis' }),
    ]);
    runIds.push(stuckRunId);
    await query(
      `
      UPDATE research_runs
      SET status = 'running', approval_state = 'approved', confirmed_plan_version = 1
      WHERE id = $1
      `,
      [stuckRunId]
    );
    await query(
      `
      INSERT INTO research_execution_steps
        (research_run_id, plan_version, step_no, attempt_no, actor_type, actor_id,
         status, approval_state, input_snapshot, started_at)
      VALUES ($1, 1, 1, 1, 'skill', '$competitor-analysis', 'running', 'not_required', $2,
              CURRENT_TIMESTAMP - INTERVAL '10 minutes')
      `,
      [stuckRunId, JSON.stringify({ text: 'stuck-recovery', attachments: [], parameters: {} })]
    );
    const recovered = await adminApi('post', `/api/research/runs/${stuckRunId}/retry`).send({});
    assert.strictEqual(recovered.status, 200);
    const recoveredDetail = await waitForRun(adminApi, stuckRunId, (detail) => detail.run.status === 'completed');
    assert.deepStrictEqual(recoveredDetail.steps.map((step: any) => step.status), ['failed', 'completed']);
    assert.match(recoveredDetail.steps[0].error, /Recovered stale running attempt/);

    const cancelRunId = await createPlannedRun(activeProjectId, admin.id, 'cancel', [
      planStep({
        stepNo: 1,
        node: 'D7_output_standard',
        actorType: 'tool',
        actorId: '$project.context',
        approvalRequired: true,
      }),
    ]);
    runIds.push(cancelRunId);
    await adminApi('post', `/api/research/runs/${cancelRunId}/confirm`).send({ planVersion: 1 });
    await waitForRun(adminApi, cancelRunId, (detail) => detail.steps[0]?.status === 'waiting_approval');
    const cancelled = await adminApi('post', `/api/research/runs/${cancelRunId}/cancel`).send({});
    assert.strictEqual(cancelled.status, 200);
    const cancelledAgain = await adminApi('post', `/api/research/runs/${cancelRunId}/cancel`).send({});
    assert.strictEqual(cancelledAgain.status, 200, 'cancel must be idempotent');
    const cancelledDetail = await waitForRun(adminApi, cancelRunId, (detail) => detail.run.status === 'cancelled');
    assert.strictEqual(cancelledDetail.steps[0].status, 'cancelled');

    const zeroStepRunId = await createPlannedRun(activeProjectId, admin.id, 'zero-step', []);
    runIds.push(zeroStepRunId);
    await adminApi('post', `/api/research/runs/${zeroStepRunId}/confirm`).send({ planVersion: 1 });
    const zeroCompleted = await waitForRun(adminApi, zeroStepRunId, (detail) => detail.run.status === 'completed');
    assert.deepStrictEqual(zeroCompleted.steps, []);
    assert.deepStrictEqual(zeroCompleted.run.report_snapshot.capability_orchestration, []);
    assert.strictEqual(zeroCompleted.run.report_snapshot.findings[0].source_refs[0].citation_status, 'pending');

    const forgedReport = researchReportSchema.parse({
      research_run_id: skillRunId,
      title: 'forged',
      research_goal: 'forged',
      capability_orchestration: [],
      findings: [{
        statement: 'fabricated citation',
        source_provenance: 'tool_result',
        source_refs: [{
          source_id: '11111111-1111-4111-8111-111111111111',
          citation_status: 'cited',
        }],
      }],
    });
    assert.throws(
      () => assertResearchReportSources(forgedReport, new Set()),
      /outside the current run/
    );

    console.log('research execution: ALL CHECKS PASSED');
  } finally {
    if (runIds.length > 0) {
      await query(
        `DELETE FROM artifact_sources WHERE artifact_type = 'research_report' AND artifact_id = ANY($1::text[])`,
        [runIds]
      ).catch(() => undefined);
      await query(
        `DELETE FROM sources WHERE external_source = 'tool_run' AND metadata->>'researchRunId' = ANY($1::text[])`,
        [runIds]
      ).catch(() => undefined);
      const toolRuns = await query(
        `SELECT DISTINCT tool_run_id FROM research_execution_steps WHERE research_run_id = ANY($1::uuid[]) AND tool_run_id IS NOT NULL`,
        [runIds]
      ).catch(() => ({ rows: [] }));
      await query('DELETE FROM research_runs WHERE id = ANY($1::uuid[])', [runIds]).catch(() => undefined);
      const toolRunIds = toolRuns.rows.map((row: any) => row.tool_run_id);
      if (toolRunIds.length > 0) {
        await query('DELETE FROM tool_runs WHERE id = ANY($1::uuid[])', [toolRunIds]).catch(() => undefined);
      }
    }
    if (projectId) {
      await query('DELETE FROM design_projects WHERE id = $1', [projectId]).catch(() => undefined);
    }
    await pool.end();
  }
}

main().catch(async (error) => {
  console.error('FAILED:', error instanceof Error ? error.message : error);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
