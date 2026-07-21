import assert from 'assert';
import request from 'supertest';
import { app } from '../app';
import { pool, query, runWithRollback } from '../utils/db';
import { memoryEngine } from '../services/memoryEngine';

async function loginAdmin(api: any) {
  const login = await api
    .post('/api/auth/login')
    .send({ username: 'admin', password: '1111' });

  assert.equal(login.status, 200);
  assert.equal(login.body.success, true);
  assert.equal(typeof login.body.data?.token, 'string');

  return {
    token: login.body.data.token as string,
    userId: login.body.data.user.id as string,
  };
}

async function loginUser(api: any, username: string) {
  const login = await api
    .post('/api/auth/login')
    .send({ username, password: '1111' });

  assert.equal(login.status, 200);
  assert.equal(login.body.success, true);
  assert.equal(typeof login.body.data?.token, 'string');

  return {
    token: login.body.data.token as string,
    userId: login.body.data.user.id as string,
  };
}

async function runCandidateGovernanceSmoke(api: any) {
  const { token, userId } = await loginAdmin(api);
  const requester = await loginUser(api, 'requester1');
  let projectId: string | undefined;
  let toolRunId: string | undefined;
  let candidateId: string | undefined;
  let personalCandidateId: string | undefined;
  let rejectedCandidateId: string | undefined;
  let protectedCandidateId: string | undefined;

  try {
    const projectResult = await query(
      `
      INSERT INTO design_projects (name, description, owner_id, created_by)
      VALUES ($1, $2, $3, $4)
      RETURNING id
      `,
      ['Memory governance smoke project', 'API smoke project for candidate governance.', userId, userId]
    );
    projectId = projectResult.rows[0].id;

    const toolRunResult = await query(
      `
      INSERT INTO tool_runs (command, title, status, input, result, project_id, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id
      `,
      [
        'aesthetic-analysis',
        'Memory governance smoke tool run',
        'completed',
        {},
        {},
        projectId,
        userId,
      ]
    );
    toolRunId = toolRunResult.rows[0].id;

    const candidateResult = await query(
      `
      INSERT INTO tool_memory_candidates
        (tool_run_id, project_id, target, type, title, content, confidence, created_by)
      VALUES ($1, $2, 'project', 'insight', $3, $4, 0.8, $5)
      RETURNING id
      `,
      [toolRunId, projectId, 'Editable candidate', 'Editable candidate content.', userId]
    );
    candidateId = candidateResult.rows[0].id;

    const updatedCandidate = await api
      .patch(`/api/tools/memory-candidates/${candidateId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        target: 'personal',
        type: 'preference',
        title: 'Edited candidate',
        content: 'Edited candidate content.',
      });

    assert.equal(updatedCandidate.status, 200);
    assert.equal(updatedCandidate.body.success, true);
    assert.equal(updatedCandidate.body.data.target, 'personal');
    assert.equal(updatedCandidate.body.data.type, 'preference');
    assert.equal(updatedCandidate.body.data.title, 'Edited candidate');
    assert.equal(updatedCandidate.body.data.content, 'Edited candidate content.');

    const confirmedCandidate = await api
      .post(`/api/tools/memory-candidates/${candidateId}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .send({ target: 'project' });

    assert.equal(confirmedCandidate.status, 200);
    assert.equal(confirmedCandidate.body.success, true);
    assert.equal(confirmedCandidate.body.data.candidate.status, 'confirmed');
    assert.equal(confirmedCandidate.body.data.candidate.target, 'project');
    assert.equal(confirmedCandidate.body.data.memory.title, 'Edited candidate');

    const projectMemoryResult = await query(
      'SELECT title, content, type FROM project_memories WHERE source_candidate_id = $1',
      [candidateId]
    );
    assert.equal(projectMemoryResult.rows.length, 1);
    assert.equal(projectMemoryResult.rows[0].title, 'Edited candidate');
    assert.equal(projectMemoryResult.rows[0].content, 'Edited candidate content.');

    const confirmedEvents = await query(
      `
      SELECT event_type
      FROM memory_events
      WHERE source_type = 'tool_candidate' AND source_id = $1
      ORDER BY created_at ASC
      `,
      [candidateId]
    );
    assert.deepEqual(
      confirmedEvents.rows.map((row) => row.event_type),
      ['candidate_edited', 'candidate_confirmed']
    );

    const personalCandidateResult = await query(
      `
      INSERT INTO tool_memory_candidates
        (tool_run_id, project_id, target, type, title, content, confidence, created_by)
      VALUES ($1, $2, 'personal', 'preference', $3, $4, 0.8, $5)
      RETURNING id
      `,
      [toolRunId, projectId, 'Personal candidate', 'Personal candidate content.', userId]
    );
    personalCandidateId = personalCandidateResult.rows[0].id;

    const confirmedPersonalCandidate = await api
      .post(`/api/tools/memory-candidates/${personalCandidateId}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .send({});

    assert.equal(confirmedPersonalCandidate.status, 200);
    assert.equal(confirmedPersonalCandidate.body.success, true);
    assert.equal(confirmedPersonalCandidate.body.data.candidate.status, 'confirmed');
    assert.equal(confirmedPersonalCandidate.body.data.memory.title, 'Personal candidate');

    const personalMemoryResult = await query(
      'SELECT title, content, type FROM user_memories WHERE tool_run_id = $1 AND title = $2',
      [toolRunId, 'Personal candidate']
    );
    assert.equal(personalMemoryResult.rows.length, 1);
    assert.equal(personalMemoryResult.rows[0].type, 'preference');

    const rejectedCandidateResult = await query(
      `
      INSERT INTO tool_memory_candidates
        (tool_run_id, project_id, target, type, title, content, confidence, created_by)
      VALUES ($1, $2, 'project', 'risk', $3, $4, 0.8, $5)
      RETURNING id
      `,
      [toolRunId, projectId, 'Rejected candidate', 'Rejected candidate content.', userId]
    );
    rejectedCandidateId = rejectedCandidateResult.rows[0].id;

    const rejectedCandidate = await api
      .post(`/api/tools/memory-candidates/${rejectedCandidateId}/reject`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(rejectedCandidate.status, 200);
    assert.equal(rejectedCandidate.body.success, true);
    assert.equal(rejectedCandidate.body.data.status, 'rejected');

    const rejectedEvents = await query(
      `
      SELECT event_type
      FROM memory_events
      WHERE source_type = 'tool_candidate' AND source_id = $1
      `,
      [rejectedCandidateId]
    );
    assert.equal(rejectedEvents.rows.length, 1);
    assert.equal(rejectedEvents.rows[0].event_type, 'candidate_rejected');

    const protectedCandidateResult = await query(
      `
      INSERT INTO tool_memory_candidates
        (tool_run_id, project_id, target, type, title, content, confidence, created_by)
      VALUES ($1, $2, 'project', 'risk', $3, $4, 0.8, $5)
      RETURNING id
      `,
      [toolRunId, projectId, 'Protected candidate', 'Protected candidate content.', userId]
    );
    protectedCandidateId = protectedCandidateResult.rows[0].id;

    const forbiddenUpdate = await api
      .patch(`/api/tools/memory-candidates/${protectedCandidateId}`)
      .set('Authorization', `Bearer ${requester.token}`)
      .send({ title: 'Requester should not edit' });

    assert.equal(forbiddenUpdate.status, 403);
    assert.equal(forbiddenUpdate.body.success, false);

    const forbiddenConfirm = await api
      .post(`/api/tools/memory-candidates/${protectedCandidateId}/confirm`)
      .set('Authorization', `Bearer ${requester.token}`)
      .send({});

    assert.equal(forbiddenConfirm.status, 403);
    assert.equal(forbiddenConfirm.body.success, false);
  } finally {
    if (projectId) {
      await query('DELETE FROM memory_events WHERE project_id = $1', [projectId]);
      await query('DELETE FROM project_memories WHERE project_id = $1', [projectId]);
      await query('DELETE FROM user_memories WHERE project_id = $1', [projectId]);
      await query('DELETE FROM tool_memory_candidates WHERE project_id = $1', [projectId]);
      await query('DELETE FROM tool_runs WHERE project_id = $1', [projectId]);
      await query('DELETE FROM design_projects WHERE id = $1', [projectId]);
    } else if (toolRunId) {
      await query('DELETE FROM tool_memory_candidates WHERE tool_run_id = $1', [toolRunId]);
      await query('DELETE FROM tool_runs WHERE id = $1', [toolRunId]);
    }
  }
}

async function main() {
  const api = request.agent(app);

  await runWithRollback(async () => {
    const { token, userId } = await loginAdmin(api);
    const requester = await loginUser(api, 'requester1');

    const projectResult = await query(
      `
      INSERT INTO design_projects (name, description, owner_id, created_by)
      VALUES ($1, $2, $3, $4)
      RETURNING id
      `,
      ['Memory API smoke project', 'API smoke project for memory manager.', userId, userId]
    );
    const projectId = projectResult.rows[0].id;

    const manualPersonal = await api
      .post(`/api/design-projects/${projectId}/memories`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        target: 'personal',
        type: 'preference',
        title: 'Manual personal memory',
        content: 'Manual personal memory content.',
      });
    assert.equal(manualPersonal.status, 201);
    assert.equal(manualPersonal.body.success, true);
    assert.equal(manualPersonal.body.data.source_kind, 'manual');
    assert.equal(manualPersonal.body.data.title, 'Manual personal memory');

    const manualProject = await api
      .post(`/api/design-projects/${projectId}/memories`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        target: 'project',
        type: 'decision',
        title: 'Manual project memory',
        content: 'Manual project memory content.',
      });
    assert.equal(manualProject.status, 201);
    assert.equal(manualProject.body.success, true);
    assert.equal(manualProject.body.data.source_kind, 'manual');
    assert.equal(manualProject.body.data.title, 'Manual project memory');

    const manualTeam = await api
      .post(`/api/design-projects/${projectId}/memories`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        target: 'team',
        type: 'workflow',
        title: 'Manual team memory',
        content: 'Manual team memory content.',
      });
    assert.equal(manualTeam.status, 201);
    assert.equal(manualTeam.body.success, true);
    assert.equal(manualTeam.body.data.source_kind, 'manual');
    assert.equal(manualTeam.body.data.title, 'Manual team memory');

    const forbiddenManualTeam = await api
      .post(`/api/design-projects/${projectId}/memories`)
      .set('Authorization', `Bearer ${requester.token}`)
      .send({
        target: 'team',
        type: 'workflow',
        title: 'Requester team memory',
        content: 'Requester should not directly write team memory.',
      });
    assert.equal(forbiddenManualTeam.status, 403);
    assert.equal(forbiddenManualTeam.body.success, false);

    const manualEvents = await query(
      `
      SELECT source_type, event_type, payload
      FROM memory_events
      WHERE project_id = $1
        AND event_type = 'memory_auto_written'
        AND payload->>'sourceKind' = 'manual'
      `,
      [projectId]
    );
    assert.equal(manualEvents.rows.length, 3);

    const toolRunResult = await query(
      `
      INSERT INTO tool_runs (command, title, status, input, result, project_id, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id
      `,
      [
        'aesthetic-analysis',
        'Memory API smoke tool run',
        'completed',
        {},
        {},
        projectId,
        userId,
      ]
    );
    const toolRunId = toolRunResult.rows[0].id;

    const candidateResult = await query(
      `
      INSERT INTO tool_memory_candidates
        (tool_run_id, project_id, target, type, title, content, confidence, created_by)
      VALUES ($1, $2, 'project', 'insight', $3, $4, 0.8, $5)
      RETURNING id
      `,
      [toolRunId, projectId, 'Smoke candidate', 'Candidate memory content.', userId]
    );
    const candidateId = candidateResult.rows[0].id;

    const meetingGoalResult = await query(
      `
      INSERT INTO meeting_goals (project_id, title, objective, created_by)
      VALUES ($1, $2, $3, $4)
      RETURNING id
      `,
      [projectId, 'Memory API smoke meeting goal', 'Verify unified memory candidates.', userId]
    );
    const meetingGoalId = meetingGoalResult.rows[0].id;

    const meetingResult = await query(
      `
      INSERT INTO meetings (project_id, goal_id, title, status, created_by)
      VALUES ($1, $2, $3, 'summarized', $4)
      RETURNING id
      `,
      [projectId, meetingGoalId, 'Memory API smoke meeting', userId]
    );
    const meetingId = meetingResult.rows[0].id;

    await query(
      `
      INSERT INTO meeting_memory_update_candidates
        (project_id, meeting_id, type, title, content, confidence, created_by)
      VALUES ($1, $2, 'risk', $3, $4, 0.8, $5)
      `,
      [projectId, meetingId, 'Smoke meeting candidate', 'Meeting candidate content.', userId]
    );

    await query(
      `
      INSERT INTO project_memories
        (project_id, type, title, content, source_candidate_id, created_by)
      VALUES ($1, 'decision', $2, $3, $4, $5)
      RETURNING id
      `,
      [projectId, 'Smoke project memory', 'Project memory content.', candidateId, userId]
    );
    const projectMemoryResult = await query(
      `SELECT id FROM project_memories WHERE project_id = $1 AND title = $2`,
      [projectId, 'Smoke project memory']
    );
    const projectMemoryId = projectMemoryResult.rows[0].id;

    const personalMemoryResult = await query(
      `
      INSERT INTO user_memories
        (user_id, project_id, tool_run_id, type, title, content, created_by)
      VALUES ($1, $2, $3, 'preference', $4, $5, $6)
      RETURNING id
      `,
      [userId, projectId, toolRunId, 'Smoke personal memory', 'Personal memory content.', userId]
    );
    const personalMemoryId = personalMemoryResult.rows[0].id;

    const response = await api
      .get(`/api/design-projects/${projectId}/memories`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.summary.candidates, 2);
    assert.equal(response.body.data.summary.projectMemories, 2);
    assert.equal(response.body.data.summary.personalMemories, 2);
    assert.equal(response.body.data.summary.teamMemories, 1);
    assert.ok(
      response.body.data.candidates.some((candidate: any) =>
        candidate.source_kind === 'tool' &&
        candidate.source_title === 'Memory API smoke tool run'
      )
    );
    assert.ok(
      response.body.data.candidates.some((candidate: any) =>
        candidate.source_kind === 'meeting' &&
        candidate.source_title === 'Memory API smoke meeting'
      )
    );
    assert.ok(Array.isArray(response.body.data.events));
    assert.ok(
      response.body.data.projectMemories.some((memory: any) =>
        memory.source_title === 'Memory API smoke tool run'
      )
    );
    assert.ok(
      response.body.data.personalMemories.some((memory: any) =>
        memory.source_title === 'Memory API smoke tool run'
      )
    );

    const candidateOnly = await api
      .get(`/api/design-projects/${projectId}/memories?target=candidate&q=Smoke`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(candidateOnly.status, 200);
    assert.equal(candidateOnly.body.success, true);
    assert.equal(candidateOnly.body.data.summary.candidates, 2);
    assert.equal(candidateOnly.body.data.summary.projectMemories, 0);
    assert.equal(candidateOnly.body.data.summary.personalMemories, 0);

    const meetingCandidateOnly = await api
      .get(`/api/design-projects/${projectId}/memories?target=candidate&source=meeting&status=pending`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(meetingCandidateOnly.status, 200);
    assert.equal(meetingCandidateOnly.body.success, true);
    assert.equal(meetingCandidateOnly.body.data.summary.candidates, 1);
    assert.equal(meetingCandidateOnly.body.data.candidates[0].source_kind, 'meeting');

    const chatSourceFilter = await api
      .get(`/api/design-projects/${projectId}/memories?target=candidate&source=chat`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(chatSourceFilter.status, 200);
    assert.equal(chatSourceFilter.body.success, true);
    assert.equal(chatSourceFilter.body.data.summary.candidates, 0);

    const relationResponse = await api
      .post(`/api/design-projects/${projectId}/memory-relations`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sourceMemoryType: 'project',
        sourceMemoryId: projectMemoryId,
        targetMemoryType: 'personal',
        targetMemoryId: personalMemoryId,
        relationType: 'supports',
      });
    assert.equal(relationResponse.status, 201);
    assert.equal(relationResponse.body.success, true);

    const relationList = await api
      .get(`/api/design-projects/${projectId}/memory-relations`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(relationList.status, 200);
    assert.equal(relationList.body.data.length, 1);
    assert.equal(relationList.body.data[0].source_memory.title, 'Smoke project memory');
    assert.equal(relationList.body.data[0].target_memory.title, 'Smoke personal memory');

    await memoryEngine.searchAndLog({
      projectId,
      text: 'Project memory',
      limit: 3,
      contextType: 'chat',
      contextId: toolRunId,
      user: { userId, username: 'admin', role: 'admin' },
      reason: 'smoke_reference',
    });
    const usageLogs = await query(
      `SELECT id FROM memory_usage_logs WHERE project_id = $1 AND reason = 'smoke_reference'`,
      [projectId]
    );
    assert.ok(usageLogs.rows.length >= 1);
    const referencedEvents = await query(
      `SELECT id FROM memory_events WHERE project_id = $1 AND event_type = 'memory_referenced'`,
      [projectId]
    );
    assert.ok(referencedEvents.rows.length >= 1);

    const teamCandidate = await api
      .post(`/api/design-projects/${projectId}/team-memory-candidates`)
      .set('Authorization', `Bearer ${token}`)
      .send({ sourceMemoryType: 'project', sourceMemoryId: projectMemoryId });
    assert.equal(teamCandidate.status, 201);
    assert.equal(teamCandidate.body.success, true);

    const confirmedTeamCandidate = await api
      .post(`/api/design-projects/${projectId}/team-memory-candidates/${teamCandidate.body.data.id}/confirm`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(confirmedTeamCandidate.status, 200);
    assert.equal(confirmedTeamCandidate.body.success, true);
    assert.equal(confirmedTeamCandidate.body.data.candidate.status, 'confirmed');
    assert.equal(confirmedTeamCandidate.body.data.memory.source_project_id, projectId);

    const teamTargetFilter = await api
      .get(`/api/design-projects/${projectId}/memories?target=team`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(teamTargetFilter.status, 200);
    assert.equal(teamTargetFilter.body.success, true);

    const retrospective = await api
      .post(`/api/design-projects/${projectId}/retrospectives`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(retrospective.status, 201);
    assert.equal(retrospective.body.success, true);
    assert.ok(Array.isArray(retrospective.body.data.decisions));

    const confirmedRetrospective = await api
      .post(`/api/design-projects/${projectId}/retrospectives/${retrospective.body.data.id}/confirm`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(confirmedRetrospective.status, 200);
    assert.equal(confirmedRetrospective.body.success, true);
    assert.equal(confirmedRetrospective.body.data.status, 'confirmed');

    // Meeting attention: reads project_memories.metadata (single source of truth).
    // Seed three confirmed action_item rows: overdue, incomplete (missing dueAt), done.
    const overduePast = '2020-01-01T00:00:00+08:00';
    const futureDue = '2099-12-31T00:00:00+08:00';
    await query(
      `INSERT INTO project_memories (project_id, type, title, content, status, metadata, created_by)
       VALUES ($1, 'action_item', '逾期行动', 'overdue action', 'active', $2::jsonb, $3)`,
      [projectId, JSON.stringify({ owner: '张三', dueAt: overduePast, executionStatus: 'open' }), userId]
    );
    await query(
      `INSERT INTO project_memories (project_id, type, title, content, status, metadata, created_by)
       VALUES ($1, 'action_item', '缺字段行动', 'missing owner and dueAt', 'active', '{}'::jsonb, $2)`,
      [projectId, userId]
    );
    await query(
      `INSERT INTO project_memories (project_id, type, title, content, status, metadata, created_by)
       VALUES ($1, 'action_item', '已完成行动', 'done action', 'active', $2::jsonb, $3)`,
      [projectId, JSON.stringify({ owner: '王五', dueAt: futureDue, executionStatus: 'done' }), userId]
    );
    await query(
      `INSERT INTO project_memories (project_id, type, title, content, status, created_by)
       VALUES ($1, 'risk', '未处理风险', 'unresolved risk', 'active', $2)`,
      [projectId, userId]
    );

    const attention = await api
      .get(`/api/design-projects/${projectId}/meeting-attention`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(attention.status, 200);
    assert.equal(attention.body.success, true);
    assert.equal(attention.body.data.overdueActions.some((item: any) => item.title === '逾期行动'), true);
    assert.equal(attention.body.data.incompleteActions.some((item: any) => item.title === '缺字段行动'), true);
    // Done action does not appear in either bucket (executionStatus='done').
    assert.equal(attention.body.data.overdueActions.every((item: any) => item.title !== '已完成行动'), true);
    assert.equal(attention.body.data.incompleteActions.every((item: any) => item.title !== '已完成行动'), true);
    assert.equal(attention.body.data.unresolvedRisks.some((item: any) => item.title === '未处理风险'), true);
    // Missing-fields entry lists what's missing.
    const incomplete = attention.body.data.incompleteActions.find((item: any) => item.title === '缺字段行动');
    assert.ok(incomplete);
    assert.equal(incomplete.missing.includes('owner'), true);
    assert.equal(incomplete.missing.includes('dueAt'), true);

    // Non-manager cannot access meeting-attention.
    const requesterAttention = await api
      .get(`/api/design-projects/${projectId}/meeting-attention`)
      .set('Authorization', `Bearer ${requester.token}`);
    assert.equal(requesterAttention.status, 403);
  });

  await runCandidateGovernanceSmoke(api);

  await pool.end();
  console.log('Design project memories API smoke passed');
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
