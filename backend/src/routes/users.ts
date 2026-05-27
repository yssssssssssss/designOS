import { Router } from 'express';
import { query } from '../utils/db';
import { authenticateToken, requireRole } from '../middleware/auth';

const router = Router();
router.use(authenticateToken);

// List users (admin only)
router.get('/', requireRole('admin'), async (req, res) => {
  try {
    const { role, search } = req.query;
    let sql = 'SELECT id, username, email, display_name, role, tags, avatar_url, is_active, created_at FROM users WHERE 1=1';
    const params: any[] = [];
    let idx = 1;

    if (role) {
      sql += ` AND role = $${idx++}`;
      params.push(role);
    }
    if (search) {
      sql += ` AND (username ILIKE $${idx} OR display_name ILIKE $${idx} OR email ILIKE $${idx})`;
      params.push(`%${search}%`);
      idx++;
    }

    sql += ' ORDER BY created_at DESC';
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
      'SELECT id, username, email, display_name, role, tags, avatar_url FROM users WHERE id = $1',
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
    const { role } = req.params;
    const { search } = req.query;

    let sql = 'SELECT id, display_name, tags FROM users WHERE role = $1 AND is_active = true';
    const params: any[] = [role];
    let idx = 2;

    if (search) {
      sql += ` AND (display_name ILIKE $${idx} OR username ILIKE $${idx} OR email ILIKE $${idx})`;
      params.push(`%${search}%`);
      idx++;
    }

    sql += ' ORDER BY display_name';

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
    const { displayName, role, tags, isActive } = req.body;

    const result = await query(
      `UPDATE users SET display_name = COALESCE($1, display_name), role = COALESCE($2, role),
       tags = COALESCE($3, tags), is_active = COALESCE($4, is_active)
       WHERE id = $5 RETURNING *`,
      [displayName, role, tags, isActive, id]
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
