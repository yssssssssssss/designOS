import { Router } from 'express';
import { z } from 'zod';
import { query } from '../utils/db';
import { authenticateToken } from '../middleware/auth';
import { validateInput } from '../utils/validation';

const router = Router();
router.use(authenticateToken);

const activityQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const recentRequirementsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(5),
});

const kanbanQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  limitPerStatus: z.coerce.number().int().min(1).max(50).default(20),
});

function appendDashboardScope(baseSql: string, params: any[], user: NonNullable<Express.Request['user']>) {
  let sql = baseSql;
  let idx = params.length + 1;

  if (user.role === 'requester') {
    sql += ` AND r.requester_id = $${idx++}`;
    params.push(user.userId);
  } else if (user.role === 'designer') {
    sql += ` AND r.designer_id = $${idx++}`;
    params.push(user.userId);
  } else if (user.role === 'design_leader') {
    sql += ` AND (
      r.design_leader_id = $${idx}
      OR EXISTS (
        SELECT 1
        FROM users scoped_designer
        WHERE scoped_designer.id = r.designer_id
          AND scoped_designer.design_leader_id = $${idx}
      )
    )`;
    params.push(user.userId);
    idx++;
  }

  return { sql, idx };
}

// Dashboard stats
router.get('/stats', async (req, res) => {
  try {
    const user = req.user!;
    const params: any[] = [];
    const scoped = appendDashboardScope('r.deleted_at IS NULL', params, user);

    const statsResult = await query(
      `WITH scoped_requirements AS (
         SELECT r.*
         FROM requirements r
         WHERE ${scoped.sql}
       ),
       summary AS (
         SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
           COUNT(*) FILTER (WHERE status IN ('designing', 'design_review', 'pending_review', 'full_doc_ready'))::int AS in_progress,
           COUNT(*) FILTER (WHERE status IN ('draft', 'clarifying', 'clarified'))::int AS pending
         FROM scoped_requirements
       ),
       status_breakdown AS (
         SELECT COALESCE(jsonb_object_agg(status, count), '{}'::jsonb) AS data
         FROM (
           SELECT status, COUNT(*)::int AS count
           FROM scoped_requirements
           GROUP BY status
         ) grouped_status
       ),
       monthly_stats AS (
         SELECT COALESCE(jsonb_agg(jsonb_build_object('month', month, 'count', count) ORDER BY month), '[]'::jsonb) AS data
         FROM (
           SELECT to_char(months.month, 'YYYY-MM') AS month, COUNT(sr.id)::int AS count
           FROM generate_series(
             date_trunc('month', CURRENT_DATE) - interval '5 months',
             date_trunc('month', CURRENT_DATE),
             interval '1 month'
           ) AS months(month)
           LEFT JOIN scoped_requirements sr ON date_trunc('month', sr.created_at) = months.month
           GROUP BY months.month
         ) grouped_months
       ),
       total_users AS (
         SELECT CASE
           WHEN $${params.length + 1}::boolean THEN (SELECT COUNT(*)::int FROM users WHERE is_active = true)
           WHEN $${params.length + 2}::boolean THEN (
             SELECT COUNT(*)::int
             FROM users
             WHERE is_active = true
               AND role = 'designer'
               AND design_leader_id = $${params.length + 3}
           )
           ELSE 0
         END AS count
       )
       SELECT
         summary.total,
         summary.completed,
         summary.in_progress,
         summary.pending,
         status_breakdown.data AS status_breakdown,
         monthly_stats.data AS monthly_stats,
         total_users.count AS total_users
       FROM summary, status_breakdown, monthly_stats, total_users`,
      [...params, user.role === 'admin', user.role === 'design_leader', user.userId]
    );

    const stats = statsResult.rows[0];

    res.json({
      success: true,
      data: {
        total: stats.total,
        totalRequirements: stats.total,
        completed: stats.completed,
        inProgress: stats.in_progress,
        pending: stats.pending,
        totalUsers: stats.total_users,
        statusBreakdown: stats.status_breakdown,
        monthlyStats: stats.monthly_stats,
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to get stats' });
  }
});

// Recent activity
router.get('/activity', async (req, res) => {
  try {
    const parsed = validateInput(activityQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const { limit } = parsed;
    const user = req.user!;

    let sql = `
      SELECT l.*, r.title as requirement_title, u.display_name as actor_name
      FROM activity_logs l
      JOIN requirements r ON l.requirement_id = r.id
      JOIN users u ON l.actor_id = u.id
      WHERE r.deleted_at IS NULL
    `;
    const params: any[] = [];
    const scoped = appendDashboardScope(sql, params, user);
    sql = scoped.sql;
    let idx = scoped.idx;

    sql += ` ORDER BY l.created_at DESC LIMIT $${idx++}`;
    params.push(limit);

    const result = await query(sql, params);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to get activity' });
  }
});

// Recently updated requirements using the dashboard role scope.
router.get('/recent-requirements', async (req, res) => {
  try {
    const parsed = validateInput(recentRequirementsQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const user = req.user!;
    const params: any[] = [];
    const scoped = appendDashboardScope(`
      FROM requirements r
      LEFT JOIN users req ON r.requester_id = req.id
      LEFT JOIN users dl ON r.design_leader_id = dl.id
      LEFT JOIN users d ON r.designer_id = d.id
      WHERE r.deleted_at IS NULL
    `, params, user);

    const result = await query(`
      SELECT r.id, r.title, r.status, r.priority, r.updated_at,
        req.display_name as requester_name,
        dl.display_name as design_leader_name,
        d.display_name as designer_name
      ${scoped.sql}
      ORDER BY r.updated_at DESC
      LIMIT $${scoped.idx}
    `, [...params, parsed.limit]);

    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to get recent requirements' });
  }
});

// Kanban board data
router.get('/kanban', async (req, res) => {
  try {
    const parsed = validateInput(kanbanQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const { q, limitPerStatus } = parsed;
    const user = req.user!;
    let fromSql = `
      FROM requirements r
      LEFT JOIN users req ON r.requester_id = req.id
      LEFT JOIN users dl ON r.design_leader_id = dl.id
      LEFT JOIN users d ON r.designer_id = d.id
      WHERE r.deleted_at IS NULL
    `;
    const params: any[] = [];
    const scoped = appendDashboardScope(fromSql, params, user);
    fromSql = scoped.sql;
    let idx = scoped.idx;

    if (q) {
      fromSql += ` AND (
        r.title ILIKE $${idx}
        OR r.description ILIKE $${idx}
        OR req.display_name ILIKE $${idx}
        OR dl.display_name ILIKE $${idx}
        OR d.display_name ILIKE $${idx}
      )`;
      params.push(`%${q}%`);
      idx++;
    }

    const countResult = await query(`
      SELECT r.status, COUNT(*)::int AS count
      ${fromSql}
      GROUP BY r.status
    `, params);

    const result = await query(`
      SELECT r.id, r.title, r.status, r.priority, r.deadline, r.updated_at,
        req.display_name as requester_name,
        dl.display_name as design_leader_name,
        d.display_name as designer_name,
        r.status_total
      FROM (
        SELECT r.*,
          COUNT(*) OVER (PARTITION BY r.status)::int AS status_total,
          ROW_NUMBER() OVER (
            PARTITION BY r.status
            ORDER BY
              CASE r.priority
                WHEN 'urgent' THEN 4
                WHEN 'high' THEN 3
                WHEN 'medium' THEN 2
                ELSE 1
              END DESC,
              r.updated_at DESC
          ) AS status_rank
        ${fromSql}
      ) r
      LEFT JOIN users req ON r.requester_id = req.id
      LEFT JOIN users dl ON r.design_leader_id = dl.id
      LEFT JOIN users d ON r.designer_id = d.id
      WHERE r.status_rank <= $${idx++}
      ORDER BY
        CASE r.priority
          WHEN 'urgent' THEN 4
          WHEN 'high' THEN 3
          WHEN 'medium' THEN 2
          ELSE 1
        END DESC,
        r.updated_at DESC
    `, [...params, limitPerStatus]);

    const statusCounts = countResult.rows.reduce((acc: Record<string, number>, row: any) => {
      acc[row.status] = row.count;
      return acc;
    }, {});

    res.json({
      success: true,
      data: result.rows,
      meta: {
        statusCounts,
        total: countResult.rows.reduce((sum: number, row: any) => sum + row.count, 0),
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to get kanban data' });
  }
});

export { router as dashboardRouter };
