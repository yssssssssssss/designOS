import assert from 'assert';
import request from 'supertest';
import { z } from 'zod';
import { app } from '../app';
import { pool, query, runWithRollback } from '../utils/db';

const loginResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    token: z.string(),
    user: z.object({ id: z.string() }),
  }),
});

const workRunItemSchema = z.object({
  id: z.string(),
  kind: z.enum(['tool_run', 'research_run', 'meeting_candidate']),
  status: z.string(),
  actions: z.object({
    detail: z.string(),
    confirm: z.string().optional(),
  }),
});

const listWorkRunsResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    items: z.array(workRunItemSchema),
  }),
});

const detailWorkRunResponseSchema = z.object({
  success: z.literal(true),
  data: workRunItemSchema,
});

async function main() {
  const api = request.agent(app);

  await runWithRollback(async () => {
    const login = await api
      .post('/api/auth/login')
      .send({ username: 'admin', password: '1111' });
    assert.equal(login.status, 200);
    const loginBody = loginResponseSchema.parse(login.body);
    const token = loginBody.data.token;
    const userId = loginBody.data.user.id;

    const projectResult = await query(
      `
      INSERT INTO design_projects (name, description, owner_id, created_by)
      VALUES ($1, $2, $3, $4)
      RETURNING id
      `,
      ['Project work runs API', 'Project work run aggregation test.', userId, userId]
    );
    const projectId = String(projectResult.rows[0].id);

    const toolResult = await query(
      `
      INSERT INTO tool_runs (command, title, status, input, result, project_id, created_by)
      VALUES ($1, $2, 'requires_confirmation', $3, $4, $5, $6)
      RETURNING id
      `,
      [
        '$system.info',
        '系统信息',
        JSON.stringify({ text: '当前配置' }),
        JSON.stringify({ summary: '已完成。' }),
        projectId,
        userId,
      ]
    );
    const toolRunId = String(toolResult.rows[0].id);

    const researchResult = await query(
      `
      INSERT INTO research_runs (project_id, original_input, task_type, status, approval_state, created_by)
      VALUES ($1, $2, 'user_research_planning', 'plan_pending_confirmation', 'pending', $3)
      RETURNING id
      `,
      [projectId, '调研目标用户的决策过程', userId]
    );
    const researchRunId = String(researchResult.rows[0].id);

    const goalResult = await query(
      `
      INSERT INTO meeting_goals (project_id, title, objective, created_by)
      VALUES ($1, $2, $3, $4)
      RETURNING id
      `,
      [projectId, '研究结论同步', '确认研究任务和行动项。', userId]
    );
    const goalId = String(goalResult.rows[0].id);

    const meetingResult = await query(
      `
      INSERT INTO meetings (project_id, goal_id, title, created_by)
      VALUES ($1, $2, $3, $4)
      RETURNING id
      `,
      [projectId, goalId, '研究同步会', userId]
    );
    const meetingId = String(meetingResult.rows[0].id);

    const candidateResult = await query(
      `
      INSERT INTO meeting_memory_update_candidates
        (project_id, meeting_id, type, title, content, source_ids, confidence, created_by)
      VALUES ($1, $2, 'action_item', $3, $4, '{}', 0.8, $5)
      RETURNING id
      `,
      [projectId, meetingId, '补充用户访谈', '补充三个用户访谈样本。', userId]
    );
    const candidateId = String(candidateResult.rows[0].id);

    const listed = await api
      .get(`/api/design-projects/${projectId}/work-runs`)
      .set('Authorization', `Bearer ${token}`)
      .query({ limit: 20 });

    assert.equal(listed.status, 200, JSON.stringify(listed.body));
    const listBody = listWorkRunsResponseSchema.parse(listed.body);
    assert.equal(listBody.data.items.length, 3);

    const toolRun = listBody.data.items.find((item) => item.id === `tool_run:${toolRunId}`);
    const researchRun = listBody.data.items.find((item) => item.id === `research_run:${researchRunId}`);
    const meetingCandidate = listBody.data.items.find((item) => item.id === `meeting_candidate:${candidateId}`);

    assert.ok(toolRun);
    assert.equal(toolRun.kind, 'tool_run');
    assert.equal(toolRun.status, 'waiting_confirmation');
    assert.equal(toolRun.actions.confirm, `/api/tools/runs/${toolRunId}/confirm`);

    assert.ok(researchRun);
    assert.equal(researchRun.kind, 'research_run');
    assert.equal(researchRun.status, 'waiting_confirmation');
    assert.equal(researchRun.actions.confirm, undefined);

    assert.ok(meetingCandidate);
    assert.equal(meetingCandidate.kind, 'meeting_candidate');
    assert.equal(meetingCandidate.status, 'waiting_confirmation');
    assert.equal(
      meetingCandidate.actions.confirm,
      `/api/meetings/${meetingId}/memory-updates/${candidateId}/confirm`
    );

    const detail = await api
      .get(`/api/design-projects/${projectId}/work-runs/tool_run:${toolRunId}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(detail.status, 200, JSON.stringify(detail.body));
    const detailBody = detailWorkRunResponseSchema.parse(detail.body);
    assert.equal(detailBody.data.id, `tool_run:${toolRunId}`);

    const invalidId = await api
      .get(`/api/design-projects/${projectId}/work-runs/tool_run:not-a-uuid`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(invalidId.status, 400);
  });

  await pool.end();
  console.log('Project work runs API passed');
}

main().catch(async (error: unknown) => {
  console.error(error);
  await pool.end();
  process.exit(1);
});
