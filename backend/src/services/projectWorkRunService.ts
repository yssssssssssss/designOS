import { query } from '../utils/db';
import { JWTPayload } from '../types';
import { ensureProjectWorkspaceAccess } from './projectAccess';

export type ProjectWorkRunKind = 'tool_run' | 'research_run' | 'meeting_candidate';
export type ProjectWorkRunStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'superseded'
  | 'waiting_confirmation'
  | 'waiting_approval';

export type ProjectWorkRun = {
  id: string;
  sourceId: string;
  kind: ProjectWorkRunKind;
  title: string;
  status: ProjectWorkRunStatus;
  projectId: string;
  requirementId?: string;
  triggeredBy?: string;
  createdAt?: string;
  startedAt?: string;
  completedAt?: string;
  capabilityKey?: string;
  input?: unknown;
  output?: unknown;
  error?: string;
  sourceLinks: Array<{ id: string; title: string; href: string }>;
  memoryCandidateSummary: { total: number; pending: number; confirmed: number; rejected: number };
  actions: { detail: string; confirm?: string };
};

type ToolRunRow = {
  id: string;
  project_id: string;
  requirement_id?: string | null;
  command: string;
  title: string;
  status: string;
  input?: unknown;
  result?: unknown;
  error?: string | null;
  created_by?: string | null;
  created_at?: Date | string | null;
  updated_at?: Date | string | null;
  memory_candidate_count?: number | string | null;
  pending_memory_candidate_count?: number | string | null;
  confirmed_memory_candidate_count?: number | string | null;
  rejected_memory_candidate_count?: number | string | null;
};

type ResearchRunRow = {
  id: string;
  project_id: string;
  original_input: string;
  task_type?: string | null;
  status: string;
  created_by?: string | null;
  created_at?: Date | string | null;
  updated_at?: Date | string | null;
  report_snapshot?: unknown;
  orchestration_error?: string | null;
};

type MeetingCandidateRow = {
  id: string;
  project_id: string;
  requirement_id?: string | null;
  meeting_id: string;
  type: string;
  title: string;
  content: string;
  status: string;
  created_by?: string | null;
  created_at?: Date | string | null;
  updated_at?: Date | string | null;
  confidence?: number | string | null;
};

const emptyCandidateSummary = { total: 0, pending: 0, confirmed: 0, rejected: 0 };

function toIso(value: unknown) {
  if (!value) return undefined;
  return new Date(String(value)).toISOString();
}

function toolRunStatus(status: string): ProjectWorkRunStatus {
  if (status === 'requires_confirmation') return 'waiting_confirmation';
  if (status === 'queued' || status === 'running' || status === 'completed' || status === 'failed' || status === 'cancelled') return status;
  return 'failed';
}

function researchRunStatus(status: string): ProjectWorkRunStatus {
  if (status === 'plan_pending_confirmation') return 'waiting_confirmation';
  if (status === 'draft') return 'waiting_approval';
  if (status === 'confirmed') return 'queued';
  if (status === 'running' || status === 'completed' || status === 'failed' || status === 'cancelled') return status;
  return 'failed';
}

function candidateStatus(status: string): ProjectWorkRunStatus {
  if (status === 'pending') return 'waiting_confirmation';
  if (status === 'confirmed') return 'completed';
  if (status === 'rejected') return 'cancelled';
  if (status === 'superseded') return 'superseded';
  return 'failed';
}

export function mapToolRunToWorkRun(row: ToolRunRow): ProjectWorkRun {
  const projectId = String(row.project_id);
  const status = toolRunStatus(String(row.status));
  return {
    id: `tool_run:${row.id}`,
    sourceId: String(row.id),
    kind: 'tool_run',
    title: String(row.title),
    status,
    projectId,
    requirementId: row.requirement_id || undefined,
    triggeredBy: row.created_by || undefined,
    createdAt: toIso(row.created_at),
    startedAt: toIso(row.created_at),
    completedAt: status === 'completed' || status === 'failed' || status === 'cancelled' ? toIso(row.updated_at) : undefined,
    capabilityKey: String(row.command),
    input: row.input || undefined,
    output: row.result || undefined,
    error: row.error || undefined,
    sourceLinks: [],
    memoryCandidateSummary: {
      total: Number(row.memory_candidate_count || 0),
      pending: Number(row.pending_memory_candidate_count || 0),
      confirmed: Number(row.confirmed_memory_candidate_count || 0),
      rejected: Number(row.rejected_memory_candidate_count || 0),
    },
    actions: {
      detail: `/projects/${projectId}/tools/runs/${row.id}`,
      ...(status === 'waiting_confirmation' ? { confirm: `/api/tools/runs/${row.id}/confirm` } : {}),
    },
  };
}

