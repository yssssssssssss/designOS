import { JWTPayload } from '../types';
import { query } from './db';
import { isRequirementOriginator } from '../services/requirementWorkflow';

export async function getUserStakeholderProjectIds(userId: string): Promise<string[]> {
  const result = await query(
    `SELECT ps.project_id FROM project_stakeholders ps
     JOIN business_stakeholders bs ON bs.id = ps.stakeholder_id
     WHERE bs.linked_user_id = $1
       AND ps.relation_type IN ('business_owner', 'product_owner')`,
    [userId]
  );
  return result.rows.map((r: any) => r.project_id);
}

export function canAccessRequirementRow(
  requirement: { requester_id: string; designer_id?: string | null; design_project_id?: string | null },
  user: JWTPayload,
  userStakeholderProjectIds: string[] = []
) {
  if (user.role === 'admin' || user.role === 'design_leader') return true;
  if (isRequirementOriginator(requirement as any, user, userStakeholderProjectIds)) return true;
  if (user.role === 'designer') return requirement.designer_id === user.userId;
  return false;
}

export type RequirementAccessResult =
  | { allowed: true; requirement: any }
  | { allowed: false; status: 403 | 404; error: string };

export async function getRequirementForAccess(
  requirementId: string,
  user: JWTPayload,
  userStakeholderProjectIds?: string[]
): Promise<RequirementAccessResult> {
  const result = await query(
    'SELECT id, requester_id, designer_id, design_project_id FROM requirements WHERE id = $1 AND deleted_at IS NULL',
    [requirementId]
  );

  if (result.rows.length === 0) {
    return { allowed: false, status: 404, error: 'Requirement not found' };
  }

  const stakeholderProjects = userStakeholderProjectIds ?? await getUserStakeholderProjectIds(user.userId);

  if (!canAccessRequirementRow(result.rows[0], user, stakeholderProjects)) {
    return { allowed: false, status: 403, error: 'Requirement access denied' };
  }

  return { allowed: true, requirement: result.rows[0] };
}
