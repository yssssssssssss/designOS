import { Router } from 'express';
import { z } from 'zod';
import { query } from '../utils/db';
import { authenticateToken, requireRole } from '../middleware/auth';
import {
  optionalUuidSchema,
  optionalTextSchema,
  tagsInputSchema,
  userRoleSchema,
  uuidSchema,
  validateInput,
} from '../utils/validation';
import { normalizeTags } from '../services/requirementWorkflow';

const router = Router();
router.use(authenticateToken);

const listUsersQuerySchema = z.object({
  role: userRoleSchema.optional(),
  search: optionalTextSchema(100),
});

const byRoleParamsSchema = z.object({
  role: userRoleSchema,
});

const byRoleQuerySchema = z.object({
  search: optionalTextSchema(100),
});

const updateUserSchema = z.object({
  displayName: optionalTextSchema(100),
  display_name: optionalTextSchema(100),
  designLeaderId: optionalUuidSchema,
  design_leader_id: optionalUuidSchema,
  role: userRoleSchema.optional(),
  tags: tagsInputSchema,
  isActive: z.boolean().optional(),
  is_active: z.boolean().optional(),
}).refine((data) => Object.values(data).some((value) => value !== undefined), {
  message: 'At least one field is required',
});

// List users (admin only)
router.get('/', requireRole('admin'), async (req, res) => {
  try {
    const parsed = validateInput(listUsersQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const { role, search } = parsed;
    let sql = `
      SELECT u.id, u.username, u.email, u.display_name, u.role, u.tags, u.avatar_url,
        u.design_leader_id, dl.display_name as design_leader_name,
        u.is_active, u.created_at
      FROM users u
      LEFT JOIN users dl ON u.design_leader_id = dl.id
      WHERE 1=1
    `;
    const params: any[] = [];
    let idx = 1;

    if (role) {
      sql += ` AND u.role = $${idx++}`;
      params.push(role);
    }
    if (search) {
      sql += ` AND (u.username ILIKE $${idx} OR u.display_name ILIKE $${idx} OR u.email ILIKE $${idx})`;
      params.push(`%${search}%`);
      idx++;
    }

    sql += ' ORDER BY u.created_at DESC';
    const result = await query(sql, params);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to list users' });
  }
});

// Get current user
router.get('/me', async (req, res) => {
  try {
    const result = await query(
      `SELECT u.id, u.username, u.email, u.display_name, u.role, u.tags, u.avatar_url,
        u.design_leader_id, dl.display_name as design_leader_name
       FROM users u
       LEFT JOIN users dl ON u.design_leader_id = dl.id
       WHERE u.id = $1`,
      [req.user!.userId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to get user' });
  }
});

// Get users by role (for assignment)
router.get('/by-role/:role', async (req, res) => {
  try {
    const parsedParams = validateInput(byRoleParamsSchema.safeParse(req.params), res);
    if (!parsedParams) return;

    const parsedQuery = validateInput(byRoleQuerySchema.safeParse(req.query), res);
    if (!parsedQuery) return;

    const { role } = parsedParams;
    const { search } = parsedQuery;

    let sql = `
      SELECT u.id, u.display_name, u.tags, u.design_leader_id, dl.display_name as design_leader_name
      FROM users u
      LEFT JOIN users dl ON u.design_leader_id = dl.id
      WHERE u.role = $1 AND u.is_active = true
    `;
    const params: any[] = [role];
    let idx = 2;

    if (search) {
      sql += ` AND (u.display_name ILIKE $${idx} OR u.username ILIKE $${idx} OR u.email ILIKE $${idx})`;
      params.push(`%${search}%`);
      idx++;
    }

    sql += ' ORDER BY u.display_name';

    const result = await query(sql, params);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to list users' });
  }
});

// Update user (admin only)
router.patch('/:id', requireRole('admin'), async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = validateInput(uuidSchema.safeParse(id), res);
    if (!parsedId) return;

    const parsed = validateInput(updateUserSchema.safeParse(req.body), res);
    if (!parsed) return;

    const displayName = parsed.displayName ?? parsed.display_name;
    const isActive = parsed.isActive ?? parsed.is_active;
    const requestedDesignLeaderId = parsed.designLeaderId ?? parsed.design_leader_id;

    if (parsedId === req.user!.userId && isActive === false) {
      return res.status(409).json({ success: false, error: 'Cannot deactivate your own account' });
    }

    const currentResult = await query('SELECT id, role FROM users WHERE id = $1', [parsedId]);
    if (currentResult.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const finalRole = parsed.role || currentResult.rows[0].role;
    let shouldUpdateDesignLeader = finalRole !== 'designer';
    let nextDesignLeaderId: string | null = null;

    if (requestedDesignLeaderId) {
      if (finalRole !== 'designer') {
        return res.status(409).json({ success: false, error: 'Only designers can be linked to a design leader' });
      }

      const leaderResult = await query(
        `SELECT id FROM users
         WHERE id = $1 AND role = 'design_leader' AND is_active = true`,
        [requestedDesignLeaderId]
      );
      if (leaderResult.rows.length === 0) {
        return res.status(409).json({ success: false, error: 'Design leader is invalid or inactive' });
      }

      shouldUpdateDesignLeader = true;
      nextDesignLeaderId = requestedDesignLeaderId;
    }

    const tagArray = parsed.tags !== undefined ? normalizeTags(parsed.tags) : undefined;

    const result = await query(
      `UPDATE users SET display_name = COALESCE($1, display_name), role = COALESCE($2, role),
       tags = COALESCE($3, tags), is_active = COALESCE($4, is_active),
       design_leader_id = CASE WHEN $5::boolean THEN $6 ELSE design_leader_id END
       WHERE id = $7 RETURNING *`,
      [displayName, parsed.role, tagArray, isActive, shouldUpdateDesignLeader, nextDesignLeaderId, parsedId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to update user' });
  }
});

export { router as userRouter };
