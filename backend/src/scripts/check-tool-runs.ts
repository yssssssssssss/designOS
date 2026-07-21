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

async function waitForToolRun(api: any, token: string, runId: string) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const response = await api
      .get(`/api/tools/runs/${runId}`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);

    const run = response.body.data;
    if (!['queued', 'running'].includes(run.status)) {
      return run;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error('Tool run did not finish in time');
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
      ['Tool run smoke project', 'API smoke project for tool run process state.', userId, userId]
    );
    const projectId = projectResult.rows[0].id;

    const created = await api
      .post('/api/tools/runs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        command: '$system.info',
        text: '',
        projectId,
      });

    assert.equal(created.status, 201);
    assert.equal(created.body.success, true);
    assert.equal(created.body.data.status, 'running');
    assert.equal(created.body.data.project_id, projectId);

    const listedWhileRunning = await api
      .get('/api/tools/runs')
      .set('Authorization', `Bearer ${token}`)
      .query({ projectId, status: 'all', limit: 20 });

    assert.equal(listedWhileRunning.status, 200);
    assert.equal(listedWhileRunning.body.success, true);
    assert.ok(listedWhileRunning.body.data.some((run: any) => run.id === created.body.data.id));

    const finished = await waitForToolRun(api, token, created.body.data.id);
    assert.equal(finished.status, 'requires_confirmation');
    assert.equal(finished.result.summary, '当前项目助手配置已返回。');
    assert.equal(finished.memoryCandidates.length, 0);

    const filtered = await api
      .get('/api/tools/runs')
      .set('Authorization', `Bearer ${token}`)
      .query({ projectId, status: 'requires_confirmation', q: '$system.info', limit: 20 });

    assert.equal(filtered.status, 200, JSON.stringify(filtered.body));
    assert.equal(filtered.body.success, true);
    assert.ok(filtered.body.data.some((run: any) => run.id === created.body.data.id));
  });

  await pool.end();
  console.log('Tool run process API smoke passed');
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