export function mapResearchRunToWorkRun(row: ResearchRunRow): ProjectWorkRun {
  const projectId = String(row.project_id);
  const status = researchRunStatus(String(row.status));
  return {
    id: `research_run:${row.id}`,
    sourceId: String(row.id),
    kind: 'research_run',
    title: row.task_type ? `研究：${row.task_type}` : '研究任务',
    status,
    projectId,
    triggeredBy: row.created_by || undefined,
    createdAt: toIso(row.created_at),
    startedAt: status === 'running' || status === 'completed' || status === 'failed' ? toIso(row.updated_at) : undefined,
    completedAt: status === 'completed' || status === 'failed' || status === 'cancelled' ? toIso(row.updated_at) : undefined,
    capabilityKey: row.task_type || undefined,
    input: row.original_input ? { text: row.original_input } : undefined,
    output: row.report_snapshot || undefined,
    error: row.orchestration_error || undefined,
    sourceLinks: [],
    memoryCandidateSummary: emptyCandidateSummary,
    actions: {
      detail: `/projects/${projectId}/research?runId=${row.id}`,
    },
  };
}
export function mapMeetingCandidateToWorkRun(row: MeetingCandidateRow): ProjectWorkRun {
  const projectId = String(row.project_id);
  const status = candidateStatus(String(row.status));
  return {
    id: `meeting_candidate:${row.id}`,
    sourceId: String(row.id),
    kind: 'meeting_candidate',
    title: String(row.title),
    status,
    projectId,
    requirementId: row.requirement_id || undefined,
    triggeredBy: row.created_by || undefined,
    createdAt: toIso(row.created_at),
    completedAt: status === 'completed' || status === 'cancelled' ? toIso(row.updated_at) : undefined,
    capabilityKey: `meeting.${row.type}`,
    input: { meetingId: row.meeting_id, type: row.type, confidence: row.confidence },
    output: { content: row.content },
    sourceLinks: [],
    memoryCandidateSummary: {
      total: 1,
      pending: status === 'waiting_confirmation' ? 1 : 0,
      confirmed: status === 'completed' ? 1 : 0,
      rejected: status === 'cancelled' ? 1 : 0,
    },
    actions: {
      detail: `/meetings/${row.meeting_id}`,
      ...(status === 'waiting_confirmation'
        ? { confirm: `/api/meetings/${row.meeting_id}/memory-updates/${row.id}/confirm` }
        : {}),
    },
  };
}


export async function listProjectWorkRuns(projectId: string, user: JWTPayload, limit: number) {
  await ensureProjectWorkspaceAccess(projectId, user);

  const toolRuns = await query(
    `
    SELECT
      r.*,
      COALESCE(candidate_stats.memory_candidate_count, 0)::int AS memory_candidate_count,
      COALESCE(candidate_stats.pending_memory_candidate_count, 0)::int AS pending_memory_candidate_count,
      COALESCE(candidate_stats.confirmed_memory_candidate_count, 0)::int AS confirmed_memory_candidate_count,
      COALESCE(candidate_stats.rejected_memory_candidate_count, 0)::int AS rejected_memory_candidate_count
    FROM tool_runs r
    LEFT JOIN LATERAL (
      SELECT
        COUNT(*)::int AS memory_candidate_count,
        COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_memory_candidate_count,
        COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed_memory_candidate_count,
        COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected_memory_candidate_count
      FROM tool_memory_candidates
      WHERE tool_run_id = r.id
    ) candidate_stats ON TRUE
    WHERE r.project_id = $1::text
    ORDER BY r.created_at DESC
    LIMIT $2
    `,
    [projectId, limit]
  );
  const researchRuns = await query(
    `
    SELECT *
    FROM research_runs
    WHERE project_id = $1
    ORDER BY created_at DESC
    LIMIT $2
    `,
    [projectId, limit]
  );
  const meetingCandidates = await query(
    `
    SELECT *
    FROM meeting_memory_update_candidates
    WHERE project_id = $1::text
    ORDER BY created_at DESC
    LIMIT $2
    `,
    [projectId, limit]
  );

  return [
    ...toolRuns.rows.map(mapToolRunToWorkRun),
    ...researchRuns.rows.map(mapResearchRunToWorkRun),
    ...meetingCandidates.rows.map(mapMeetingCandidateToWorkRun),
  ]
    .sort((left, right) => (right.createdAt || '').localeCompare(left.createdAt || ''))
    .slice(0, limit);
}

export async function getProjectWorkRun(projectId: string, workRunId: string, user: JWTPayload) {
  const runs = await listProjectWorkRuns(projectId, user, 100);
  return runs.find((run) => run.id === workRunId) || null;
}
