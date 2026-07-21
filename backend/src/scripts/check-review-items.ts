import assert from 'assert';
import request from 'supertest';
import { app } from '../app';
import { pool, query, runWithRollback } from '../utils/db';

async function login(api: any, username: string) {
  const res = await api.post('/api/auth/login').send({ username, password: '1111' });
  assert.equal(res.status, 200, `login ${username} should succeed`);
  assert.equal(res.body.success, true);
  return {
    token: res.body.data.token as string,
    userId: res.body.data.user.id as string,
  };
}

function authGet(api: any, token: string, url: string) {
  return api.get(url).set('Authorization', `Bearer ${token}`);
}

async function main() {
  const api = request.agent(app);

  await runWithRollback(async () => {
    const admin = await login(api, 'admin');
    const designer = await login(api, 'designer1');
    const requester = await login(api, 'requester1');

    // 准备一个项目 + 一个工具运行(工具记忆候选需要 tool_run_id 外键)
    const projectResult = await query(
      `
      INSERT INTO design_projects (name, description, owner_id, created_by)
      VALUES ($1, $2, $3, $4)
      RETURNING id
      `,
      ['Review inbox smoke project', 'API smoke for review inbox.', admin.userId, admin.userId]
    );
    const projectId = projectResult.rows[0].id;

    const otherProjectResult = await query(
      `
      INSERT INTO design_projects (name, description, owner_id, created_by)
      VALUES ($1, $2, $3, $4)
      RETURNING id
      `,
      ['Review inbox other project', 'Isolation control project.', admin.userId, admin.userId]
    );
    const otherProjectId = otherProjectResult.rows[0].id;

    const toolRunResult = await query(
      `
      INSERT INTO tool_runs (command, title, status, input, result, project_id, created_by)
      VALUES ($1, $2, 'completed', $3, $4, $5, $6)
      RETURNING id
      `,
      ['$system.info', 'Review inbox tool run', { text: 'check' }, { summary: 'ok' }, projectId, admin.userId]
    );
    const toolRunId = toolRunResult.rows[0].id;

    // 1) 一个项目级工具记忆候选(项目角色可见)
    await query(
      `
      INSERT INTO tool_memory_candidates
        (tool_run_id, project_id, target, type, title, content, confidence, created_by)
      VALUES ($1, $2, 'project', 'insight', $3, $4, 0.82, $5)
      `,
      [toolRunId, projectId, '项目级工具洞察', '项目工具候选内容', admin.userId]
    );

    // 2) 一个个人级工具记忆候选,created_by = designer(只有 designer 本人可见)
    await query(
      `
      INSERT INTO tool_memory_candidates
        (tool_run_id, project_id, target, type, title, content, confidence, created_by)
      VALUES ($1, $2, 'personal', 'preference', $3, $4, 0.9, $5)
      `,
      [toolRunId, projectId, '个人偏好候选', '个人工具候选内容', designer.userId]
    );

    // 3) 一个会议记忆候选(meetings 需要 NOT NULL 的 goal_id 外键)
    const goalResult = await query(
      `
      INSERT INTO meeting_goals (project_id, title, objective, created_by)
      VALUES ($1, $2, $3, $4)
      RETURNING id
      `,
      [projectId, 'Review inbox goal', '验证 Inbox 会议候选聚合', admin.userId]
    );
    const goalId = goalResult.rows[0].id;
    const meetingResult = await query(
      `
      INSERT INTO meetings (title, status, project_id, goal_id, created_by)
      VALUES ($1, 'running', $2, $3, $4)
      RETURNING id
      `,
      ['Review inbox meeting', projectId, goalId, admin.userId]
    );
    const meetingId = meetingResult.rows[0].id;
    await query(
      `
      INSERT INTO meeting_memory_update_candidates
        (project_id, meeting_id, type, title, content, confidence, created_by)
      VALUES ($1, $2, 'decision', $3, $4, 0.77, $5)
      `,
      [projectId, meetingId, '会议决策候选', '会议候选内容', admin.userId]
    );

    // 4) 一个团队记忆候选
    await query(
      `
      INSERT INTO team_memory_candidates
        (project_id, source_memory_type, source_memory_id, type, title, content, created_by)
      VALUES ($1, 'project', $2, 'workflow', $3, $4, $5)
      `,
      [projectId, toolRunId, '团队记忆候选', '团队候选内容', admin.userId]
    );

    // 5) 一个复盘候选
    await query(
      `
      INSERT INTO project_retrospective_candidates (project_id, title, content, created_by)
      VALUES ($1, $2, $3, $4)
      `,
      [projectId, '复盘候选', '复盘候选内容', admin.userId]
    );

    // 6) 一个 confirmed 工具候选,用于验证 status 过滤(默认 pending 不应返回它)
    await query(
      `
      INSERT INTO tool_memory_candidates
        (tool_run_id, project_id, target, type, title, content, confidence, status, created_by, confirmed_by, confirmed_at)
      VALUES ($1, $2, 'project', 'decision', $3, $4, 0.8, 'confirmed', $5, $5, CURRENT_TIMESTAMP)
      `,
      [toolRunId, projectId, '已确认候选', '不应出现在 pending 列表', admin.userId]
    );

    // 7) 隔离对照:另一个项目下的团队候选
    await query(
      `
      INSERT INTO team_memory_candidates
        (project_id, source_memory_type, source_memory_id, type, title, content, created_by)
      VALUES ($1, 'project', $2, 'risk', $3, $4, $5)
      `,
      [otherProjectId, toolRunId, '其他项目候选', '隔离对照内容', admin.userId]
    );

    // === 场景 A:admin 默认 pending 聚合可见四类,且不含已确认/personal(非本人)===
    const adminList = await authGet(api, admin.token, `/api/review-items?projectId=${projectId}`);
    assert.equal(adminList.status, 200, 'admin can list review inbox');
    assert.equal(adminList.body.success, true);
    const adminItems = adminList.body.data.items as any[];
    const adminTypes = adminItems.map((i) => i.itemType);
    assert.ok(adminTypes.includes('tool_memory'), 'tool_memory aggregated');
    assert.ok(adminTypes.includes('meeting_memory'), 'meeting_memory aggregated');
    assert.ok(adminTypes.includes('team_memory'), 'team_memory aggregated');
    assert.ok(adminTypes.includes('project_retrospective'), 'project_retrospective aggregated');
    // admin 不是个人候选(designer 的)的 created_by,故不可见
    assert.ok(
      !adminItems.some((i) => i.title === '个人偏好候选'),
      'personal candidate is invisible to non-owner even admin'
    );
    // confirmed 候选默认 pending 过滤掉
    assert.ok(
      !adminItems.some((i) => i.title === '已确认候选'),
      'confirmed candidate excluded from default pending list'
    );
    // projectId 过滤:其他项目候选不出现
    assert.ok(
      !adminItems.some((i) => i.title === '其他项目候选'),
      'projectId filter isolates other project candidates'
    );

    // === 场景 B:actions 分发到各候选已有端点 ===
    const meetingItem = adminItems.find((i) => i.itemType === 'meeting_memory');
    assert.ok(meetingItem, 'meeting item present');
    assert.equal(
      meetingItem.actions.confirm,
      `/api/meetings/${meetingId}/memory-updates/${meetingItem.id}/confirm`,
      'meeting confirm action routes to existing endpoint'
    );
    const teamItem = adminItems.find((i) => i.itemType === 'team_memory');
    assert.equal(
      teamItem.actions.reject,
      `/api/design-projects/${projectId}/team-memory-candidates/${teamItem.id}/reject`,
      'team reject action routes to existing endpoint'
    );
    const toolItem = adminItems.find((i) => i.itemType === 'tool_memory');
    assert.equal(
      toolItem.actions.confirm,
      `/api/tools/memory-candidates/${toolItem.id}/confirm`,
      'tool confirm action routes to existing endpoint'
    );
    const retroItem = adminItems.find((i) => i.itemType === 'project_retrospective');
    assert.equal(
      retroItem.actions.confirm,
      `/api/design-projects/${projectId}/retrospectives/${retroItem.id}/confirm`,
      'retrospective confirm action routes to existing endpoint'
    );

    // === 场景 C:itemType 过滤 ===
    const onlyTeam = await authGet(
      api,
      admin.token,
      `/api/review-items?projectId=${projectId}&itemType=team_memory`
    );
    assert.equal(onlyTeam.status, 200);
    const onlyTeamItems = onlyTeam.body.data.items as any[];
    assert.ok(onlyTeamItems.length >= 1, 'team_memory filter returns rows');
    assert.ok(
      onlyTeamItems.every((i) => i.itemType === 'team_memory'),
      'itemType filter returns only requested type'
    );

    // === 场景 D:status=all 包含已确认候选 ===
    const allStatus = await authGet(
      api,
      admin.token,
      `/api/review-items?projectId=${projectId}&status=all&itemType=tool_memory`
    );
    assert.ok(
      (allStatus.body.data.items as any[]).some((i) => i.title === '已确认候选'),
      'status=all includes confirmed candidate'
    );

    // === 场景 E:summary 计数 ===
    const summary = adminList.body.data.summary;
    assert.ok(summary.pendingTotal >= 4, 'summary counts at least four pending items');
    assert.equal(
      summary.pendingByType.tool_memory,
      1,
      'summary tool_memory pending excludes confirmed + personal(non-owner)'
    );
    assert.equal(summary.pendingByType.meeting_memory, 1, 'summary meeting count');
    assert.equal(summary.pendingByType.team_memory, 1, 'summary team count (project-scoped)');
    assert.equal(summary.pendingByType.project_retrospective, 1, 'summary retrospective count');

    // === 场景 F:个人候选仅本人(designer)可见 ===
    const designerList = await authGet(api, designer.token, `/api/review-items?projectId=${projectId}`);
    assert.equal(designerList.status, 200);
    const designerItems = designerList.body.data.items as any[];
    assert.ok(
      designerItems.some((i) => i.title === '个人偏好候选'),
      'owner sees own personal candidate'
    );

    // === 场景 G:requester(无项目管理权限)看不到项目级候选 ===
    const requesterList = await authGet(api, requester.token, `/api/review-items?projectId=${projectId}`);
    assert.equal(requesterList.status, 200, 'requester gets 200 (empty), not 500');
    const requesterItems = requesterList.body.data.items as any[];
    assert.equal(
      requesterItems.length,
      0,
      'requester without project-manage role sees no project-scoped candidates'
    );
    assert.equal(requesterList.body.data.summary.pendingTotal, 0, 'requester summary is empty');

    // === 场景 H:未鉴权 401 ===
    const noAuth = await api.get('/api/review-items');
    assert.equal(noAuth.status, 401, 'unauthenticated request is rejected');
  });

  await pool.end();
  console.log('Review inbox checks passed');
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
