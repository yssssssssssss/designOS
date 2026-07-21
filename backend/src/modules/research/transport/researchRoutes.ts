import { Router } from 'express';
import { z } from 'zod';
import { authenticateToken } from '../../../middleware/auth';
import { isHttpError } from '../../../utils/httpError';
import { validateInput } from '../../../utils/validation';
import {
  ResearchServiceDependencies,
  approveResearchExecutionStep,
  cancelResearchRun,
  confirmResearchPlan,
  createResearchRun,
  generateResearchPlan,
  getResearchRun,
  getResearchTimeline,
  retryResearchRun,
} from '../application/researchService';
import { ResearchPlanningNeedsInputError } from '../application/researchPlanner';
import { StructuredCompletionError } from '../application/structuredCompletion';
import { ResearchPlanValidationError } from '../application/researchPlanningError';
import { researchOriginalInputSchema } from '../domain/researchSchemas';

const createRunSchema = z.object({
  projectId: z.string().uuid(),
  chatSessionId: z.string().uuid().nullable().optional(),
  originalInput: researchOriginalInputSchema,
}).strict();

const runIdSchema = z.string().uuid();
const confirmPlanSchema = z.object({ planVersion: z.number().int().positive() }).strict();

function isSchemaMissingError(error: unknown) {
  const code = (error as { code?: string })?.code;
  return code === '42P01' || code === '42703';
}

function sendResearchError(res: any, error: unknown, fallback: string) {
  if (isHttpError(error)) {
    return res.status(error.status).json({ success: false, error: error.message });
  }
  if (error instanceof ResearchPlanningNeedsInputError) {
    return res.status(422).json({
      success: false,
      error: error.message,
      data: { structuredTask: error.task },
    });
  }
  if (error instanceof StructuredCompletionError) {
    return res.status(502).json({
      success: false,
      error: 'Failed to produce a valid research plan',
      details: { category: error.category, attempts: error.attempts },
    });
  }
  if (error instanceof ResearchPlanValidationError) {
    return res.status(502).json({
      success: false,
      error: 'Research model output failed cross-field validation',
    });
  }
  if (error instanceof z.ZodError) {
    return res.status(400).json({
      success: false,
      error: 'Invalid research data',
      details: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    });
  }
  if (isSchemaMissingError(error)) {
    return res.status(503).json({
      success: false,
      error: 'Research database schema is not initialized. Run: cd backend && npm run db:migrate',
    });
  }
  console.error(fallback, error);
  return res.status(500).json({ success: false, error: fallback });
}

export function createResearchRouter(dependencies: ResearchServiceDependencies = {}) {
  const router = Router();
  router.use(authenticateToken);

  router.post('/runs', async (req, res) => {
    try {
      const input = validateInput(createRunSchema.safeParse(req.body), res);
      if (!input) return;
      const run = await createResearchRun(input, req.user!);
      res.status(201).json({ success: true, data: run });
    } catch (error) {
      sendResearchError(res, error, 'Failed to create research run');
    }
  });

  router.get('/runs/:runId', async (req, res) => {
    try {
      const runId = validateInput(runIdSchema.safeParse(req.params.runId), res);
      if (!runId) return;
      const detail = await getResearchRun(runId, req.user!);
      res.json({ success: true, data: detail });
    } catch (error) {
      sendResearchError(res, error, 'Failed to get research run');
    }
  });

  router.post('/runs/:runId/generate-plan', async (req, res) => {
    try {
      const runId = validateInput(runIdSchema.safeParse(req.params.runId), res);
      if (!runId) return;
      const detail = await generateResearchPlan(runId, req.user!, dependencies);
      res.json({ success: true, data: detail });
    } catch (error) {
      sendResearchError(res, error, 'Failed to generate research plan');
    }
  });

  router.post('/runs/:runId/confirm', async (req, res) => {
    try {
      const runId = validateInput(runIdSchema.safeParse(req.params.runId), res);
      const input = validateInput(confirmPlanSchema.safeParse(req.body), res);
      if (!runId || !input) return;
      const detail = await confirmResearchPlan(runId, input.planVersion, req.user!, dependencies);
      res.json({ success: true, data: detail });
    } catch (error) {
      sendResearchError(res, error, 'Failed to confirm research plan');
    }
  });

  router.post('/runs/:runId/cancel', async (req, res) => {
    try {
      const runId = validateInput(runIdSchema.safeParse(req.params.runId), res);
      if (!runId) return;
      const run = await cancelResearchRun(runId, req.user!);
      res.json({ success: true, data: run });
    } catch (error) {
      sendResearchError(res, error, 'Failed to cancel research run');
    }
  });

  router.post('/runs/:runId/retry', async (req, res) => {
    try {
      const runId = validateInput(runIdSchema.safeParse(req.params.runId), res);
      if (!runId) return;
      const detail = await retryResearchRun(runId, req.user!, dependencies);
      res.json({ success: true, data: detail });
    } catch (error) {
      sendResearchError(res, error, 'Failed to retry research run');
    }
  });

  router.post('/runs/:runId/steps/:stepId/approve', async (req, res) => {
    try {
      const runId = validateInput(runIdSchema.safeParse(req.params.runId), res);
      const stepId = validateInput(runIdSchema.safeParse(req.params.stepId), res);
      if (!runId || !stepId) return;
      const step = await approveResearchExecutionStep(runId, stepId, req.user!, dependencies);
      res.json({ success: true, data: step });
    } catch (error) {
      sendResearchError(res, error, 'Failed to approve research step');
    }
  });

  router.get('/runs/:runId/timeline', async (req, res) => {
    try {
      const runId = validateInput(runIdSchema.safeParse(req.params.runId), res);
      if (!runId) return;
      const timeline = await getResearchTimeline(runId, req.user!);
      res.json({ success: true, data: timeline });
    } catch (error) {
      sendResearchError(res, error, 'Failed to get research timeline');
    }
  });

  return router;
}

export const researchRouter = createResearchRouter();
