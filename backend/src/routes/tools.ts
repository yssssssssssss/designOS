import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { authenticateToken } from '../middleware/auth';
import {
  listToolRuntimeStatuses,
  listTools,
} from '../services/toolRegistry';
import {
  confirmToolRun,
  createToolRun,
  getToolRun,
  listToolRuns,
} from '../services/toolRunService';
import {
  confirmToolMemoryCandidateById,
  rejectToolMemoryCandidateById,
  restoreToolMemoryCandidateById,
  updateToolMemoryCandidateById,
} from '../services/toolMemoryCandidateService';
import { isHttpError } from '../utils/httpError';
import {
  createImageUpload,
  handleUploadError,
  hasValidImageSignature,
  removeUploadedFile,
} from '../utils/upload';
import { optionalTextSchema, optionalUuidSchema, uuidSchema, validateInput } from '../utils/validation';

const router = Router();
router.use(authenticateToken);

const uploadToolImages = createImageUpload('tool-image', 10 * 1024 * 1024).array('images', 8);

function handleToolImageUpload(req: Request, res: Response, next: NextFunction) {
  uploadToolImages(req, res, (err) => {
    if (err && handleUploadError(err, res)) return;
    next(err);
  });
}

function rejectInvalidToolImages(req: Request, res: Response) {
  const files = (req.files || []) as Express.Multer.File[];
  const invalid = files.find((file) => !hasValidImageSignature(file));
  if (!invalid) return false;

  files.forEach(removeUploadedFile);
  res.status(400).json({ success: false, error: 'Invalid image file' });
  return true;
}

const toolAttachmentSchema = z.object({
  url: z.string().trim().min(1).max(2000),
  name: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(100),
  size: z.number().int().min(1).max(10 * 1024 * 1024),
});

const runToolSchema = z.object({
  command: z.string().trim().min(1).max(80),
  text: optionalTextSchema(5000),
  projectId: optionalUuidSchema,
  requirementId: optionalUuidSchema,
  chatSessionId: optionalUuidSchema,
  attachments: z.array(toolAttachmentSchema).max(8).default([]),
  parameters: z.record(z.unknown()).default({}),
});

