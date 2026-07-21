import { JWTPayload } from '../types';
import { query, transaction } from '../utils/db';
import { HttpError } from '../utils/httpError';
import { createMemoryEvent } from './memoryEvents';
import { canUseProjectWorkspace, ensureProjectWorkspaceAccess } from './projectAccess';
import type { ResearchMemoryCandidate } from './researchToolAdapter';
import type { ToolContext } from './toolRegistry';

type ToolMemoryCandidateTarget = 'personal' | 'project';
type ToolMemoryCandidateType = 'preference' | 'workflow' | 'decision' | 'risk' | 'insight' | 'recommendation' | 'evaluation';

export type ToolMemoryCandidateUpdate = {
  target?: ToolMemoryCandidateTarget;
  type?: ToolMemoryCandidateType;
  title?: string;
  content?: string;
};

function projectMemoryType(type: string) {
  if (type === 'action_item') return 'action_item';
  if (type === 'risk') return 'risk';
  if (type === 'insight') return 'insight';
  if (type === 'recommendation') return 'recommendation';
  if (type === 'evaluation') return 'evaluation';
  return 'decision';
}

function userMemoryType(type: string) {
  if (type === 'preference') return 'preference';
  if (type === 'workflow') return 'workflow';
  if (type === 'decision') return 'decision';
  if (type === 'risk') return 'risk';
  if (type === 'recommendation') return 'recommendation';
  if (type === 'evaluation') return 'evaluation';
  return 'insight';
}

function assertCanManageMemoryCandidate(candidate: any, user: JWTPayload) {
  if (candidate.target === 'personal' && candidate.created_by !== user.userId && user.role !== 'admin') {
    throw new HttpError(403, 'Not authorized');
  }
  if (candidate.target === 'project' && !canUseProjectWorkspace(user.role)) {
    throw new HttpError(403, 'Not authorized');
  }
}

async function getToolMemoryCandidate(candidateId: string) {
  const result = await query(
    `
    SELECT c.*, r.created_by, r.command
    FROM tool_memory_candidates c
    JOIN tool_runs r ON r.id = c.tool_run_id
    WHERE c.id = $1
    `,
    [candidateId]
  );
  const candidate = result.rows[0];
  if (!candidate) throw new HttpError(404, 'Memory candidate not found');
  return candidate;
}

export async function saveToolMemoryCandidates(
  runId: string,
  ctx: ToolContext,
  candidates: ResearchMemoryCandidate[] = [],
) {
  for (const candidate of candidates) {
    const content = String(candidate.content || '').trim();
    const title = String(candidate.title || '').trim();
    if (!content || !title) continue;

    const inserted = await query(
      `
      INSERT INTO tool_memory_candidates
        (tool_run_id, project_id, requirement_id, target, type, title, content, confidence, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *
      `,
      [
        runId,
        ctx.projectId || null,
        ctx.requirementId || null,
        candidate.target === 'personal' ? 'personal' : 'project',
        candidate.type || 'insight',
        title,
        content,
        Number.isFinite(Number(candidate.confidence)) ? Number(candidate.confidence) : 0.7,
        ctx.user.userId,
      ]
    );
    const row = inserted.rows[0];
    await createMemoryEvent({
      sourceType: 'tool_candidate',
      sourceId: row.id,
      projectId: row.project_id,
      requirementId: row.requirement_id,
      eventType: 'candidate_created',
      actorId: ctx.user.userId,
      payload: { target: row.target, type: row.type, title: row.title },
    });
  }
}

export async function confirmToolRunMemoryCandidate(ctx: ToolContext, run: any) {
  const candidate = run.result?.memoryCandidate;
  const content = String(candidate?.content || '').trim();
  if (!candidate || !content) throw new HttpError(409, 'Tool run has no memory candidate');

  if (candidate.target === 'project') {
    await ensureProjectWorkspaceAccess(run.project_id || ctx.projectId, ctx.user);
    const memoryResult = await query(
      `
      INSERT INTO project_memories
        (project_id, requirement_id, type, title, content, source_candidate_id, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
      `,
      [
        run.project_id || null,
        run.requirement_id || null,
        projectMemoryType(candidate.type),
        candidate.title || '工具结果',
        content,
        run.id,
        ctx.user.userId,
      ]
    );
    return { ...run.result, summary: '工具结果候选已确认并写入项目记忆。', memory: memoryResult.rows[0] };
  }

  const memoryResult = await query(
    `
    INSERT INTO user_memories
      (user_id, project_id, requirement_id, tool_run_id, type, title, content, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    RETURNING *
    `,
    [
      ctx.user.userId,
      run.project_id || null,
      run.requirement_id || null,
      run.id,
      userMemoryType(candidate.type),
      candidate.title || '工具结果',
      content,
      ctx.user.userId,
    ]
  );
  return { ...run.result, summary: '工具结果候选已确认并写入个人记忆。', memory: memoryResult.rows[0] };
}

