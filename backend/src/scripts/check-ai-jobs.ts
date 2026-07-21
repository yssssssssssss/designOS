import assert from 'assert';
import { pool, query, runWithRollback } from '../utils/db';
import { enqueueAiJob, getAiJob } from '../services/aiJobService';
import { JWTPayload } from '../types';

async function loadUser(username: string): Promise<JWTPayload> {
  const result = await query(
    'SELECT id, username, role FROM users WHERE username = $1 AND is_active = true',
    [username]
  );
  assert.ok(result.rows[0], `seed user ${username} not found`);
  const row = result.rows[0];
  return { userId: row.id, username: row.username, role: row.role };
}

async function waitForJobRow(jobId: string) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const result = await query('SELECT status FROM ai_jobs WHERE id = $1', [jobId]);
    const status = result.rows[0]?.status;
    if (status === 'completed' || status === 'failed') return status;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`AI job ${jobId} did not finish in time`);
}

async function main() {
  await runWithRollback(async () => {
    const admin = await loadUser('admin');
    const requester = await loadUser('requester1');

    // 1. 成功路径：enqueue 立即返回 queued，后台执行后落 completed 并回写 result
    const queued = await enqueueAiJob('generate_analysis', requester, async () => ({ report: 'hello' }));
    assert.equal(queued.status, 'queued', 'newly enqueued job should be queued');
    assert.equal(queued.type, 'generate_analysis');
    assert.equal(queued.result, undefined, 'queued job must not expose result');

    // 2. 持久化验证：任务立即存在于数据库（重启后仍可查的基础）
    const persisted = await query('SELECT id, status, user_id FROM ai_jobs WHERE id = $1', [queued.id]);
    assert.equal(persisted.rows.length, 1, 'job must be persisted to ai_jobs table');
    assert.equal(persisted.rows[0].user_id, requester.userId);

    await waitForJobRow(queued.id);
    const completed = await getAiJob(queued.id, requester);
    assert.equal(completed.status, 'completed');
    assert.deepEqual(completed.result, { report: 'hello' }, 'completed job exposes result');
    assert.ok(completed.startedAt, 'completed job has startedAt');
    assert.ok(completed.completedAt, 'completed job has completedAt');

    // 3. 失败路径：run 抛错时落 failed 并回写 error
    const failing = await enqueueAiJob('clarify_session', requester, async () => {
      throw new Error('boom from clarify');
    });
    await waitForJobRow(failing.id);
    const failed = await getAiJob(failing.id, requester);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.error, 'boom from clarify', 'failed job exposes error message');
    assert.equal(failed.result, undefined, 'failed job must not expose result');

    // 4. 鉴权：admin 可读他人任务
    const asAdmin = await getAiJob(queued.id, admin);
    assert.equal(asAdmin.id, queued.id, 'admin can read any job');

    // 5. 鉴权：非 owner 非 admin 读取应 403
    const otherUser: JWTPayload = { userId: admin.userId, username: 'admin', role: 'designer' };
    let denied = false;
    try {
      await getAiJob(queued.id, otherUser);
    } catch (err: any) {
      denied = err?.status === 403;
    }
    assert.ok(denied, 'non-owner non-admin must get 403');

    // 6. 不存在的任务应 404
    let notFound = false;
    try {
      await getAiJob('00000000-0000-0000-0000-000000000000', admin);
    } catch (err: any) {
      notFound = err?.status === 404;
    }
    assert.ok(notFound, 'unknown job must get 404');
  });

  await pool.end();
  console.log('AI job persistence checks passed');
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
