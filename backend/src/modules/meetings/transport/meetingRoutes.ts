import { Router } from 'express';
import { z } from 'zod';
import { authenticateToken } from '../../../middleware/auth';
import { optionalTextSchema, optionalUuidSchema, uuidSchema, validateInput } from '../../../utils/validation';
import { meetingService, MeetingServiceError } from '../application/meetingService';
import { realtimeMeetingService } from '../application/realtimeMeetingService';
import {
  executionStatusPatchSchema,
  outcomeMetadataSchema,
} from '../domain/outcomeMetadata';

const router = Router();
router.use(authenticateToken);

const stringListSchema = z.preprocess((value) => {
  if (value === undefined || value === null || value === '') return [];
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    return value
      .split(/\n|,|，/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return value;
}, z.array(z.string().trim().min(1).max(500)).max(30));

const createGoalSchema = z.object({
  projectId: optionalTextSchema(120),
  requirementId: optionalUuidSchema,
  title: z.string().trim().min(1).max(255),
  objective: z.string().trim().min(1).max(5000),
  expectedOutputs: stringListSchema.default([]),
  constraints: stringListSchema.default([]),
  openQuestions: stringListSchema.default([]),
  successCriteria: stringListSchema.default([]),
  presetKey: z.enum([
    'requirement_clarification',
    'design_review',
    'design_decision',
    'risk_schedule',
    'stage_retro',
  ]).optional(),
  scheduledAt: z.string().datetime({ offset: true }).optional(),
  durationMinutes: z.coerce.number().int().min(15).max(480).optional(),
});

const createMeetingSchema = z.object({
  goalId: uuidSchema,
  title: optionalTextSchema(255),
});

const listMeetingsQuerySchema = z.object({
  requirementId: optionalUuidSchema,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const listRequirementMemoriesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

const offlineTranscriptSchema = z.object({
  speakerName: optionalTextSchema(120),
  text: z.string().trim().min(1).max(50000),
});

const updateSuggestionSchema = z.object({
  status: z.enum(['pending', 'shown', 'accepted', 'dismissed', 'handled', 'expired']),
});

const startAsrSessionSchema = z.object({
  provider: z.enum(['mock', 'qwen']).default('mock'),
});

const mockAsrFrameSchema = z.object({
  type: z.enum(['partial', 'final']),
  speakerName: optionalTextSchema(120),
  speakerSource: z.enum(['manual', 'platform', 'diarization', 'unknown']).optional(),
  speakerConfidence: z.coerce.number().min(0).max(1).optional(),
  text: z.string().trim().min(1).max(20000),
  sequence: z.coerce.number().int().min(0).optional(),
  startedAtMs: z.coerce.number().int().min(0).optional(),
  endedAtMs: z.coerce.number().int().min(0).optional(),
  confidence: z.coerce.number().min(0).max(1).optional(),
});

const eventQuerySchema = z.object({
  type: optionalTextSchema(80),
});

const workspaceQuerySchema = z.object({
  transcriptLimit: z.coerce.number().int().min(1).max(300).default(100),
  before: optionalUuidSchema,
});

const editMemoryUpdateSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  content: z.string().trim().min(1).max(50000).optional(),
  outcomeMetadata: outcomeMetadataSchema.optional(),
}).refine((data) => Object.values(data).some((value) => value !== undefined), {
  message: 'At least one field is required',
});

const confirmMemoryUpdateSchema = z.object({
  relation: z.object({
    kind: z.enum([
      'continuation',
      'supplement',
      'revision',
      'replacement',
      'withdrawal',
      'unresolved',
      'needs_confirm',
    ]),
    targetProjectMemoryId: optionalUuidSchema,
  }).optional(),
});

function handleMeetingError(err: unknown, res: any, fallback: string) {
  if (err instanceof MeetingServiceError) {
    return res.status(err.status).json({ success: false, error: err.message });
  }
  console.error(fallback, err);
  return res.status(500).json({ success: false, error: fallback });
}

router.get('/goal-presets', async (req, res) => {
  try {
    const presets = await meetingService.getGoalPresets(req.user!);
    res.json({ success: true, data: presets });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to list meeting goal presets');
  }
});

router.post('/goals', async (req, res) => {
  try {
    const parsed = validateInput(createGoalSchema.safeParse(req.body), res);
    if (!parsed) return;

    const goal = await meetingService.createGoal(parsed, req.user!);
    res.status(201).json({ success: true, data: goal });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to create meeting goal');
  }
});

router.get('/goals/:goalId', async (req, res) => {
  try {
    const goalId = validateInput(uuidSchema.safeParse(req.params.goalId), res);
    if (!goalId) return;

    const goal = await meetingService.getGoal(goalId, req.user!);
    res.json({ success: true, data: goal });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to get meeting goal');
  }
});

router.post('/', async (req, res) => {
  try {
    const parsed = validateInput(createMeetingSchema.safeParse(req.body), res);
    if (!parsed) return;

    const meeting = await meetingService.createMeeting(parsed, req.user!);
    res.status(201).json({ success: true, data: meeting });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to create meeting');
  }
});

router.get('/', async (req, res) => {
  try {
    const parsed = validateInput(listMeetingsQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const result = await meetingService.listMeetings(parsed, req.user!);
    res.json({ success: true, data: result.data, meta: result.meta });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to list meetings');
  }
});

router.get('/requirements/:requirementId/memories', async (req, res) => {
  try {
    const requirementId = validateInput(uuidSchema.safeParse(req.params.requirementId), res);
    if (!requirementId) return;

    const parsed = validateInput(listRequirementMemoriesQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const memories = await meetingService.listRequirementMemories({ requirementId, limit: parsed.limit }, req.user!);
    res.json({ success: true, data: memories });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to list requirement meeting memories');
  }
});

router.get('/:meetingId', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const meeting = await meetingService.getMeeting(meetingId, req.user!);
    res.json({ success: true, data: meeting });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to get meeting');
  }
});

router.delete('/:meetingId', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const result = await meetingService.deleteMeeting(meetingId, req.user!);
    res.json({ success: true, data: result });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to delete meeting');
  }
});