export async function confirmToolMemoryCandidateById(
  candidateId: string,
  user: JWTPayload,
  options: { target?: ToolMemoryCandidateTarget } = {}
) {
  const candidate = await getToolMemoryCandidate(candidateId);
  assertCanManageMemoryCandidate(candidate, user);
  if (candidate.status !== 'pending') throw new HttpError(409, 'Memory candidate is not pending');

  const target = options.target || candidate.target;
  if (target === 'project') await ensureProjectWorkspaceAccess(candidate.project_id || undefined, user);

  return transaction(async () => {
    let memory;
    if (target === 'personal') {
      const inserted = await query(
        `
        INSERT INTO user_memories
          (user_id, project_id, requirement_id, tool_run_id, type, title, content, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING *
        `,
        [
          user.userId,
          candidate.project_id || null,
          candidate.requirement_id || null,
          candidate.tool_run_id,
          userMemoryType(candidate.type),
          candidate.title,
          candidate.content,
          user.userId,
        ]
      );
      memory = inserted.rows[0];
    } else {
      const inserted = await query(
        `
        INSERT INTO project_memories
          (project_id, requirement_id, type, title, content, source_candidate_id, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *
        `,
        [
          candidate.project_id || null,
          candidate.requirement_id || null,
          projectMemoryType(candidate.type),
          candidate.title,
          candidate.content,
          candidate.id,
          user.userId,
        ]
      );
      memory = inserted.rows[0];
    }

    const updated = await query(
      `
      UPDATE tool_memory_candidates
      SET target = $1,
          status = 'confirmed',
          confirmed_by = $2,
          confirmed_at = CURRENT_TIMESTAMP
      WHERE id = $3
      RETURNING *
      `,
      [target, user.userId, candidateId]
    );
    await createMemoryEvent({
      sourceType: 'tool_candidate',
      sourceId: candidateId,
      projectId: candidate.project_id,
      requirementId: candidate.requirement_id,
      eventType: 'candidate_confirmed',
      actorId: user.userId,
      payload: {
        target,
        memoryId: memory.id,
        memoryType: target === 'personal' ? 'user_memory' : 'project_memory',
      },
    });
    await query(
      `
      INSERT INTO memory_relations
        (source_memory_type, source_memory_id, target_memory_type, target_memory_id, relation_type, project_id, created_by)
      VALUES ($1, $2, 'tool_candidate', $3, 'derived_from', $4, $5)
      ON CONFLICT (source_memory_type, source_memory_id, target_memory_type, target_memory_id, relation_type)
      DO UPDATE SET project_id = EXCLUDED.project_id
      `,
      [
        target === 'personal' ? 'personal' : 'project',
        memory.id,
        candidateId,
        candidate.project_id || null,
        user.userId,
      ]
    );
    return { candidate: updated.rows[0], memory };
  });
}

export async function updateToolMemoryCandidateById(candidateId: string, input: ToolMemoryCandidateUpdate, user: JWTPayload) {
  const candidate = await getToolMemoryCandidate(candidateId);
  assertCanManageMemoryCandidate(candidate, user);
  if (candidate.status !== 'pending') throw new HttpError(409, 'Memory candidate is not pending');
  if (input.target === 'project') await ensureProjectWorkspaceAccess(candidate.project_id || undefined, user);

  return transaction(async () => {
    const updated = await query(
      `
      UPDATE tool_memory_candidates
      SET target = COALESCE($1, target),
          type = COALESCE($2, type),
          title = COALESCE($3, title),
          content = COALESCE($4, content)
      WHERE id = $5
      RETURNING *
      `,
      [input.target || null, input.type || null, input.title || null, input.content || null, candidateId]
    );
    const row = updated.rows[0];
    await createMemoryEvent({
      sourceType: 'tool_candidate',
      sourceId: candidateId,
      projectId: row.project_id,
      requirementId: row.requirement_id,
      eventType: 'candidate_edited',
      actorId: user.userId,
      payload: {
        before: { target: candidate.target, type: candidate.type, title: candidate.title, content: candidate.content },
        after: { target: row.target, type: row.type, title: row.title, content: row.content },
      },
    });
    return row;
  });
}

export async function rejectToolMemoryCandidateById(candidateId: string, user: JWTPayload) {
  const candidate = await getToolMemoryCandidate(candidateId);
  assertCanManageMemoryCandidate(candidate, user);
  if (candidate.status !== 'pending') throw new HttpError(409, 'Memory candidate is not pending');

  return transaction(async () => {
    const updated = await query(
      `
      UPDATE tool_memory_candidates
      SET status = 'rejected',
          rejected_by = $1,
          rejected_at = CURRENT_TIMESTAMP
      WHERE id = $2
      RETURNING *
      `,
      [user.userId, candidateId]
    );
    const row = updated.rows[0];
    await createMemoryEvent({
      sourceType: 'tool_candidate',
      sourceId: candidateId,
      projectId: row.project_id,
      requirementId: row.requirement_id,
      eventType: 'candidate_rejected',
      actorId: user.userId,
      payload: { target: row.target, type: row.type, title: row.title },
    });
    return row;
  });
}

export async function restoreToolMemoryCandidateById(candidateId: string, user: JWTPayload) {
  const candidate = await getToolMemoryCandidate(candidateId);
  assertCanManageMemoryCandidate(candidate, user);
  if (candidate.status !== 'rejected') throw new HttpError(409, 'Only rejected memory candidates can be restored');

  return transaction(async () => {
    const updated = await query(
      `
      UPDATE tool_memory_candidates
      SET status = 'pending',
          rejected_by = NULL,
          rejected_at = NULL,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
      RETURNING *
      `,
      [candidateId]
    );
    const row = updated.rows[0];
    await createMemoryEvent({
      sourceType: 'tool_candidate',
      sourceId: candidateId,
      projectId: row.project_id,
      requirementId: row.requirement_id,
      eventType: 'memory_restored',
      actorId: user.userId,
      payload: { target: row.target, type: row.type, title: row.title },
    });
    return row;
  });
}
