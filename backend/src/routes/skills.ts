import multer from 'multer';
import { Router } from 'express';
import { z } from 'zod';
import { authenticateToken } from '../middleware/auth';
import {
  deleteMarkdownSkill,
  getMarkdownSkill,
  listMarkdownSkills,
  saveUploadedMarkdownSkill,
  setMarkdownSkillEnabled,
} from '../services/markdownSkillRegistry';
import { isHttpError } from '../utils/httpError';
import { handleUploadError } from '../utils/upload';
import { validateInput } from '../utils/validation';

const router = Router();
router.use(authenticateToken);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!/\.(md|markdown)$/i.test(file.originalname)) {
      cb(new Error('Only Markdown skill files are allowed'));
      return;
    }
    cb(null, true);
  },
}).single('file');

const skillNameSchema = z.string().trim().min(1).max(120);
const listSkillsQuerySchema = z.object({
  includeDisabled: z.coerce.boolean().default(false),
});
const updateSkillSchema = z.object({
  enabled: z.boolean(),
});

function sendSkillError(res: any, err: unknown, fallback: string) {
  if (isHttpError(err)) {
    return res.status(err.status).json({ success: false, error: err.message });
  }

  if (err instanceof z.ZodError) {
    return res.status(400).json({
      success: false,
      error: 'Invalid skill input',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  console.error(fallback, err);
  return res.status(500).json({ success: false, error: fallback });
}

router.get('/', async (req, res) => {
  try {
    const parsed = validateInput(listSkillsQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const skills = await listMarkdownSkills(parsed);
    res.json({ success: true, data: skills });
  } catch (err) {
    sendSkillError(res, err, 'Failed to list skills');
  }
});

router.get('/:name', async (req, res) => {
  try {
    const name = validateInput(skillNameSchema.safeParse(req.params.name), res);
    if (!name) return;

    const skill = await getMarkdownSkill(name, { includeDisabled: true });
    res.json({ success: true, data: skill });
  } catch (err) {
    sendSkillError(res, err, 'Failed to get skill');
  }
});

router.patch('/:name', async (req, res) => {
  try {
    const name = validateInput(skillNameSchema.safeParse(req.params.name), res);
    if (!name) return;
    const parsed = validateInput(updateSkillSchema.safeParse(req.body), res);
    if (!parsed) return;

    const skill = await setMarkdownSkillEnabled(name, parsed.enabled, req.user!);
    res.json({ success: true, data: skill });
  } catch (err) {
    sendSkillError(res, err, 'Failed to update skill');
  }
});

router.delete('/:name', async (req, res) => {
  try {
    const name = validateInput(skillNameSchema.safeParse(req.params.name), res);
    if (!name) return;

    const skill = await deleteMarkdownSkill(name, req.user!);
    res.json({ success: true, data: skill });
  } catch (err) {
    sendSkillError(res, err, 'Failed to delete skill');
  }
});

router.post('/upload', (req, res, next) => {
  upload(req, res, async (err) => {
    if (err && handleUploadError(err, res)) return;
    if (err) return next(err);

    try {
      if (!req.file) {
        return res.status(400).json({ success: false, error: 'Skill file is required' });
      }

      const content = req.file.buffer.toString('utf8');
      const skill = await saveUploadedMarkdownSkill({
        fileName: req.file.originalname,
        content,
      }, req.user!);
      res.status(201).json({ success: true, data: skill });
    } catch (uploadErr) {
      sendSkillError(res, uploadErr, 'Failed to upload skill');
    }
  });
});

export { router as skillRouter };