router.get('/:meetingId/summary', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const summary = await meetingService.getLatestSummary(meetingId, req.user!);
    if (!summary) {
      res.status(404).json({ success: false, error: 'Meeting summary not found' });
      return;
    }
    res.json({ success: true, data: summary });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to get meeting summary');
  }
});

router.get('/:meetingId/workspace', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const parsed = validateInput(workspaceQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const snapshot = await meetingService.getWorkspaceSnapshot(meetingId, parsed, req.user!);
    res.json({ success: true, data: snapshot });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to load meeting workspace');
  }
});

router.post('/:meetingId/offline-transcript', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const parsed = validateInput(offlineTranscriptSchema.safeParse(req.body), res);
    if (!parsed) return;

    const result = await meetingService.processOfflineTranscript(meetingId, parsed, req.user!);
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to process offline transcript');
  }
});

router.post('/:meetingId/asr/start', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const parsed = validateInput(startAsrSessionSchema.safeParse(req.body), res);
    if (!parsed) return;

    const session = await realtimeMeetingService.startAsrSession(meetingId, parsed, req.user!);
    res.status(201).json({ success: true, data: session });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to start ASR session');
  }
});

router.post('/:meetingId/asr/stop', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const session = await realtimeMeetingService.stopAsrSession(meetingId, req.user!);
    res.json({ success: true, data: session });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to stop ASR session');
  }
});

router.post('/:meetingId/asr/mock-frame', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const parsed = validateInput(mockAsrFrameSchema.safeParse(req.body), res);
    if (!parsed) return;

    const result = await realtimeMeetingService.handleMockAsrFrame(meetingId, parsed, req.user!);
    res.status(parsed.type === 'final' ? 201 : 200).json({ success: true, data: result });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to process ASR frame');
  }
});

router.get('/:meetingId/events', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const parsed = validateInput(eventQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const events = await realtimeMeetingService.listEvents(meetingId, req.user!, parsed.type);
    res.json({ success: true, data: events });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to list meeting events');
  }
});

