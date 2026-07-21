import { query } from '../utils/db';
import { JWTPayload } from '../types';

// 人审 Inbox:对四张候选表做只读聚合,候选表仍是事实源。
// 确认/拒绝不在此服务发生,而是分发回各候选表已有的端点(见 buildActions)。
export type ReviewItemType =
  | 'tool_memory'
  | 'meeting_memory'
  | 'team_memory'
  | 'project_retrospective';

export type ReviewItemScope = 'personal' | 'project';
export type ReviewItemStatus = 'pending' | 'confirmed' | 'rejected' | 'superseded';

export interface ReviewItemActions {
  confirm: string | null;
  reject: string | null;
}

export interface ReviewItem {
  itemType: ReviewItemType;
  id: string;
  projectId: string | null;
  requirementId: string | null;
  meetingId: string | null;
  type: string | null;
  title: string;
  content: string;
  status: ReviewItemStatus;
  confidence: number | null;
  scope: ReviewItemScope;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  rejectedAt: string | null;
  actions: ReviewItemActions;
}

export interface ReviewInboxFilter {
  status?: ReviewItemStatus | 'all';
  itemType?: ReviewItemType;
  projectId?: string;
  limit?: number;
  offset?: number;
}

export interface ReviewInboxSummary {
  pendingTotal: number;
  pendingByType: Record<ReviewItemType, number>;
}

export interface ReviewInboxResult {
  items: ReviewItem[];
  total: number;
  summary: ReviewInboxSummary;
}

// 统一列顺序在四个分支间必须严格对齐。project 级候选 scope 固定为 'project';
// 个人记忆只在工具候选里通过 target 区分。
const INBOX_UNION_SQL = `
  SELECT 'tool_memory'::text AS item_type, id, project_id, requirement_id,
         NULL::uuid AS meeting_id, type, title, content, status, confidence,
         target AS scope, created_by, created_at, updated_at, confirmed_at, rejected_at
  FROM tool_memory_candidates
  UNION ALL
  SELECT 'meeting_memory'::text, id, project_id, requirement_id,
         meeting_id, type, title, content, status, confidence,
         'project'::varchar, created_by, created_at, updated_at, confirmed_at, rejected_at
  FROM meeting_memory_update_candidates
  UNION ALL
  SELECT 'team_memory'::text, id, project_id, NULL::uuid,
         NULL::uuid, type, title, content, status, NULL::numeric,
         'project'::varchar, created_by, created_at, updated_at, confirmed_at, rejected_at
  FROM team_memory_candidates
  UNION ALL
  SELECT 'project_retrospective'::text, id, project_id, NULL::uuid,
         NULL::uuid, NULL::varchar, title, content, status, NULL::numeric,
         'project'::varchar, created_by, created_at, updated_at, confirmed_at, rejected_at
  FROM project_retrospective_candidates
`;

