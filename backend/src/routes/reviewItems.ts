import { Router } from 'express';
import { z } from 'zod';
import { authenticateToken } from '../middleware/auth';
import { listReviewInbox, ReviewInboxFilter } from '../services/reviewInboxService';
import { isHttpError } from '../utils/httpError';
import { validateInput } from '../utils/validation';

const router = Router();
router.use(authenticateToken);

const listQuerySchema = z.object({
  status: z.enum(['pending', 'confirmed', 'rejected', 'superseded', 'all']).default('pending'),
  itemType: z
    .enum(['tool_memory', 'meeting_memory', 'team_memory', 'project_retrospective'])
    .optional(),
  projectId: z.string().trim().min(1).max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

function sendReviewError(res: any, err: unknown, fallback: string) {
  if (isHttpError(err)) {
    return res.status(err.status).json({ success: false, error: err.message });
  }
  console.error(fallback, err);
  return res.status(500).json({ success: false, error: fallback });
}

router.get('/', async (req, res) => {
  try {
    const parsed = validateInput(listQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const filter: ReviewInboxFilter = {
      status: parsed.status,
      itemType: parsed.itemType,
      projectId: parsed.projectId,
      limit: parsed.limit,
      offset: parsed.offset,
    };
    const result = await listReviewInbox(filter, req.user!);
    res.json({ success: true, data: result });
  } catch (err) {
    sendReviewError(res, err, 'Failed to list review inbox');
  }
});

export const reviewItemRouter = router;
