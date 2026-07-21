import assert from 'assert';
import request from 'supertest';
import { app } from '../app';
import { refreshPersonProfileSnapshot } from '../modules/person-profiles/application/personProfileService';
import { pool, query, runWithRollback } from '../utils/db';

process.env.AI_DISABLE_REMOTE = 'true';

async function login(api: any, username: string) {
  const response = await api
    .post('/api/auth/login')
    .send({ username, password: '1111' });

  assert.equal(response.status, 200);
  assert.equal(response.body.success, true);
  return {
    token: response.body.data.token as string,
    userId: response.body.data.user.id as string,
  };
}

async function main() {
  const api = request.agent(app);

  await runWithRollback(async () => {
    const admin = await login(api, 'admin');
    const existingDesigner = await login(api, 'designer1');
    const suffix = Date.now().toString(36);
    const requester = await query(
      `INSERT INTO users (username, email, password_hash, display_name, role, tags)
       VALUES ($1, $2, 'unused', '画像测试需求方', 'requester', ARRAY['app'])
       RETURNING id`,
      [`profile_req_${suffix}`, `profile_req_${suffix}@designos.test`]
    );
    const leader = await query(
      `INSERT INTO users (username, email, password_hash, display_name, role, tags)
       VALUES ($1, $2, 'unused', '画像测试负责人', 'design_leader', ARRAY['app'])
       RETURNING id`,
      [`profile_leader_${suffix}`, `profile_leader_${suffix}@designos.test`]
    );
    const designer = await query(
      `INSERT INTO users (username, email, password_hash, display_name, role, tags, design_leader_id)
       VALUES ($1, $2, 'unused', '画像测试设计师', 'designer', ARRAY['app'], $3)
       RETURNING id`,
      [`profile_designer_${suffix}`, `profile_designer_${suffix}@designos.test`, leader.rows[0].id]
    );
    const requesterId = requester.rows[0].id as string;
    const designerId = designer.rows[0].id as string;
    const leaderId = leader.rows[0].id as string;

    const overdueRequirement = await query(
      `INSERT INTO requirements (
         title, description, requester_id, designer_id, design_leader_id,
         priority, status, deadline, completed_at, tags, created_at, updated_at, design_project_id
       )
       VALUES (
         '画像测试 已延期会场改版', '用于验证延期和变更画像',
         $1, $2, $3, 'urgent', 'completed',
         CURRENT_TIMESTAMP - INTERVAL '10 days',
         CURRENT_TIMESTAMP - INTERVAL '4 days',
         ARRAY['app', '大促'],
         CURRENT_TIMESTAMP - INTERVAL '30 days',
         CURRENT_TIMESTAMP - INTERVAL '4 days',
         '00000000-0000-0000-0000-000000000001'
       )
       RETURNING id`,
      [requesterId, designerId, leaderId]
    );

    const stableRequirement = await query(
      `INSERT INTO requirements (
         title, description, requester_id, designer_id, design_leader_id,
         priority, status, deadline, completed_at, tags, created_at, updated_at, design_project_id
       )
       VALUES (
         '画像测试 稳定会员页', '用于验证稳定样本',
         $1, $2, $3, 'medium', 'completed',
         CURRENT_TIMESTAMP + INTERVAL '5 days',
         CURRENT_TIMESTAMP - INTERVAL '1 day',
         ARRAY['web', '会员'],
         CURRENT_TIMESTAMP - INTERVAL '20 days',
         CURRENT_TIMESTAMP - INTERVAL '1 day',
         '00000000-0000-0000-0000-000000000001'
       )
       RETURNING id`,
      [requesterId, designerId, leaderId]
    );

    await query(
      `INSERT INTO requirement_changes (requirement_id, change_type, title, description, proposed_by, status, merged_at)
       VALUES
         ($1, 'scope', '增加楼层', '新增导购楼层', $3, 'approved', CURRENT_TIMESTAMP),
         ($1, 'deadline', '调整排期', '上线时间提前', $3, 'approved', CURRENT_TIMESTAMP),
         ($2, 'other', '补充文案', '补充说明文字', $3, 'pending', NULL)`,
      [overdueRequirement.rows[0].id, stableRequirement.rows[0].id, requesterId]
    );

    await query(
      `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
       VALUES
         ($1, $2, 'submit_design', 'designing', 'design_review', '{}'),
         ($1, $3, 'status_change', 'design_review', 'design_rejected', '{}')`,
      [overdueRequirement.rows[0].id, designerId, leaderId]
    );

    const goal = await query(
      `INSERT INTO meeting_goals (requirement_id, title, objective, created_by)
       VALUES ($1, '画像测试会议目标', '验证画像会议计数', $2)
       RETURNING id`,
      [overdueRequirement.rows[0].id, requesterId]
    );

    await query(
      `INSERT INTO meetings (requirement_id, goal_id, title, created_by, status, started_at)
       VALUES ($1, $2, '画像测试会议', $3, 'summarized', CURRENT_TIMESTAMP)`,
      [overdueRequirement.rows[0].id, goal.rows[0].id, requesterId]
    );

    const requesterSnapshot = await refreshPersonProfileSnapshot(requesterId, 'requester', 180);
    assert.equal(requesterSnapshot.metrics.taskCount, 2);
    assert.equal(requesterSnapshot.metrics.overdueTaskCount, 1);
    assert.equal(requesterSnapshot.metrics.changeCount, 3);
    assert.ok(requesterSnapshot.metrics.averageChangeCount > 1);
    assert.equal(requesterSnapshot.metrics.meetingCount, 1);
    assert.ok(requesterSnapshot.summary.planStability.includes('调整'));

    const designerSnapshot = await refreshPersonProfileSnapshot(designerId, 'designer', 180);
    assert.equal(designerSnapshot.metrics.taskCount, 2);
    assert.equal(designerSnapshot.metrics.deliveryCount, 1);
    assert.equal(designerSnapshot.metrics.rejectionCount, 1);
    assert.ok(designerSnapshot.summary.projectPattern.includes('app') || designerSnapshot.summary.projectPattern.includes('大促'));

    const response = await api
      .get(`/api/requirements/people/${requesterId}/profile?role=requester&periodDays=180`)
      .set('Authorization', `Bearer ${admin.token}`);

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.personId, requesterId);
    assert.equal(response.body.data.role, 'requester');
    assert.equal(response.body.data.metrics.taskCount, 2);

    const forbidden = await api
      .get(`/api/requirements/people/${requesterId}/profile?role=requester&periodDays=180`)
      .set('Authorization', `Bearer ${existingDesigner.token}`);

    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.body.success, false);
  });
}

main()
  .then(async () => {
    console.log('Person profile checks passed');
    await pool.end();
  })
  .catch(async (err) => {
    console.error(err);
    await pool.end();
    process.exit(1);
  });
