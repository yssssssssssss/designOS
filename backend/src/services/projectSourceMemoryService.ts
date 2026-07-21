import { query } from '../utils/db';
import { createMemoryEvent } from './memoryEvents';
import { getProjectSource } from './projectSourceService';

type SourceMemoryCandidateInput = {
  projectId: string;
  sourceId: string;
  userId: string;
  target: 'personal' | 'project';
  type: 'preference' | 'workflow' | 'decision' | 'risk' | 'insight' | 'recommendation' | 'evaluation';
  title?: string | null;
  content?: string | null;
};

export async function getProjectSourceWithMemoryCandidates(input: {
  projectId: string;
  sourceId: string;
}) {
  const source = await getProjectSource(input);
  if (!source) return null;

  const candidates = source.tool_run_id
    ? await query(
      `
      SELECT *
      FROM tool_memory_candidates
      WHERE tool_run_id = $1
      ORDER BY
        CASE status WHEN 'pending' THEN 0 WHEN 'confirmed' THEN 1 ELSE 2 END,
        created_at DESC
      `,
      [source.tool_run_id]
    )
    : { rows: [] };

  return { ...source, memoryCandidates: candidates.rows };
}

export async function createProjectSourceMemoryCandidate(input: SourceMemoryCandidateInput) {
  const source = await getProjectSource({ projectId: input.projectId, sourceId: input.sourceId });
  if (!source) return { status: 'source_not_found' as const };
  if (!source.tool_run_id) return { status: 'unsupported_source' as const };

  const content = String(input.content || source.content || source.summary || '').trim();
  if (!content) return { status: 'empty_source' as const };

  const title = String(input.title || source.source_title || '项目资料洞察').trim().slice(0, 255);
  const existing = await query(
    `
    SELECT *
    FROM tool_memory_candidates
    WHERE tool_run_id = $1
      AND project_id = $2
      AND title = $3
      AND content = $4
    ORDER BY created_at DESC
    LIMIT 1
    `,
    [source.tool_run_id, input.projectId, title, content]
  );
  if (existing.rows[0]) return { status: 'existing' as const, candidate: existing.rows[0] };

  const inserted = await query(
    `
    INSERT INTO tool_memory_candidates
      (tool_run_id, project_id, requirement_id, target, type, title, content, confidence, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 0.72, $8)
    RETURNING *
    `,
    [
      source.tool_run_id,
      input.projectId,
      source.requirement_id || null,
      input.target,
      input.type,
      title,
      content,
      input.userId,
    ]
  );
  const candidate = inserted.rows[0];
  await createMemoryEvent({
    sourceType: 'tool_candidate',
    sourceId: candidate.id,
    projectId: input.projectId,
    requirementId: candidate.requirement_id,
    eventType: 'candidate_created',
    actorId: input.userId,
    payload: {
      target: candidate.target,
      type: candidate.type,
      title: candidate.title,
      projectSourceId: source.id,
    },
  });
  return { status: 'created' as const, candidate };
}
