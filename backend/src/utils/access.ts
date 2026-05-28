import { JWTPayload } from '../types';
import { query } from './db';

export function canAccessRequirementRow(
  requirement: { requester_id: string; designer_id?: string | null },
  user: JWTPayload
) {
  if (user.role === 'admin' || user.role === 'design_leader') return true;
  if (user.role === 'requester') return requirement.requester_id === user.userId;
  if (user.role === 'designer') return requirement.designer_id === user.userId;
  return false;
}

export type RequirementAccessResult =
  | { allowed: true; requirement: any }
  | { allowed: false; status: 403 | 404; error: string };

export async function getRequirementForAccess(
  requirementId: string,
  user: JWTPayload
): Promise<RequirementAccessResult> {
  const result = await query(
    'SELECT id, requester_id, designer_id FROM requirements WHERE id = $1',
    [requirementId]
  );

  if (result.rows.length === 0) {
    return { allowed: false, status: 404, error: 'Requirement not found' };
  }

  if (!canAccessRequirementRow(result.rows[0], user)) {
    return { allowed: false, status: 403, error: 'Requirement access denied' };
  }

  return { allowed: true, requirement: result.rows[0] };
}
