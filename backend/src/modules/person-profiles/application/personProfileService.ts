import { JWTPayload } from '../../../types';
import { query } from '../../../utils/db';
import {
  ComputedPersonProfile,
  computePersonProfile,
  PersonProfileRole,
  RequirementFact,
} from '../domain/profileMetrics';

const DEFAULT_PERIOD_DAYS = 180;

export class PersonProfileError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type PersonProfileResponse = ComputedPersonProfile & {
  personId: string;
  role: PersonProfileRole;
  periodDays: number;
  generatedAt: string;
};

type DirtySource = {
  sourceType: string;
  sourceId?: string | null;
  reason: string;
};

function toDate(value: unknown): Date {
  if (value instanceof Date) return value;
  return new Date(String(value));
}

function toOptionalDate(value: unknown): Date | null {
  if (!value) return null;
  return toDate(value);
}

function normalizeTags(value: unknown): string[] {
  return Array.isArray(value) ? value.map((tag) => String(tag)).filter(Boolean) : [];
}

function toRequirementFact(row: any): RequirementFact {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    priority: row.priority,
    tags: normalizeTags(row.tags),
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
    deadline: toOptionalDate(row.deadline),
    completedAt: toOptionalDate(row.completed_at),
    changeCount: Number(row.change_count || 0),
    meetingCount: Number(row.meeting_count || 0),
    deliveryCount: Number(row.delivery_count || 0),
    rejectionCount: Number(row.rejection_count || 0),
  };
}

function canViewProfile(personId: string, user: JWTPayload) {
  return user.role === 'admin' || user.role === 'design_leader' || user.userId === personId;
}

function toResponse(row: any): PersonProfileResponse {
  return {
    personId: row.person_id,
    role: row.role,
    periodDays: Number(row.period_days),
    status: row.status,
    metrics: row.metrics || {},
    summary: row.summary || {},
    evidence: row.evidence || [],
    confidence: Number(row.confidence || 0),
    generatedAt: row.generated_at instanceof Date ? row.generated_at.toISOString() : String(row.generated_at),
  };
}

async function ensurePersonRole(personId: string, role: PersonProfileRole) {
  const result = await query(
    `SELECT id, role
     FROM users
     WHERE id = $1 AND is_active = true`,
    [personId]
  );
  if (!result.rows[0]) {
    throw new PersonProfileError(404, 'User not found');
  }
  if (result.rows[0].role !== role) {
    throw new PersonProfileError(409, 'Requested profile role does not match user role');
  }
}

async function loadRequirementFacts(personId: string, role: PersonProfileRole, periodDays: number) {
  const assigneeColumn = role === 'requester' ? 'requester_id' : 'designer_id';
  const result = await query(
    `
    WITH scoped_requirements AS (
      SELECT r.*
      FROM requirements r
      WHERE r.deleted_at IS NULL
        AND r.${assigneeColumn} = $1
        AND r.created_at >= CURRENT_TIMESTAMP - ($2::int * INTERVAL '1 day')
    )
    SELECT
      r.id,
      r.title,
      r.status,
      r.priority,
      r.tags,
      r.created_at,
      r.updated_at,
      r.deadline,
      r.completed_at,
      COALESCE(changes.change_count, 0)::int AS change_count,
      COALESCE(meetings.meeting_count, 0)::int AS meeting_count,
      COALESCE(deliveries.delivery_count, 0)::int AS delivery_count,
      COALESCE(rejections.rejection_count, 0)::int AS rejection_count
    FROM scoped_requirements r
    LEFT JOIN (
      SELECT requirement_id, COUNT(*)::int AS change_count
      FROM requirement_changes
      GROUP BY requirement_id
    ) changes ON changes.requirement_id = r.id
    LEFT JOIN (
      SELECT requirement_id, COUNT(*)::int AS meeting_count
      FROM meetings
      WHERE requirement_id IS NOT NULL
      GROUP BY requirement_id
    ) meetings ON meetings.requirement_id = r.id
    LEFT JOIN (
      SELECT requirement_id, COUNT(*)::int AS delivery_count
      FROM activity_logs
      WHERE action = 'submit_design'
      GROUP BY requirement_id
    ) deliveries ON deliveries.requirement_id = r.id
    LEFT JOIN (
      SELECT requirement_id, COUNT(*)::int AS rejection_count
      FROM activity_logs
      WHERE new_status IN ('review_rejected', 'design_rejected')
         OR action IN ('reject_design', 'review_rejected', 'design_rejected')
      GROUP BY requirement_id
    ) rejections ON rejections.requirement_id = r.id
    ORDER BY r.updated_at DESC
    `,
    [personId, periodDays]
  );

  return result.rows.map(toRequirementFact);
}

