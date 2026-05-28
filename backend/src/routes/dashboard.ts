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

// Dashboard stats
router.get('/stats', async (req, res) => {
  try {
    const user = req.user!;
    let baseQuery = 'FROM requirements WHERE 1=1';
    const params: any[] = [];

    if (user.role === 'requester') {
      baseQuery += ' AND requester_id = $1';
      params.push(user.userId);
    } else if (user.role === 'designer') {
      baseQuery += ' AND designer_id = $1';
      params.push(user.userId);
    }

    const totalResult = await query(`SELECT COUNT(*) ${baseQuery}`, params);
    const completedResult = await query(`SELECT COUNT(*) ${baseQuery} AND status = 'completed'`, params);
    const inProgressResult = await query(`SELECT COUNT(*) ${baseQuery} AND status IN ('designing', 'design_review', 'pending_review', 'full_doc_ready')`, params);
    const pendingResult = await query(`SELECT COUNT(*) ${baseQuery} AND status IN ('draft', 'clarifying', 'clarified')`, params);

    // Status breakdown
    const statusResult = await query(
      `SELECT status, COUNT(*) as count ${baseQuery} GROUP BY status`,
      params
    );

    res.json({
      success: true,
      data: {
        total: parseInt(totalResult.rows[0].count),
        completed: parseInt(completedResult.rows[0].count),
        inProgress: parseInt(inProgressResult.rows[0].count),
        pending: parseInt(pendingResult.rows[0].count),
        statusBreakdown: statusResult.rows,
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
      WHERE 1=1
    `;
    const params: any[] = [];
    let idx = 1;

    if (user.role === 'requester') {
      sql += ` AND r.requester_id = $${idx++}`;
      params.push(user.userId);
    } else if (user.role === 'designer') {
      sql += ` AND r.designer_id = $${idx++}`;
      params.push(user.userId);
    }

    sql += ` ORDER BY l.created_at DESC LIMIT $${idx++}`;
    params.push(limit);

    const result = await query(sql, params);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to get activity' });
  }
});

// Kanban board data
router.get('/kanban', async (req, res) => {
  try {
    const user = req.user!;
    let sql = `
      SELECT r.id, r.title, r.status, r.priority, r.deadline, r.updated_at,
        req.display_name as requester_name,
        dl.display_name as design_leader_name,
        d.display_name as designer_name
      FROM requirements r
      LEFT JOIN users req ON r.requester_id = req.id
      LEFT JOIN users dl ON r.design_leader_id = dl.id
      LEFT JOIN users d ON r.designer_id = d.id
      WHERE 1=1
    `;
    const params: any[] = [];
    let idx = 1;

    if (user.role === 'requester') {
      sql += ` AND r.requester_id = $${idx++}`;
      params.push(user.userId);
    } else if (user.role === 'designer') {
      sql += ` AND r.designer_id = $${idx++}`;
      params.push(user.userId);
    }

    sql += ' ORDER BY r.priority DESC, r.updated_at DESC';
    const result = await query(sql, params);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to get kanban data' });
  }
});

export { router as dashboardRouter };