const listRunsQuerySchema = z.object({
  projectId: optionalUuidSchema,
  status: z.enum(['all', 'queued', 'running', 'completed', 'failed', 'requires_confirmation', 'cancelled']).default('all'),
  q: optionalTextSchema(200),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const toolStatusQuerySchema = z.object({
  checkJoyspace: z.preprocess(
    (value) => value === true || value === 'true' || value === '1',
    z.boolean()
  ).default(false),
});

const memoryCandidateTargetSchema = z.enum(['personal', 'project']);

const memoryCandidateTypeSchema = z.enum([
  'preference',
  'workflow',
  'decision',
  'risk',
  'insight',
  'recommendation',
  'evaluation',
]);

const updateMemoryCandidateSchema = z.object({
  target: memoryCandidateTargetSchema.optional(),
  type: memoryCandidateTypeSchema.optional(),
  title: z.string().trim().min(1).max(255).optional(),
  content: z.string().trim().min(1).max(5000).optional(),
}).refine((data) => Object.values(data).some((value) => value !== undefined), {
  message: 'At least one field is required',
});

const confirmMemoryCandidateSchema = z.object({
  target: memoryCandidateTargetSchema.optional(),
});

function sendToolError(res: any, err: unknown, fallback: string) {
  if (isHttpError(err)) {
    return res.status(err.status).json({ success: false, error: err.message });
  }

  if (err instanceof z.ZodError) {
    return res.status(400).json({
      success: false,
      error: 'Invalid tool input',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  console.error(fallback, err);
  return res.status(500).json({ success: false, error: fallback });
}

router.get('/', (_req, res) => {
  res.json({ success: true, data: listTools() });
});

router.get('/status', async (req, res) => {
  try {
    const parsed = validateInput(toolStatusQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const status = await listToolRuntimeStatuses({ checkJoyspace: parsed.checkJoyspace });
    res.json({ success: true, data: status });
  } catch (err) {
    sendToolError(res, err, 'Failed to get tool status');
  }
});

router.post('/uploads/images', handleToolImageUpload, (req, res) => {
  if (rejectInvalidToolImages(req, res)) return;

  const files = (req.files || []) as Express.Multer.File[];
  res.status(201).json({
    success: true,
    data: files.map((file) => ({
      url: `/uploads/${file.filename}`,
      name: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
    })),
  });
});

router.post('/runs', async (req, res) => {
  try {
    const parsed = validateInput(runToolSchema.safeParse(req.body), res);
    if (!parsed) return;

    const run = await createToolRun(parsed, req.user!);
    res.status(201).json({ success: true, data: run });
  } catch (err) {
    sendToolError(res, err, 'Failed to run tool');
  }
});

router.get('/runs', async (req, res) => {
  try {
    const parsed = validateInput(listRunsQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const runs = await listToolRuns(parsed, req.user!);
    res.json({ success: true, data: runs });
  } catch (err) {
    sendToolError(res, err, 'Failed to list tool runs');
  }
});

router.get('/runs/:runId', async (req, res) => {
  try {
    const runId = validateInput(uuidSchema.safeParse(req.params.runId), res);
    if (!runId) return;

    const run = await getToolRun(runId, req.user!);
    res.json({ success: true, data: run });
  } catch (err) {
    sendToolError(res, err, 'Failed to get tool run');
  }
});

router.post('/runs/:runId/confirm', async (req, res) => {
  try {
    const runId = validateInput(uuidSchema.safeParse(req.params.runId), res);
    if (!runId) return;

    const run = await confirmToolRun(runId, req.user!);
    res.json({ success: true, data: run });
  } catch (err) {
    sendToolError(res, err, 'Failed to confirm tool run');
  }
});

router.patch('/memory-candidates/:candidateId', async (req, res) => {
  try {
    const candidateId = validateInput(uuidSchema.safeParse(req.params.candidateId), res);
    if (!candidateId) return;

    const parsed = validateInput(updateMemoryCandidateSchema.safeParse(req.body), res);
    if (!parsed) return;

    const candidate = await updateToolMemoryCandidateById(candidateId, parsed, req.user!);
    res.json({ success: true, data: candidate });
  } catch (err) {
    sendToolError(res, err, 'Failed to update memory candidate');
  }
});

router.post('/memory-candidates/:candidateId/confirm', async (req, res) => {
  try {
    const candidateId = validateInput(uuidSchema.safeParse(req.params.candidateId), res);
    if (!candidateId) return;

    const parsed = validateInput(confirmMemoryCandidateSchema.safeParse(req.body || {}), res);
    if (!parsed) return;

    const result = await confirmToolMemoryCandidateById(candidateId, req.user!, parsed);
    res.json({ success: true, data: result });
  } catch (err) {
    sendToolError(res, err, 'Failed to confirm memory candidate');
  }
});

router.post('/memory-candidates/:candidateId/reject', async (req, res) => {
  try {
    const candidateId = validateInput(uuidSchema.safeParse(req.params.candidateId), res);
    if (!candidateId) return;

    const candidate = await rejectToolMemoryCandidateById(candidateId, req.user!);
    res.json({ success: true, data: candidate });
  } catch (err) {
    sendToolError(res, err, 'Failed to reject memory candidate');
  }
});

router.post('/memory-candidates/:candidateId/restore', async (req, res) => {
  try {
    const candidateId = validateInput(uuidSchema.safeParse(req.params.candidateId), res);
    if (!candidateId) return;

    const candidate = await restoreToolMemoryCandidateById(candidateId, req.user!);
    res.json({ success: true, data: candidate });
  } catch (err) {
    sendToolError(res, err, 'Failed to restore memory candidate');
  }
});

export { router as toolRouter };