export async function refreshPersonProfileSnapshot(
  personId: string,
  role: PersonProfileRole,
  periodDays = DEFAULT_PERIOD_DAYS
): Promise<PersonProfileResponse> {
  await ensurePersonRole(personId, role);
  const facts = await loadRequirementFacts(personId, role, periodDays);
  const computed = computePersonProfile(facts, role);
  const result = await query(
    `
    INSERT INTO person_profile_snapshots (
      person_id, role, period_days, metrics, summary, evidence, confidence, status, generated_at
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP)
    ON CONFLICT (person_id, role, period_days)
    DO UPDATE SET
      metrics = EXCLUDED.metrics,
      summary = EXCLUDED.summary,
      evidence = EXCLUDED.evidence,
      confidence = EXCLUDED.confidence,
      status = EXCLUDED.status,
      generated_at = CURRENT_TIMESTAMP
    RETURNING *
    `,
    [
      personId,
      role,
      periodDays,
      JSON.stringify(computed.metrics),
      JSON.stringify(computed.summary),
      JSON.stringify(computed.evidence),
      computed.confidence,
      computed.status,
    ]
  );

  return toResponse(result.rows[0]);
}

export async function getPersonProfile(
  personId: string,
  role: PersonProfileRole,
  periodDays: number,
  user: JWTPayload
) {
  if (!canViewProfile(personId, user)) {
    throw new PersonProfileError(403, 'Not authorized');
  }

  await ensurePersonRole(personId, role);

  const pending = await query(
    `SELECT id
     FROM person_profile_dirty_events
     WHERE person_id = $1 AND role = $2 AND status = 'pending'
     LIMIT 1`,
    [personId, role]
  );
  const snapshot = await query(
    `SELECT *
     FROM person_profile_snapshots
     WHERE person_id = $1 AND role = $2 AND period_days = $3`,
    [personId, role, periodDays]
  );

  if (!snapshot.rows[0] || pending.rows[0]) {
    const refreshed = await refreshPersonProfileSnapshot(personId, role, periodDays);
    await query(
      `UPDATE person_profile_dirty_events
       SET status = 'processed', processed_at = CURRENT_TIMESTAMP
       WHERE person_id = $1 AND role = $2 AND status = 'pending'`,
      [personId, role]
    );
    return refreshed;
  }

  return toResponse(snapshot.rows[0]);
}

export async function markPersonProfileDirty(
  personId: string | null | undefined,
  role: PersonProfileRole,
  source: DirtySource
) {
  if (!personId) return;
  await query(
    `INSERT INTO person_profile_dirty_events (person_id, role, source_type, source_id, reason)
     VALUES ($1, $2, $3, $4, $5)`,
    [personId, role, source.sourceType, source.sourceId || null, source.reason]
  );
}

export async function markRequirementProfilesDirty(requirementId: string, source: DirtySource) {
  const result = await query(
    `SELECT requester_id, designer_id
     FROM requirements
     WHERE id = $1`,
    [requirementId]
  );
  const requirement = result.rows[0];
  if (!requirement) return;

  await markPersonProfileDirty(requirement.requester_id, 'requester', source);
  await markPersonProfileDirty(requirement.designer_id, 'designer', source);
}

export async function markRequirementProfilesDirtyBestEffort(requirementId: string, source: DirtySource) {
  try {
    await markRequirementProfilesDirty(requirementId, source);
  } catch (err) {
    console.warn('Failed to mark person profiles dirty:', err);
  }
}
