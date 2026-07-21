import { Router } from 'express';
import { z } from 'zod';
import { authenticateToken } from '../middleware/auth';
import {
  getOxygenStatus,
  searchOxygenComments,
  searchOxygenKnowledge,
  searchOxygenProducts,
} from '../services/oxygenConnector';
import {
  getJoyspaceStatus,
  searchJoyspaceDocuments,
} from '../services/joyspaceConnector';
import { isHttpError } from '../utils/httpError';
import { validateInput } from '../utils/validation';

const router = Router();
router.use(authenticateToken);

const searchSchema = z.object({
  query: z.string().trim().min(1).max(200),
  limit: z.coerce.number().int().min(1).max(30).default(10),
});

const joyspaceSearchSchema = searchSchema.extend({
  scope: z.enum(['auto', 'related', 'all', 'team']).default('auto'),
  team: z.string().trim().max(120).optional(),
  filter: z.string().trim().max(80).optional(),
});

function sendConnectorError(res: any, err: unknown, fallback: string) {
  if (isHttpError(err)) {
    return res.status(err.status).json({ success: false, error: err.message });
  }

  if (err instanceof z.ZodError) {
    return res.status(400).json({
      success: false,
      error: 'Invalid connector input',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  console.error(fallback, err);
  return res.status(500).json({ success: false, error: fallback });
}

router.get('/oxygen/status', async (_req, res) => {
  try {
    const status = await getOxygenStatus();
    res.json({ success: true, data: status });
  } catch (err) {
    sendConnectorError(res, err, 'Failed to get Oxygen status');
  }
});

router.post('/oxygen/metasearch/search', async (req, res) => {
  try {
    const parsed = validateInput(searchSchema.safeParse(req.body), res);
    if (!parsed) return;

    const result = await searchOxygenProducts(parsed);
    res.json({ success: true, data: result });
  } catch (err) {
    sendConnectorError(res, err, 'Failed to search Oxygen metasearch');
  }
});

router.post('/oxygen/kb/search', async (req, res) => {
  try {
    const parsed = validateInput(searchSchema.safeParse(req.body), res);
    if (!parsed) return;

    const result = await searchOxygenKnowledge(parsed);
    res.json({ success: true, data: result });
  } catch (err) {
    sendConnectorError(res, err, 'Failed to search Oxygen knowledge base');
  }
});

router.post('/oxygen/comments/search', async (req, res) => {
  try {
    const parsed = validateInput(searchSchema.safeParse(req.body), res);
    if (!parsed) return;

    const result = await searchOxygenComments(parsed);
    res.json({ success: true, data: result });
  } catch (err) {
    sendConnectorError(res, err, 'Failed to search Oxygen comments');
  }
});

router.get('/joyspace/status', async (_req, res) => {
  try {
    const status = await getJoyspaceStatus();
    res.json({ success: true, data: status });
  } catch (err) {
    sendConnectorError(res, err, 'Failed to get JoySpace status');
  }
});

router.post('/joyspace/search', async (req, res) => {
  try {
    const parsed = validateInput(joyspaceSearchSchema.safeParse(req.body), res);
    if (!parsed) return;

    const result = await searchJoyspaceDocuments(parsed);
    res.json({ success: true, data: result });
  } catch (err) {
    sendConnectorError(res, err, 'Failed to search JoySpace documents');
  }
});

export { router as oxygenConnectorRouter };
