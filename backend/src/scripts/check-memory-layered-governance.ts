import assert from 'assert';
import { pool, query } from '../utils/db';
import { processChatMemory } from '../services/chatMemoryService';
import { memoryEngine } from '../services/memoryEngine';
import { rejectToolMemoryCandidateById, restoreToolMemoryCandidateById } from '../services/toolMemoryCandidateService';

process.env.AI_DISABLE_REMOTE = 'true';

async function main() {
  let teamId: string | undefined;
  let projectId: string | undefined;
  let sessionId: string | undefined;

  try {
    const userResult = await query(
      `SELECT id, username, role FROM users WHERE username = 'admin' LIMIT 1`
    );
    assert.equal(userResult.rows.length, 1);
    const user = {
      userId: userResult.rows[0].id,
      username: userResult.rows[0].username,
      role: userResult.rows[0].role,
    };

    const teamResult = await query(
      `
      INSERT INTO teams (name, description, created_by)
      VALUES ($1, $2, $3)
      RETURNING id
      `,
      ['Memory layered smoke team', 'Rollback-only memory smoke team.', user.userId]
    );
    teamId = teamResult.rows[0].id;

    const projectResult = await query(
      `
      INSERT INTO design_projects (team_id, name, description, owner_id, created_by)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id
      `,
      [teamId, 'Memory layered smoke project', 'Rollback-only memory smoke project.', user.userId, user.userId]
    );
    const createdProjectId = projectResult.rows[0].id as string;
    projectId = createdProjectId;

    const sessionResult = await query(
      `
      INSERT INTO chat_sessions (user_id, session_type, title, metadata)
      VALUES ($1, 'general', $2, $3)
      RETURNING id
      `,
      [user.userId, 'Memory layered smoke session', JSON.stringify({ designProjectId: createdProjectId })]
    );
    const createdSessionId = sessionResult.rows[0].id as string;
    sessionId = createdSessionId;

    const processed = await processChatMemory({
      sessionId: createdSessionId,
      projectId: createdProjectId,
      userMessage: '我喜欢用表格对比方案。这个项目的目标用户是高校学生，当前项目需要重点关注转化风险。',
      assistantMessage: '收到，我会按表格方式组织，并记录项目目标与风险。',
      user,
    });

    assert.ok(processed.shortTermMemory?.id);
    assert.ok(processed.written.length >= 2);

    const sourceEvents = await query(
      `SELECT id FROM memory_source_events WHERE source_kind = 'chat' AND source_id = $1`,
      [createdSessionId]
    );
    assert.equal(sourceEvents.rows.length, 1);

    const shortTerm = await query(
      `SELECT id, summary FROM chat_session_memories WHERE conversation_id = $1`,
      [createdSessionId]
    );
    assert.equal(shortTerm.rows.length, 1);
    assert.ok(shortTerm.rows[0].summary.includes('表格'));

    const personal = await query(
      `SELECT id FROM user_memories WHERE user_id = $1 AND project_id = $2 AND source_kind = 'chat'`,
      [user.userId, createdProjectId]
    );
    assert.ok(personal.rows.length >= 1);

    const project = await query(
      `SELECT id, title FROM project_memories WHERE project_id = $1 AND source_kind = 'chat'`,
      [createdProjectId]
    );
    assert.ok(project.rows.length >= 1);

    const teamMemory = await query(
      `
      INSERT INTO team_memories
        (team_id, source_project_id, source_memory_type, source_memory_id, type, title, content, created_by, confirmed_by)
      VALUES ($1, $2, 'project', $3, 'insight', $4, $5, $6, $6)
      RETURNING id
      `,
      [
        teamId,
        createdProjectId,
        project.rows[0].id,
        '团队复用经验',
        '高校学生项目需要关注首屏表达和转化路径。',
        user.userId,
      ]
    );
    assert.ok(teamMemory.rows[0].id);

    const memories = await memoryEngine.search({
      projectId: createdProjectId,
      userId: user.userId,
      text: '高校学生 转化 表格',
      limit: 8,
    });

    assert.ok(memories.some((memory) => memory.memoryType === 'session'));
    assert.ok(memories.some((memory) => memory.memoryType === 'personal'));
    assert.ok(memories.some((memory) => memory.memoryType === 'project'));
    assert.ok(memories.some((memory) => memory.memoryType === 'team'));

    const toolRun = await query(
      `
      INSERT INTO tool_runs (command, title, status, input, result, project_id, created_by)
      VALUES ('aesthetic-analysis', 'Layered memory restore smoke', 'completed', '{}'::jsonb, '{}'::jsonb, $1, $2)
      RETURNING id
      `,
      [createdProjectId, user.userId]
    );
    const candidate = await query(
      `
      INSERT INTO tool_memory_candidates
        (tool_run_id, project_id, target, type, title, content, created_by)
      VALUES ($1, $2, 'project', 'insight', '可恢复候选', '这是一条恢复测试候选。', $3)
      RETURNING id
      `,
      [toolRun.rows[0].id, createdProjectId, user.userId]
    );
    const rejected = await rejectToolMemoryCandidateById(candidate.rows[0].id, user);
    assert.equal(rejected.status, 'rejected');
    const restored = await restoreToolMemoryCandidateById(candidate.rows[0].id, user);
    assert.equal(restored.status, 'pending');

    const archived = await query(
      `
      UPDATE project_memories
      SET status = 'archived'
      WHERE id = $1
      RETURNING status
      `,
      [project.rows[0].id]
    );
    assert.equal(archived.rows[0].status, 'archived');
    const activeSearch = await memoryEngine.search({
      projectId: createdProjectId,
      userId: user.userId,
      text: '目标用户',
      limit: 8,
    });
    assert.ok(!activeSearch.some((memory) => memory.id === project.rows[0].id));
  } finally {
    if (projectId) {
      await query('DELETE FROM memory_usage_logs WHERE project_id = $1', [projectId]);
      await query('DELETE FROM memory_events WHERE project_id = $1', [projectId]);
      await query('DELETE FROM team_memories WHERE source_project_id = $1', [projectId]);
      await query('DELETE FROM team_memory_candidates WHERE project_id = $1', [projectId]);
      await query('DELETE FROM project_memories WHERE project_id = $1', [projectId]);
      await query('DELETE FROM user_memories WHERE project_id = $1', [projectId]);
      await query('DELETE FROM chat_session_memories WHERE project_id = $1', [projectId]);
      await query('DELETE FROM memory_source_events WHERE project_id = $1', [projectId]);
      await query('DELETE FROM design_projects WHERE id = $1', [projectId]);
    }
    if (sessionId) {
      await query('DELETE FROM chat_messages WHERE session_id = $1', [sessionId]);
      await query('DELETE FROM chat_sessions WHERE id = $1', [sessionId]);
    }
    if (teamId) {
      await query('DELETE FROM teams WHERE id = $1', [teamId]);
    }
  }

  await pool.end();
  console.log('Layered memory governance smoke passed');
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
