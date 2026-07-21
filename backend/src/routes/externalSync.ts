import { Router } from 'express';
import { Pool } from 'pg';
import { z } from 'zod';
import { authenticateToken, requireRole } from '../middleware/auth';
import {
  syncTaobaoCompetitorsWithStats,
  taobaoDatabaseUrlFromEnv,
} from '../services/externalKnowledgeSync';
import { query } from '../utils/db';
import { validateInput } from '../utils/validation';

const router = Router();
router.use(authenticateToken);

const taobaoSyncSchema = z.object({
  limit: z.number().int().min(1).max(1000).optional(),
});

let taobaoSyncRunning = false;

router.post('/taobao', requireRole('admin', 'design_leader'), async (req, res) => {
  const parsed = validateInput(taobaoSyncSchema.safeParse(req.body || {}), res);
  if (!parsed) return;

  if (taobaoSyncRunning) {
    return res.status(409).json({ success: false, error: 'Taobao sync is already running' });
  }

  taobaoSyncRunning = true;
  const sourcePool = new Pool({
    connectionString: taobaoDatabaseUrlFromEnv(),
    max: 4,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 3000,
  });

  try {
    const envLimit = parseInt(process.env.TAOBAO_SYNC_LIMIT || '200', 10);
    const limit = parsed.limit || (Number.isInteger(envLimit) && envLimit > 0 ? Math.min(envLimit, 1000) : 200);
    const stats = await syncTaobaoCompetitorsWithStats(sourcePool.query.bind(sourcePool), query, limit);
    res.json({ success: true, data: stats });
  } catch (err) {
    console.error('Taobao external sync error:', err);
    res.status(500).json({ success: false, error: 'Failed to sync taobao competitors' });
  } finally {
    taobaoSyncRunning = false;
    await sourcePool.end();
  }
});

export { router as externalSyncRouter };
