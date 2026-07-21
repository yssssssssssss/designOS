import assert from 'assert';
import request from 'supertest';
import { app } from '../app';
import { listRecentProjectChatSources } from '../services/chatService';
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
      ['Project source smoke project', 'API smoke project for source to memory flow.', userId, userId]
    );
    const projectId = projectResult.rows[0].id;

    const toolRunResult = await query(
      `
      INSERT INTO tool_runs (command, title, status, input, result, project_id, created_by)
      VALUES ($1, $2, 'completed', $3, $4, $5, $6)
      RETURNING id
      `,
      [
        '$joyspace.search',
        'Project source smoke run',
        { parameters: { query: 'DesignOS' } },
        { summary: 'JoySpace returned project references.' },
        projectId,
        userId,
      ]
    );
    const toolRunId = toolRunResult.rows[0].id;

    const sourceResult = await query(
      `
      INSERT INTO project_sources
        (project_id, tool_run_id, source_kind, source_title, summary, content, payload, source_url, created_by)
      VALUES ($1, $2, 'joyspace', $3, $4, $5, $6, $7, $8)
      RETURNING id
      `,
      [
        projectId,
        toolRunId,
        'JoySpace DesignOS source',
        'Source summary for smoke test.',
        'Confirmed source content that should become a memory candidate.',
        { records: [{ title: 'DesignOS document' }] },
        'https://joyspace.jd.com/example',
        userId,
      ]
    );
    const sourceId = sourceResult.rows[0].id;

    const listed = await api
      .get(`/api/design-projects/${projectId}/sources`)
      .set('Authorization', `Bearer ${token}`)
      .query({ kind: 'joyspace', q: 'DesignOS', limit: 20 });

    assert.equal(listed.status, 200);
    assert.equal(listed.body.success, true);
    assert.ok(listed.body.data.some((source: any) => source.id === sourceId));

    const detail = await api
      .get(`/api/design-projects/${projectId}/sources/${sourceId}`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(detail.status, 200);
    assert.equal(detail.body.success, true);
    assert.equal(detail.body.data.id, sourceId);
    assert.deepEqual(detail.body.data.memoryCandidates, []);

    const createdCandidate = await api
      .post(`/api/design-projects/${projectId}/sources/${sourceId}/memory-candidates`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        target: 'project',
        type: 'insight',
      });

    assert.equal(createdCandidate.status, 201);
    assert.equal(createdCandidate.body.success, true);
    assert.equal(createdCandidate.body.data.tool_run_id, toolRunId);
    assert.equal(createdCandidate.body.data.project_id, projectId);
    assert.equal(createdCandidate.body.data.title, 'JoySpace DesignOS source');
    assert.equal(
      createdCandidate.body.data.content,
      'Confirmed source content that should become a memory candidate.'
    );

    const duplicateCandidate = await api
      .post(`/api/design-projects/${projectId}/sources/${sourceId}/memory-candidates`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        target: 'project',
        type: 'insight',
      });

    assert.equal(duplicateCandidate.status, 200);
    assert.equal(duplicateCandidate.body.success, true);
    assert.equal(duplicateCandidate.body.data.id, createdCandidate.body.data.id);

    const detailWithCandidate = await api
      .get(`/api/design-projects/${projectId}/sources/${sourceId}`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(detailWithCandidate.status, 200);
    assert.equal(detailWithCandidate.body.success, true);
    assert.equal(detailWithCandidate.body.data.memoryCandidates.length, 1);
    assert.equal(detailWithCandidate.body.data.memoryCandidates[0].status, 'pending');

    const createdEvents = await query(
      `
      SELECT event_type
      FROM memory_events
      WHERE source_type = 'tool_candidate' AND source_id = $1
      `,
      [createdCandidate.body.data.id]
    );
    assert.deepEqual(createdEvents.rows.map((row) => row.event_type), ['candidate_created']);

    const chatSources = await listRecentProjectChatSources(projectId, 5);
    assert.ok(
      chatSources.some((source) => source.id === sourceId),
      'project chat context should expose recent project sources'
    );
    assert.equal(chatSources[0].title, 'JoySpace DesignOS source');
    assert.equal(chatSources[0].kind, 'joyspace');

    const projectSourcesRun = await api
      .post('/api/tools/runs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        command: '$project.sources',
        text: '',
        projectId,
      });

    assert.equal(projectSourcesRun.status, 201);
    assert.equal(projectSourcesRun.body.success, true);

    let finishedProjectSourcesRun: any = null;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const response = await api
        .get(`/api/tools/runs/${projectSourcesRun.body.data.id}`)
        .set('Authorization', `Bearer ${token}`);
      assert.equal(response.status, 200);
      assert.equal(response.body.success, true);
      if (!['queued', 'running'].includes(response.body.data.status)) {
        finishedProjectSourcesRun = response.body.data;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    assert.ok(finishedProjectSourcesRun, '$project.sources should finish');
    assert.equal(finishedProjectSourcesRun.status, 'completed');
    assert.equal(finishedProjectSourcesRun.result.mode, 'explicit_project_sources');
    assert.ok(
      finishedProjectSourcesRun.result.sources.some((source: any) => source.id === sourceId),
      '$project.sources should include active project source'
    );

    const archivedSource = await api
      .patch(`/api/design-projects/${projectId}/sources/${sourceId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'archived' });

    assert.equal(archivedSource.status, 200);
    assert.equal(archivedSource.body.success, true);
    assert.equal(archivedSource.body.data.status, 'archived');

    const projectSourcesAfterArchive = await api
      .post('/api/tools/runs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        command: '$project.sources',
        text: '',
        projectId,
      });
    assert.equal(projectSourcesAfterArchive.status, 201);

    let finishedAfterArchive: any = null;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const response = await api
        .get(`/api/tools/runs/${projectSourcesAfterArchive.body.data.id}`)
        .set('Authorization', `Bearer ${token}`);
      assert.equal(response.status, 200);
      if (!['queued', 'running'].includes(response.body.data.status)) {
        finishedAfterArchive = response.body.data;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(finishedAfterArchive, '$project.sources after archive should finish');
    assert.equal(finishedAfterArchive.status, 'completed');
    assert.ok(
      !finishedAfterArchive.result.sources.some((source: any) => source.id === sourceId),
      '$project.sources should ignore archived project source'
    );

    const activeAfterArchive = await api
      .get(`/api/design-projects/${projectId}/sources`)
      .set('Authorization', `Bearer ${token}`)
      .query({ status: 'active', limit: 20 });

    assert.equal(activeAfterArchive.status, 200);
    assert.equal(activeAfterArchive.body.success, true);
    assert.ok(!activeAfterArchive.body.data.some((source: any) => source.id === sourceId));

    const archivedList = await api
      .get(`/api/design-projects/${projectId}/sources`)
      .set('Authorization', `Bearer ${token}`)
      .query({ status: 'archived', limit: 20 });

    assert.equal(archivedList.status, 200);
    assert.equal(archivedList.body.success, true);
    assert.ok(archivedList.body.data.some((source: any) => source.id === sourceId));

    const restoredSource = await api
      .patch(`/api/design-projects/${projectId}/sources/${sourceId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'active' });

    assert.equal(restoredSource.status, 200);
    assert.equal(restoredSource.body.success, true);
    assert.equal(restoredSource.body.data.status, 'active');
  });

  await pool.end();
  console.log('Project source center smoke passed');
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
