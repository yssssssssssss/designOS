import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt, { Secret } from 'jsonwebtoken';
import { z } from 'zod';
import { query } from '../utils/db';
import { config } from '../config';
import { authRateLimiter } from '../middleware/rateLimit';
import { validateInput } from '../utils/validation';

const router = Router();

const registerSchema = z.object({
  username: z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9_-]+$/),
  email: z.string().trim().email().max(100),
  password: z.string().min(6).max(128),
  displayName: z.string().trim().min(1).max(100),
  role: z.literal('requester').optional(),
});

const loginSchema = z.object({
  username: z.string().trim().min(1).max(50),
  password: z.string().min(1).max(128),
});

// Register
router.post('/register', authRateLimiter, async (req, res) => {
  try {
    const parsed = validateInput(registerSchema.safeParse(req.body), res);
    if (!parsed) return;

    const { username, email, password, displayName } = parsed;
    const role = 'requester';

    const existing = await query('SELECT id FROM users WHERE username = $1 OR email = $2', [username, email]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ success: false, error: 'Username or email already exists' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const result = await query(
      `INSERT INTO users (username, email, password_hash, display_name, role)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [username, email, hashedPassword, displayName, role]
    );

    const user = result.rows[0];
    const token = jwt.sign(
      { userId: user.id, username: user.username, role: user.role },
      config.jwt.secret as Secret,
      { expiresIn: config.jwt.expiresIn } as any
    );

    res.status(201).json({
      success: true,
      data: { token, user: { id: user.id, username, email, displayName, role: user.role } }
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ success: false, error: 'Registration failed' });
  }
});

// Login
router.post('/login', authRateLimiter, async (req, res) => {
  try {
    const parsed = validateInput(loginSchema.safeParse(req.body), res);
    if (!parsed) return;

    const { username, password } = parsed;

    const result = await query('SELECT * FROM users WHERE username = $1 AND is_active = true', [username]);
    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, error: 'Invalid credentials' });
    }

    const user = result.rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ success: false, error: 'Invalid credentials' });
    }

    const token = jwt.sign(
      { userId: user.id, username: user.username, role: user.role },
      config.jwt.secret as Secret,
      { expiresIn: config.jwt.expiresIn } as any
    );

    res.json({
      success: true,
      data: {
        token,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          displayName: user.display_name,
          role: user.role,
          avatarUrl: user.avatar_url,
        }
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, error: 'Login failed' });
  }
});

export { router as authRouter };