function canManageProjectScope(role?: string): boolean {
  return role === 'admin' || role === 'design_leader' || role === 'designer';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function buildActions(
  itemType: ReviewItemType,
  refs: { id: string; projectId: string | null; meetingId: string | null }
): ReviewItemActions {
  switch (itemType) {
    case 'tool_memory':
      return {
        confirm: `/api/tools/memory-candidates/${refs.id}/confirm`,
        reject: `/api/tools/memory-candidates/${refs.id}/reject`,
      };
    case 'meeting_memory':
      if (!refs.meetingId) return { confirm: null, reject: null };
      return {
        confirm: `/api/meetings/${refs.meetingId}/memory-updates/${refs.id}/confirm`,
        reject: `/api/meetings/${refs.meetingId}/memory-updates/${refs.id}/reject`,
      };
    case 'team_memory':
      if (!refs.projectId) return { confirm: null, reject: null };
      return {
        confirm: `/api/design-projects/${refs.projectId}/team-memory-candidates/${refs.id}/confirm`,
        reject: `/api/design-projects/${refs.projectId}/team-memory-candidates/${refs.id}/reject`,
      };
    case 'project_retrospective':
      if (!refs.projectId) return { confirm: null, reject: null };
      return {
        confirm: `/api/design-projects/${refs.projectId}/retrospectives/${refs.id}/confirm`,
        reject: `/api/design-projects/${refs.projectId}/retrospectives/${refs.id}/reject`,
      };
  }
}

function mapRow(row: any): ReviewItem {
  const itemType = row.item_type as ReviewItemType;
  return {
    itemType,
    id: row.id,
    projectId: row.project_id ?? null,
    requirementId: row.requirement_id ?? null,
    meetingId: row.meeting_id ?? null,
    type: row.type ?? null,
    title: row.title,
    content: row.content,
    status: row.status,
    confidence: row.confidence == null ? null : Number(row.confidence),
    scope: row.scope as ReviewItemScope,
    createdBy: row.created_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    confirmedAt: row.confirmed_at ?? null,
    rejectedAt: row.rejected_at ?? null,
    actions: buildActions(itemType, {
      id: row.id,
      projectId: row.project_id ?? null,
      meetingId: row.meeting_id ?? null,
    }),
  };
}

// 可见性:项目级候选对有项目管理权限的角色可见;个人级候选只对本人可见(admin 也不例外)。
// 与 designProjects 项目详情端点对 personal 候选始终按 created_by 过滤的现状一致。
const VISIBILITY_CLAUSE =
  "((scope = 'project' AND $1::boolean) OR (scope = 'personal' AND created_by = $2::uuid))";

async function loadSummary(
  user: JWTPayload,
  canManage: boolean,
  filter: ReviewInboxFilter
): Promise<ReviewInboxSummary> {
  const conditions = [VISIBILITY_CLAUSE, "status = 'pending'"];
  const params: any[] = [canManage, user.userId];
  if (filter.projectId) {
    params.push(filter.projectId);
    conditions.push(`project_id = $${params.length}`);
  }
  const sql = `
    WITH inbox AS (${INBOX_UNION_SQL})
    SELECT item_type, COUNT(*)::int AS n
    FROM inbox
    WHERE ${conditions.join(' AND ')}
    GROUP BY item_type
  `;
  const result = await query(sql, params);
  const pendingByType: Record<ReviewItemType, number> = {
    tool_memory: 0,
    meeting_memory: 0,
    team_memory: 0,
    project_retrospective: 0,
  };
  let pendingTotal = 0;
  for (const row of result.rows) {
    const key = row.item_type as ReviewItemType;
    if (key in pendingByType) {
      pendingByType[key] = row.n;
      pendingTotal += row.n;
    }
  }
  return { pendingTotal, pendingByType };
}

export async function listReviewInbox(
  filter: ReviewInboxFilter,
  user: JWTPayload
): Promise<ReviewInboxResult> {
  const canManage = canManageProjectScope(user.role);
  const limit = clamp(filter.limit ?? 50, 1, 200);
  const offset = Math.max(0, filter.offset ?? 0);

  const conditions = [VISIBILITY_CLAUSE];
  const params: any[] = [canManage, user.userId];

  const status = filter.status ?? 'pending';
  if (status !== 'all') {
    params.push(status);
    conditions.push(`status = $${params.length}`);
  }
  if (filter.itemType) {
    params.push(filter.itemType);
    conditions.push(`item_type = $${params.length}`);
  }
  if (filter.projectId) {
    params.push(filter.projectId);
    conditions.push(`project_id = $${params.length}`);
  }

  const listSql = `
    WITH inbox AS (${INBOX_UNION_SQL})
    SELECT *, COUNT(*) OVER()::int AS total_count
    FROM inbox
    WHERE ${conditions.join(' AND ')}
    ORDER BY created_at DESC
    LIMIT $${params.length + 1} OFFSET $${params.length + 2}
  `;
  const listResult = await query(listSql, [...params, limit, offset]);
  const items = listResult.rows.map(mapRow);
  const total = listResult.rows[0]?.total_count ?? 0;

  const summary = await loadSummary(user, canManage, filter);
  return { items, total, summary };
}
