import assert from 'assert';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { config } from '../config';
import { JWTPayload, UserRole } from '../types';
import { pool, query } from '../utils/db';
import { createResearchRouter } from '../modules/research/transport/researchRoutes';
import { ChatCompletionFn } from '../modules/research/application/structuredCompletion';
import { listTools } from '../services/toolRegistry';

function fakeChat(outputs: string[]): ChatCompletionFn & { calls: number } {
  const fn: any = async () => {
    const output = outputs[Math.min(fn.calls, outputs.length - 1)];
    fn.calls += 1;
    return output;
  };
  fn.calls = 0;
  return fn;
}

function token(userId: string, username: string, role: UserRole) {
  const payload: JWTPayload = { userId, username, role };
  return jwt.sign(payload, config.jwt.secret);
}

async function createUser(suffix: string, role: UserRole) {
  const result = await query(
    `
    INSERT INTO users (username, email, password_hash, display_name, role)
    VALUES ($1, $2, 'test', $3, $4)
    RETURNING id, username, role
    `,
    [`research_${role}_${suffix}`, `research_${role}_${suffix}@example.com`, `Research ${role}`, role]
  );
  return result.rows[0];
}

function auth(api: any, authToken: string) {
  return (method: 'get' | 'post', url: string) => api[method](url).set('Authorization', `Bearer ${authToken}`);
}

