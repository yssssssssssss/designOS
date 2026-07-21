import assert from 'assert';
import request from 'supertest';
import { app } from '../app';
import { pool, query, runWithRollback } from '../utils/db';

async function loginAdmin(api: any) {
  const login = await api
    .post('/api/auth/login')
    .send({ username: 'admin', password: '1111' });

  assert.equal(login.status, 200);
  assert.equal(login.body.success, true);

  return {
    token: login.body.data.token as string,
    userId: login.body.data.user.id as string,
  };
}

async function main() {
  const api = request.agent(app);

  await runWithRollback(async () => {
    const { token, userId } = await loginAdmin(api);

    const projectResult = await query(
      `
      INSERT INTO design_projects (name, description, owner_id, created_by)
      VALUES ($1, $2, $3, $4)
      RETURNING id
      `,
      ['Agent activity smoke project', 'API smoke project for agent activity.', userId, userId]
    );
    const projectId = projectResult.rows[0].id;

    const toolRunResult = await query(
      `
      INSERT INTO tool_runs
        (command, title, status, input, result, project_id, created_by, created_at)
      VALUES ($1, $2, 'completed', $3, $4, $5, $6, $7)
      RETURNING id
      `,
      [
        '$system.info',
        'Agent activity tool run',
        { text: 'system check' },
        { summary: 'Tool activity summary.' },
        projectId,
        userId,
        '2026-01-03T10:00:00+08:00',
      ]
    );
    const toolRunId = toolRunResult.rows[0].id;

    const candidateResult = await query(
      `
      INSERT INTO tool_memory_candidates
        (tool_run_id, project_id, target, type, title, content, confidence, created_by, created_at)
      VALUES ($1, $2, 'project', 'insight', $3, $4, 0.8, $5, $6)
      RETURNING id
      `,
      [
        toolRunId,
        projectId,
        'Agent activity memory candidate',
        'Memory candidate content.',
        userId,
        '2026-01-02T10:00:00+08:00',
      ]
    );
    const candidateId = candidateResult.rows[0].id;

    await query(
      `
      INSERT INTO memory_events
        (source_type, source_id, project_id, event_type, actor_id, payload, created_at)
      VALUES ('tool_candidate', $1, $2, 'candidate_confirmed', $3, $4, $5)
      `,
      [
        candidateId,
        projectId,
        userId,
        { title: 'Memory activity confirmed.' },
        '2026-01-02T10:00:00+08:00',
      ]
    );

    await query(
      `
      INSERT INTO project_sources
        (project_id, tool_run_id, source_kind, source_title, summary, status, created_by, created_at)
      VALUES ($1, $2, 'manual', $3, $4, 'active', $5, $6)
      `,
      [
        projectId,
        toolRunId,
        'Agent activity source',
        'Source activity summary.',
        userId,
        '2026-01-01T10:00:00+08:00',
      ]
    );

    const limited = await api
      .get(`/api/design-projects/${projectId}/agent-activity`)
      .set('Authorization', `Bearer ${token}`)
      .query({ limit: 2 });

    assert.equal(limited.status, 200);
    assert.equal(limited.body.success, true);
    assert.equal(limited.body.data.project.id, projectId);
    assert.equal(limited.body.data.items.length, 2);
    assert.deepEqual(limited.body.data.summary, {
      all: 3,
      tool: 1,
      memory: 1,
      source: 1,
    });
    assert.equal(limited.body.data.items[0].kind, 'tool');
    assert.equal(limited.body.data.items[0].description, 'Tool activity summary.');
    assert.equal(limited.body.data.items[0].action_url, `/projects/${projectId}/tools/runs/${toolRunId}`);
    assert.equal(limited.body.data.items[1].kind, 'memory');
    assert.equal(limited.body.data.page.limit, 2);
    assert.ok(limited.body.data.page.nextBefore, 'limited response should expose nextBefore');

    const sourceOnly = await api
      .get(`/api/design-projects/${projectId}/agent-activity`)
      .set('Authorization', `Bearer ${token}`)
      .query({ kind: 'source', limit: 10 });

    assert.equal(sourceOnly.status, 200);
    assert.equal(sourceOnly.body.success, true);
    assert.equal(sourceOnly.body.data.items.length, 1);
    assert.equal(sourceOnly.body.data.items[0].kind, 'source');
    assert.equal(sourceOnly.body.data.items[0].title, 'Agent activity source');

    const beforeTool = await api
      .get(`/api/design-projects/${projectId}/agent-activity`)
      .set('Authorization', `Bearer ${token}`)
      .query({ before: '2026-01-03T10:00:00+08:00', limit: 10 });

    assert.equal(beforeTool.status, 200);
    assert.equal(beforeTool.body.success, true);
    assert.equal(beforeTool.body.data.items.length, 2);
    assert.equal(beforeTool.body.data.summary.all, 2);
    assert.ok(beforeTool.body.data.items.every((item: any) => item.kind !== 'tool'));

    const invalidKind = await api
      .get(`/api/design-projects/${projectId}/agent-activity`)
      .set('Authorization', `Bearer ${token}`)
      .query({ kind: 'conversation' });

    assert.equal(invalidKind.status, 400);
    assert.equal(invalidKind.body.success, false);

    // S3: 当工具运行没有 summary/text/error 时,description 必须回退到人类可读的 title,
    // 绝不能把 $research.persona 这类内部命令暴露给用户。
    const bareProjectResult = await query(
      `
      INSERT INTO design_projects (name, description, owner_id, created_by)
      VALUES ($1, $2, $3, $4)
      RETURNING id
      `,
      ['Agent activity command-hiding project', 'Verify raw command never leaks.', userId, userId]
    );
    const bareProjectId = bareProjectResult.rows[0].id;

    const bareToolRunResult = await query(
      `
      INSERT INTO tool_runs
        (command, title, status, project_id, created_by, created_at)
      VALUES ($1, $2, 'completed', $3, $4, $5)
      RETURNING id
      `,
      ['$research.persona', '模拟用户', bareProjectId, userId, '2026-01-04T10:00:00+08:00']
    );
    const bareToolRunId = bareToolRunResult.rows[0].id;

    const bareActivity = await api
      .get(`/api/design-projects/${bareProjectId}/agent-activity`)
      .set('Authorization', `Bearer ${token}`)
      .query({ kind: 'tool', limit: 10 });

    assert.equal(bareActivity.status, 200);
    assert.equal(bareActivity.body.data.items.length, 1);
    const bareItem = bareActivity.body.data.items[0];
    assert.equal(bareItem.title, '模拟用户', 'agent-activity title stays human-readable');
    assert.equal(bareItem.description, '模拟用户', 'agent-activity description falls back to title, not raw command');
    assert.notEqual(bareItem.description, '$research.persona', 'raw command must not leak into description');
    assert.equal(bareItem.metadata?.command, '$research.persona', 'raw command remains available in metadata for technical reference');

    const detail = await api
      .get(`/api/design-projects/${bareProjectId}`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(detail.status, 200);
    const detailTimeline: any[] = detail.body.data.timeline || detail.body.data.recentActivity || [];
    const detailToolItem = detailTimeline.find(
      (item: any) => item.source_id === bareToolRunId || item.type === 'tool'
    );
    assert.ok(detailToolItem, 'project detail timeline includes the tool run');
    assert.notEqual(detailToolItem.description, '$research.persona', 'project detail must not leak raw command');
    assert.equal(detailToolItem.description, '模拟用户', 'project detail description falls back to title');
  });

  await pool.end();
  console.log('Agent activity API smoke passed');
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
