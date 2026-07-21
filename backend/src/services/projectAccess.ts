import { JWTPayload } from '../types';
import { query } from '../utils/db';
import { HttpError } from '../utils/httpError';

export function canUseProjectWorkspace(role?: string) {
  return role === 'admin' || role === 'design_leader' || role === 'designer';
}

export async function ensureProjectWorkspaceAccess(projectId: string | undefined, user: JWTPayload) {
  if (!projectId) throw new HttpError(400, 'projectId is required');
  if (!canUseProjectWorkspace(user.role)) throw new HttpError(403, 'Insufficient permissions');

  const result = await query('SELECT id FROM design_projects WHERE id = $1', [projectId]);
  if (!result.rows[0]) throw new HttpError(404, 'Project not found');
}