async function main() {
  const createdUserIds: string[] = [];
  const createdProjectIds: string[] = [];
  const createdSessionIds: string[] = [];
  try {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    const designer = await createUser(suffix, 'designer');
    const otherDesigner = await createUser(`${suffix}_other`, 'designer');
    const requester = await createUser(suffix, 'requester');
    const admin = await createUser(suffix, 'admin');
    createdUserIds.push(designer.id, otherDesigner.id, requester.id, admin.id);

    const projectResult = await query(
      `
      INSERT INTO design_projects (name, description, owner_id, created_by)
      VALUES ('Research API project', 'P0 research API check', $1, $1)
      RETURNING id
      `,
      [designer.id]
    );
    const projectId = projectResult.rows[0].id;
    createdProjectIds.push(projectId);
    const otherProjectResult = await query(
      `
      INSERT INTO design_projects (name, description, owner_id, created_by)
      VALUES ('Research API other project', 'Session mismatch control', $1, $1)
      RETURNING id
      `,
      [designer.id]
    );
    const otherProjectId = otherProjectResult.rows[0].id;
    createdProjectIds.push(otherProjectId);

    const sessionResult = await query(
      `
      INSERT INTO chat_sessions (user_id, session_type, title, metadata)
      VALUES ($1, 'general', 'Research API session', $2)
      RETURNING id
      `,
      [designer.id, { designProjectId: projectId }]
    );
    const sessionId = sessionResult.rows[0].id;
    createdSessionIds.push(sessionId);
    const otherSessionResult = await query(
      `
      INSERT INTO chat_sessions (user_id, session_type, title, metadata)
      VALUES ($1, 'general', 'Research API other session', $2)
      RETURNING id
      `,
      [designer.id, { designProjectId: otherProjectId }]
    );
    const otherSessionId = otherSessionResult.rows[0].id;
    createdSessionIds.push(otherSessionId);

    const outputs = [
      {
        task_type: 'competitive_research',
        research_goal: '比较直播竞品核心体验链路',
        assumptions: [],
        confirmations: [],
        blocking_issues: [],
      },
      {
        decisions: [
          { node_key: 'D1_research_goal', state: 'satisfied', reason: '目标明确' },
          { node_key: 'D7_output_standard', state: 'satisfied', reason: '输出明确' },
          { node_key: 'D5_competitive', state: 'need_execute', reason: '需要竞品分析' },
        ],
      },
      {
        plan_summary: '执行竞品体验分析',
        outcome: 'execution_required',
        steps: [{
          for_node: 'D5_competitive',
          actor_id: '$competitor-analysis',
          purpose: '分析竞品体验差异',
          input_hint: {},
          rationale: '竞品分析 Skill 与节点匹配',
        }],
      },
      {
        task_type: 'competitive_research',
        research_goal: null,
        assumptions: [],
        confirmations: [{ key: 'research_goal', question: '本次研究目标是什么?' }],
        blocking_issues: [],
      },
      {
        task_type: 'competitive_research',
        research_goal: '验证节点集合失败不会落脏数据',
        assumptions: [],
        confirmations: [],
        blocking_issues: [],
      },
      {
        decisions: [{ node_key: 'D1_research_goal', state: 'satisfied', reason: '只返回一个节点' }],
      },
      {
        decisions: [{ node_key: 'D1_research_goal', state: 'satisfied', reason: '重试仍只返回一个节点' }],
      },
      {
        task_type: 'competitive_research',
        research_goal: '验证数据库冲突会回滚全部计划写入',
        assumptions: [],
        confirmations: [],
        blocking_issues: [],
      },
      {
        decisions: [
          { node_key: 'D1_research_goal', state: 'satisfied', reason: '目标明确' },
          { node_key: 'D7_output_standard', state: 'satisfied', reason: '输出明确' },
          { node_key: 'D5_competitive', state: 'need_execute', reason: '需要竞品分析' },
        ],
      },
      {
        plan_summary: '事务回滚计划',
        outcome: 'execution_required',
        steps: [{
          for_node: 'D5_competitive',
          actor_id: '$competitor-analysis',
          purpose: '分析竞品',
          input_hint: {},
          rationale: '匹配节点',
        }],
      },
    ].map((output) => JSON.stringify(output));
    const chat = fakeChat(outputs);
    const tools = listTools();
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

    const app = express();
    app.use(express.json());
    app.use('/api/research', createResearchRouter({
      chatCompletion: chat,
      capabilityCatalog: { runtimeStatuses },
    }));
    const api = request(app);
    const designerToken = token(designer.id, designer.username, 'designer');
    const otherDesignerToken = token(otherDesigner.id, otherDesigner.username, 'designer');
    const requesterToken = token(requester.id, requester.username, 'requester');
    const adminToken = token(admin.id, admin.username, 'admin');
    const designerApi = auth(api, designerToken);
    const otherDesignerApi = auth(api, otherDesignerToken);
    const requesterApi = auth(api, requesterToken);
    const adminApi = auth(api, adminToken);

    const unauthorized = await api.post('/api/research/runs').send({
      projectId,
      originalInput: 'unauthorized',
    });
    assert.strictEqual(unauthorized.status, 401);

    const requesterDenied = await requesterApi('post', '/api/research/runs').send({
      projectId,
      originalInput: 'requester denied',
    });
    assert.strictEqual(requesterDenied.status, 403);

    const otherDesignerDenied = await otherDesignerApi('post', '/api/research/runs').send({
      projectId,
      originalInput: 'other designer denied',
    });
    assert.strictEqual(otherDesignerDenied.status, 403);

    const mismatchedSession = await designerApi('post', '/api/research/runs').send({
      projectId,
      chatSessionId: otherSessionId,
      originalInput: 'session mismatch',
    });
    assert.strictEqual(mismatchedSession.status, 400);

    const originalInput = '  对标直播竞品体验\n';
    const created = await designerApi('post', '/api/research/runs').send({
      projectId,
      chatSessionId: sessionId,
      originalInput,
    });
    assert.strictEqual(created.status, 201);
    assert.strictEqual(created.body.data.status, 'draft');
    assert.strictEqual(created.body.data.original_input, originalInput);
    const runId = created.body.data.id;

    const deniedRead = await otherDesignerApi('get', `/api/research/runs/${runId}`);
    assert.strictEqual(deniedRead.status, 403);
    const adminRead = await adminApi('get', `/api/research/runs/${runId}`);
    assert.strictEqual(adminRead.status, 200);

    const toolCountBefore = await query('SELECT COUNT(*)::int AS count FROM tool_runs');
    const generated = await designerApi('post', `/api/research/runs/${runId}/generate-plan`).send({});
    assert.strictEqual(generated.status, 200, JSON.stringify(generated.body));
    assert.strictEqual(generated.body.data.run.status, 'plan_pending_confirmation');
    assert.strictEqual(generated.body.data.run.plan_version, 1);
    assert.strictEqual(generated.body.data.run.structured_task.original_input, originalInput);
    assert.strictEqual(generated.body.data.decisions.length, 3);
    assert.strictEqual(generated.body.data.run.plan_snapshot.steps[0].actor_type, 'skill');
    const toolCountAfter = await query('SELECT COUNT(*)::int AS count FROM tool_runs');
    assert.strictEqual(toolCountAfter.rows[0].count, toolCountBefore.rows[0].count);

    const duplicateGenerate = await designerApi('post', `/api/research/runs/${runId}/generate-plan`).send({});
    assert.strictEqual(duplicateGenerate.status, 409);

    const needsInputRun = await designerApi('post', '/api/research/runs').send({
      projectId,
      originalInput: '随便看看竞品',
    });
    const needsInput = await designerApi('post', `/api/research/runs/${needsInputRun.body.data.id}/generate-plan`).send({});
    assert.strictEqual(needsInput.status, 422);
    assert.strictEqual(needsInput.body.data.structuredTask.research_goal, null);
    const needsInputDetail = await designerApi('get', `/api/research/runs/${needsInputRun.body.data.id}`);
    assert.strictEqual(needsInputDetail.body.data.run.status, 'draft');
    assert.strictEqual(needsInputDetail.body.data.decisions.length, 0);

    const invalidDecisionRun = await designerApi('post', '/api/research/runs').send({
      projectId,
      originalInput: '缺节点测试',
    });
    const invalidDecision = await designerApi(
      'post',
      `/api/research/runs/${invalidDecisionRun.body.data.id}/generate-plan`
    ).send({});
    assert.strictEqual(invalidDecision.status, 502);
    const invalidDecisionDetail = await designerApi('get', `/api/research/runs/${invalidDecisionRun.body.data.id}`);
    assert.strictEqual(invalidDecisionDetail.body.data.run.status, 'draft');
    assert.strictEqual(invalidDecisionDetail.body.data.decisions.length, 0);

    const rollbackRun = await designerApi('post', '/api/research/runs').send({
      projectId,
      originalInput: '事务回滚测试',
    });
    const rollbackRunId = rollbackRun.body.data.id;
    await query(
      `
      INSERT INTO task_decision_states
        (research_run_id, revision_no, node_key, state, reason, final_state)
      VALUES ($1, 1, 'D1_research_goal', 'satisfied', 'preexisting conflict', 'satisfied')
      `,
      [rollbackRunId]
    );
    const rollbackResult = await designerApi('post', `/api/research/runs/${rollbackRunId}/generate-plan`).send({});
    assert.strictEqual(rollbackResult.status, 500);
    const rollbackDetail = await designerApi('get', `/api/research/runs/${rollbackRunId}`);
    assert.strictEqual(rollbackDetail.body.data.run.status, 'draft');
    assert.strictEqual(rollbackDetail.body.data.run.plan_version, 0);
    assert.strictEqual(rollbackDetail.body.data.decisions.length, 1);

    console.log('research API: ALL CHECKS PASSED');
  } finally {
    if (createdProjectIds.length > 0) {
      await query('DELETE FROM research_runs WHERE project_id = ANY($1::uuid[])', [createdProjectIds]);
    }
    if (createdSessionIds.length > 0) {
      await query('DELETE FROM chat_sessions WHERE id = ANY($1::uuid[])', [createdSessionIds]);
    }
    if (createdProjectIds.length > 0) {
      await query('DELETE FROM design_projects WHERE id = ANY($1::uuid[])', [createdProjectIds]);
    }
    if (createdUserIds.length > 0) {
      await query('DELETE FROM users WHERE id = ANY($1::uuid[])', [createdUserIds]);
    }
  }
}

main()
  .then(() => pool.end())
  .catch(async (error) => {
    console.error('FAILED:', error instanceof Error ? error.message : error);
    await pool.end();
    process.exit(1);
  });
