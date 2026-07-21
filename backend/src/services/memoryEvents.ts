import { query } from '../utils/db';

export type MemoryEventSourceType =
  | 'tool_candidate'
  | 'meeting_candidate'
  | 'project_memory'
  | 'user_memory'
  | 'team_memory'
  | 'team_candidate'
  | 'retrospective_candidate';

export type MemoryEventType =
  | 'candidate_created'
  | 'candidate_edited'
  | 'candidate_confirmed'
  | 'candidate_rejected'
  | 'memory_referenced'
  | 'memory_auto_written'
  | 'memory_archived'
  | 'memory_restored'
  | 'memory_superseded'
  | 'short_term_updated';

export async function createMemoryEvent(input: {
  sourceType: MemoryEventSourceType;
  sourceId: string;
  projectId?: string | null;
  requirementId?: string | null;
  meetingId?: string | null;
  eventType: MemoryEventType;
  actorId?: string | null;
  payload?: Record<string, unknown>;
}) {
  const result = await query(
    `
    INSERT INTO memory_events
      (source_type, source_id, project_id, requirement_id, meeting_id, event_type, actor_id, payload)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    RETURNING *
    `,
    [
      input.sourceType,
      input.sourceId,
      input.projectId || null,
      input.requirementId || null,
      input.meetingId || null,
      input.eventType,
      input.actorId || null,
      JSON.stringify(input.payload || {}),
    ]
  );
  return result.rows[0];
}
