import { query } from '../utils/db';

export async function getProjectMeetingAttention(projectId: string) {
  const nowIso = new Date().toISOString();
  const [scheduled, pending, actions, unresolvedRisks] = await Promise.all([
    query(
      `SELECT g.id AS goal_id, g.title, g.preset_key, g.scheduled_at, g.duration_minutes,
              m.id AS meeting_id, m.status AS meeting_status, m.title AS meeting_title
       FROM meeting_goals g
       LEFT JOIN LATERAL (
         SELECT id, status, title FROM meetings
         WHERE meetings.goal_id = g.id
         ORDER BY meetings.created_at DESC
         LIMIT 1
       ) m ON true
       WHERE g.project_id = $1
         AND g.scheduled_at IS NOT NULL
         AND g.scheduled_at >= $2
       ORDER BY g.scheduled_at ASC
       LIMIT 20`,
      [projectId, nowIso]
    ),
    query(
      `SELECT c.id, c.meeting_id, c.type, c.title, c.created_at
       FROM meeting_memory_update_candidates c
       WHERE c.project_id = $1 AND c.status = 'pending'
       ORDER BY c.created_at DESC
       LIMIT 50`,
      [projectId]
    ),
    query(
      `SELECT pm.id, pm.meeting_id, pm.title, pm.content, pm.metadata, pm.created_at
       FROM project_memories pm
       WHERE pm.project_id = $1
         AND pm.type = 'action_item'
         AND pm.status = 'active'
         AND COALESCE(pm.metadata->>'executionStatus', 'open') = 'open'
       ORDER BY pm.metadata->>'dueAt' ASC NULLS LAST, pm.created_at DESC
       LIMIT 100`,
      [projectId]
    ),
    query(
      `SELECT pm.id, pm.meeting_id, pm.title, pm.content, pm.created_at
       FROM project_memories pm
       WHERE pm.project_id = $1
         AND pm.type = 'risk'
         AND pm.status = 'active'
       ORDER BY pm.created_at DESC
       LIMIT 50`,
      [projectId]
    ),
  ]);

  const overdueActions: any[] = [];
  const incompleteActions: any[] = [];
  for (const row of actions.rows) {
    const metadata = row.metadata || {};
    const dueAt: string | undefined = metadata.dueAt;
    const owner: string | undefined = metadata.owner;
    const missing: string[] = [];
    if (!owner) missing.push('owner');
    if (!dueAt) missing.push('dueAt');
    const entry = {
      id: row.id,
      meetingId: row.meeting_id,
      title: row.title,
      content: row.content,
      owner: owner || null,
      dueAt: dueAt || null,
      executionStatus: metadata.executionStatus || 'open',
      createdAt: row.created_at,
    };
    if (dueAt && dueAt < nowIso) {
      overdueActions.push({ ...entry, reason: 'overdue' });
    } else if (missing.length > 0) {
      incompleteActions.push({ ...entry, missing });
    }
  }

  return {
    scheduledMeetings: scheduled.rows.map((row: any) => ({
      goalId: row.goal_id,
      meetingId: row.meeting_id,
      title: row.meeting_title || row.title,
      presetKey: row.preset_key,
      scheduledAt: row.scheduled_at,
      durationMinutes: row.duration_minutes,
      meetingStatus: row.meeting_status,
    })),
    pendingCandidates: pending.rows.map((row: any) => ({
      id: row.id,
      meetingId: row.meeting_id,
      type: row.type,
      title: row.title,
      createdAt: row.created_at,
      reason: 'needs_confirmation',
    })),
    overdueActions,
    incompleteActions,
    unresolvedRisks: unresolvedRisks.rows.map((row: any) => ({
      id: row.id,
      meetingId: row.meeting_id,
      title: row.title,
      content: row.content,
      createdAt: row.created_at,
    })),
  };
}

export async function getProjectMeetingMetrics(projectId: string) {
  const nowIso = new Date().toISOString();
  const [presets, candidates, actions, supersededDecisions] = await Promise.all([
    query(
      `SELECT preset_key, COUNT(*)::int AS count
       FROM meeting_goals
       WHERE project_id = $1
       GROUP BY preset_key
       ORDER BY count DESC`,
      [projectId]
    ),
    query(
      `SELECT status, COUNT(*)::int AS count
       FROM meeting_memory_update_candidates
       WHERE project_id = $1
       GROUP BY status`,
      [projectId]
    ),
    query(
      `SELECT metadata
       FROM project_memories
       WHERE project_id = $1
         AND type = 'action_item'
         AND status = 'active'`,
      [projectId]
    ),
    query(
      `SELECT COUNT(*)::int AS count
       FROM project_memories
       WHERE project_id = $1
         AND type = 'decision'
         AND status = 'superseded'`,
      [projectId]
    ),
  ]);

  let totalOpen = 0;
  let withOwner = 0;
  let withDueAt = 0;
  let overdue = 0;
  let done = 0;
  for (const row of actions.rows) {
    const metadata = row.metadata || {};
    const executionStatus = metadata.executionStatus || 'open';
    if (executionStatus === 'done') {
      done += 1;
      continue;
    }
    if (executionStatus === 'cancelled') continue;
    totalOpen += 1;
    if (metadata.owner) withOwner += 1;
    if (metadata.dueAt) withDueAt += 1;
    if (metadata.dueAt && metadata.dueAt < nowIso) overdue += 1;
  }

  const candidateCounts: Record<string, number> = {};
  for (const row of candidates.rows) candidateCounts[row.status] = row.count;

  return {
    presets: presets.rows.map((row: any) => ({ presetKey: row.preset_key, count: row.count })),
    candidates: {
      pending: candidateCounts.pending || 0,
      confirmed: candidateCounts.confirmed || 0,
      rejected: candidateCounts.rejected || 0,
    },
    actionItems: {
      totalOpen,
      done,
      withOwner,
      withDueAt,
      overdue,
      ownerCompletionRate: totalOpen > 0 ? Math.round((withOwner / totalOpen) * 100) : null,
      dueCompletionRate: totalOpen > 0 ? Math.round((withDueAt / totalOpen) * 100) : null,
    },
    supersededDecisions: supersededDecisions.rows[0]?.count || 0,
  };
}