router.get('/:meetingId/transcript', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const transcript = await meetingService.listTranscript(meetingId, req.user!);
    res.json({ success: true, data: transcript });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to get meeting transcript');
  }
});

router.get('/:meetingId/state', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const state = await meetingService.getState(meetingId, req.user!);
    res.json({ success: true, data: state });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to get meeting state');
  }
});

router.get('/:meetingId/suggestions', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const suggestions = await meetingService.listSuggestions(meetingId, req.user!);
    res.json({ success: true, data: suggestions });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to list meeting suggestions');
  }
});

router.patch('/:meetingId/suggestions/:suggestionId', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const suggestionId = validateInput(uuidSchema.safeParse(req.params.suggestionId), res);
    if (!suggestionId) return;

    const parsed = validateInput(updateSuggestionSchema.safeParse(req.body), res);
    if (!parsed) return;

    const suggestion = await meetingService.updateSuggestion(meetingId, suggestionId, parsed.status, req.user!);
    res.json({ success: true, data: suggestion });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to update meeting suggestion');
  }
});

router.post('/:meetingId/summary', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const summary = await meetingService.createSummary(meetingId, req.user!);
    res.status(201).json({ success: true, data: summary });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to create meeting summary');
  }
});

router.get('/:meetingId/memory-updates', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const updates = await meetingService.listMemoryUpdates(meetingId, req.user!);
    res.json({ success: true, data: updates });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to list meeting memory updates');
  }
});

router.get('/:meetingId/briefing', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;
    const briefing = await meetingService.getBriefing(meetingId, req.user!);
    res.json({ success: true, data: briefing });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to build meeting briefing');
  }
});

router.get('/:meetingId/relation-candidates', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;
    const candidates = await meetingService.getRelationCandidates(meetingId, req.user!);
    res.json({ success: true, data: candidates });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to list relation candidates');
  }
});

router.patch('/:meetingId/memory-updates/:updateId', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const updateId = validateInput(uuidSchema.safeParse(req.params.updateId), res);
    if (!updateId) return;

    const parsed = validateInput(editMemoryUpdateSchema.safeParse(req.body), res);
    if (!parsed) return;

    const update = await meetingService.editMemoryUpdate(meetingId, updateId, parsed, req.user!);
    res.json({ success: true, data: update });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to edit meeting memory update');
  }
});

router.patch('/:meetingId/memory-updates/:updateId/execution', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const updateId = validateInput(uuidSchema.safeParse(req.params.updateId), res);
    if (!updateId) return;

    const parsed = validateInput(executionStatusPatchSchema.safeParse(req.body), res);
    if (!parsed) return;

    const memory = await meetingService.updateExecutionStatus(meetingId, updateId, parsed, req.user!);
    res.json({ success: true, data: memory });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to update execution status');
  }
});

router.post('/:meetingId/memory-updates/:updateId/confirm', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const updateId = validateInput(uuidSchema.safeParse(req.params.updateId), res);
    if (!updateId) return;

    // Body is optional; when absent, keep the legacy no-relation behaviour.
    const bodyParsed = req.body && Object.keys(req.body).length > 0
      ? validateInput(confirmMemoryUpdateSchema.safeParse(req.body), res)
      : {};
    if (bodyParsed === undefined) return;

    const update = await meetingService.confirmMemoryUpdate(meetingId, updateId, req.user!, bodyParsed || {});
    res.json({ success: true, data: update });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to confirm meeting memory update');
  }
});

router.post('/:meetingId/memory-updates/:updateId/reject', async (req, res) => {
  try {
    const meetingId = validateInput(uuidSchema.safeParse(req.params.meetingId), res);
    if (!meetingId) return;

    const updateId = validateInput(uuidSchema.safeParse(req.params.updateId), res);
    if (!updateId) return;

    const update = await meetingService.rejectMemoryUpdate(meetingId, updateId, req.user!);
    res.json({ success: true, data: update });
  } catch (err) {
    handleMeetingError(err, res, 'Failed to reject meeting memory update');
  }
});

export { router as meetingRouter };
