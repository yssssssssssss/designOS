import { query } from '../utils/db';

export type MemorySourceKind = 'chat' | 'tool' | 'meeting' | 'oxygen' | 'document' | 'manual';

export async function createMemorySourceEvent(input: {
  sourceKind: MemorySourceKind;
  sourceId?: string | null;
  projectId?: string | null;
  userId?: string | null;
  requirementId?: string | null;
  rawPayload?: Record<string, unknown>;
}) {
  const result = await query(
    `
    INSERT INTO memory_source_events
      (source_kind, source_id, project_id, user_id, requirement_id, raw_payload)
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING *
    `,
    [
      input.sourceKind,
      input.sourceId || null,
      input.projectId || null,
      input.userId || null,
      input.requirementId || null,
      JSON.stringify(input.rawPayload || {}),
    ]
  );
  return result.rows[0];
}
