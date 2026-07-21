import { query } from '../utils/db';

export type ProjectSourceKind =
  | 'oxygen_metasearch'
  | 'oxygen_kb'
  | 'oxygen_comment'
  | 'joyspace'
  | 'tool'
  | 'document'
  | 'manual';

export type CreateProjectSourceInput = {
  projectId: string;
  requirementId?: string | null;
  toolRunId?: string | null;
  sourceKind: ProjectSourceKind;
  sourceTitle: string;
  summary?: string | null;
  content?: string | null;
  payload?: Record<string, unknown>;
  sourceUrl?: string | null;
  createdBy?: string | null;
};

export async function createProjectSource(input: CreateProjectSourceInput) {
  const result = await query(
    `
    INSERT INTO project_sources
      (project_id, requirement_id, tool_run_id, source_kind, source_title, summary, content, payload, source_url, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    RETURNING *
    `,
    [
      input.projectId,
      input.requirementId || null,
      input.toolRunId || null,
      input.sourceKind,
      input.sourceTitle,
      input.summary || null,
      input.content || null,
      JSON.stringify(input.payload || {}),
      input.sourceUrl || null,
      input.createdBy || null,
    ]
  );

  return result.rows[0];
}

export async function listProjectSources(input: {
  projectId: string;
  q?: string | null;
  kind?: ProjectSourceKind | 'all';
  status?: 'active' | 'archived' | 'all';
  limit?: number;
}) {
  const q = input.q ? `%${input.q}%` : null;
  const kind = input.kind || 'all';
  const status = input.status || 'active';
  const limit = input.limit || 30;

  const result = await query(
    `
    SELECT ps.*, tr.command AS tool_command, tr.title AS tool_title
    FROM project_sources ps
    LEFT JOIN tool_runs tr ON tr.id = ps.tool_run_id
    WHERE ps.project_id = $1
      AND ($2::text = 'all' OR ps.status = $2)
      AND ($3::text = 'all' OR ps.source_kind = $3)
      AND (
        $4::text IS NULL
        OR ps.source_title ILIKE $4
        OR ps.summary ILIKE $4
        OR ps.content ILIKE $4
        OR ps.payload::text ILIKE $4
      )
    ORDER BY ps.created_at DESC
    LIMIT $5
    `,
    [input.projectId, status, kind, q, limit]
  );

  return result.rows;
}

export async function getProjectSource(input: {
  projectId: string;
  sourceId: string;
}) {
  const result = await query(
    `
    SELECT ps.*, tr.command AS tool_command, tr.title AS tool_title
    FROM project_sources ps
    LEFT JOIN tool_runs tr ON tr.id = ps.tool_run_id
    WHERE ps.project_id = $1
      AND ps.id = $2
    `,
    [input.projectId, input.sourceId]
  );

  return result.rows[0] || null;
}

export async function updateProjectSourceStatus(input: {
  projectId: string;
  sourceId: string;
  status: 'active' | 'archived';
}) {
  const result = await query(
    `
    UPDATE project_sources
    SET status = $3,
        updated_at = CURRENT_TIMESTAMP
    WHERE project_id = $1
      AND id = $2
    RETURNING *
    `,
    [input.projectId, input.sourceId, input.status]
  );

  return result.rows[0] || null;
}
