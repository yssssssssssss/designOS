import { Response, Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { query } from '../utils/db';
import { authenticateToken } from '../middleware/auth';
import { aiService } from '../services/ai';
import {
  addRequirementChange,
  addRequirementComment,
  assignRequirement,
  createRequirement,
  deleteRequirement,
  generateRequirementAnalysis,
  generateRequirementFullCycleDocument,
  mergeRequirementChange,
  saveRequirementClarification,
  submitRequirementDesign,
  updateRequirementStatus,
} from '../services/requirementService';
import { getRequirementForAccess } from '../utils/access';
import { isHttpError } from '../utils/httpError';
import {
  optionalTextSchema,
  optionalUuidSchema,
  tagsInputSchema,
  uuidSchema,
  validateInput,
} from '../utils/validation';

const router = Router();
router.use(authenticateToken);

function sendRouteError(res: Response, err: unknown, fallback: string) {
  if (isHttpError(err)) {
    return res.status(err.status).json({ success: false, error: err.message });
  }
  console.error(fallback, err);
  return res.status(500).json({ success: false, error: fallback });
}

const requirementStatusSchema = z.enum([
  'draft',
  'clarifying',
  'clarified',
  'pending_review',
  'review_rejected',
  'full_doc_ready',
  'designing',
  'design_review',
  'design_rejected',
  'pending_acceptance',
  'completed',
  'cancelled',
]);

const prioritySchema = z.enum(['low', 'medium', 'high', 'urgent']);

const createRequirementSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: optionalTextSchema(10000),
  priority: prioritySchema.default('medium'),
  deadline: optionalTextSchema(64),
  designLeaderId: optionalUuidSchema,
  designerId: optionalUuidSchema,
  tags: tagsInputSchema,
  analysisReport: optionalTextSchema(50000),
  fullCycleDoc: optionalTextSchema(50000),
});

const statusUpdateSchema = z.object({
  status: requirementStatusSchema,
  reason: optionalTextSchema(1000),
});

const designSubmitSchema = z.object({
  designPreviewUrl: optionalTextSchema(2000),
  designLink: optionalTextSchema(2000),
}).refine((data) => data.designPreviewUrl || data.designLink, {
  message: 'designPreviewUrl or designLink is required',
});

const clarificationSchema = z.object({
  clarification_data: z.record(z.unknown()).optional(),
  clarificationData: z.record(z.unknown()).optional(),
}).refine((data) => data.clarification_data || data.clarificationData, {
  message: 'clarification_data is required',
});

const changeRequestSchema = z.object({
  changeType: z.enum(['scope', 'design', 'deadline', 'priority', 'other']),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(5000),
});

const commentSchema = z.object({
  content: z.string().trim().min(1).max(5000),
  parentId: optionalUuidSchema,
  annotationData: z.record(z.unknown()).optional(),
});

const clarifySessionSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(10000),
  existingClarification: z.record(z.unknown()).default({}),
});

const clarifyReportSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: optionalTextSchema(10000),
  answers: z.array(z.object({
    checklistId: z.string().trim().min(1),
    answer: z.string().trim().min(1).max(5000),
  })).min(1),
});

const assignSchema = z.object({
  designLeaderId: optionalUuidSchema,
  designerId: optionalUuidSchema,
}).refine((data) => data.designLeaderId || data.designerId, {
  message: 'designLeaderId or designerId is required',
});

async function ensureRequirementAccess(
  id: string,
  res: Response,
  user: NonNullable<Express.Request['user']>
) {
  const parsedId = validateInput(uuidSchema.safeParse(id), res);
  if (!parsedId || !user) return null;

  const access = await getRequirementForAccess(parsedId, user);
  if (!access.allowed) {
    res.status(access.status).json({ success: false, error: access.error });
    return null;
  }

  return parsedId;
}

// List requirements with filters
router.get('/', async (req, res) => {
  try {
    const { status, priority, mine, page = 1, limit = 20 } = req.query;
    const user = req.user!;

    let sql = `
      SELECT r.*,
        req.display_name as requester_name,
        dl.display_name as design_leader_name,
        d.display_name as designer_name
      FROM requirements r
      LEFT JOIN users req ON r.requester_id = req.id
      LEFT JOIN users dl ON r.design_leader_id = dl.id
      LEFT JOIN users d ON r.designer_id = d.id
      WHERE 1=1
    `;
    const params: any[] = [];
    let paramIdx = 1;

    // mine=true: only show current user's requirements
    if (mine === 'true') {
      sql += ` AND r.requester_id = $${paramIdx++}`;
      params.push(user.userId);
    } else {
      // Role-based filtering
      if (user.role === 'requester') {
        sql += ` AND r.requester_id = $${paramIdx++}`;
        params.push(user.userId);
      } else if (user.role === 'designer') {
        sql += ` AND r.designer_id = $${paramIdx++}`;
        params.push(user.userId);
      }
      // design_leader and admin can see all
    }

    if (status) {
      sql += ` AND r.status = $${paramIdx++}`;
      params.push(status);
    }
    if (priority) {
      sql += ` AND r.priority = $${paramIdx++}`;
      params.push(priority);
    }

    sql += ` ORDER BY r.created_at DESC LIMIT $${paramIdx++} OFFSET $${paramIdx++}`;
    params.push(parseInt(limit as string), (parseInt(page as string) - 1) * parseInt(limit as string));

    const result = await query(sql, params);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('List requirements error:', err);
    res.status(500).json({ success: false, error: 'Failed to list requirements' });
  }
});

// Get single requirement
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const result = await query(`
      SELECT r.*,
        req.display_name as requester_name,
        dl.display_name as design_leader_name,
        d.display_name as designer_name
      FROM requirements r
      LEFT JOIN users req ON r.requester_id = req.id
      LEFT JOIN users dl ON r.design_leader_id = dl.id
      LEFT JOIN users d ON r.designer_id = d.id
      WHERE r.id = $1
    `, [parsedId]);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Requirement not found' });
    }

    // Get changes
    const changes = await query(
      'SELECT * FROM requirement_changes WHERE requirement_id = $1 ORDER BY created_at DESC',
      [parsedId]
    );

    // Get comments
    const comments = await query(
      'SELECT c.*, u.display_name as author_name FROM comments c JOIN users u ON c.author_id = u.id WHERE c.requirement_id = $1 ORDER BY c.created_at DESC',
      [parsedId]
    );

    // Get activity logs
    const logs = await query(
      'SELECT l.*, u.display_name as actor_name FROM activity_logs l JOIN users u ON l.actor_id = u.id WHERE l.requirement_id = $1 ORDER BY l.created_at DESC',
      [parsedId]
    );

    res.json({
      success: true,
      data: {
        ...result.rows[0],
        changes: changes.rows,
        comments: comments.rows,
        logs: logs.rows,
      }
    });
  } catch (err) {
    console.error('Get requirement error:', err);
    res.status(500).json({ success: false, error: 'Failed to get requirement' });
  }
});

// Create requirement
router.post('/', async (req, res) => {
  try {
    const parsed = validateInput(createRequirementSchema.safeParse(req.body), res);
    if (!parsed) return;

    const user = req.user!;
    const requirement = await createRequirement(parsed, user);
    res.status(201).json({ success: true, data: requirement });
  } catch (err) {
    sendRouteError(res, err, 'Failed to create requirement');
  }
});

// Delete requirement
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const deleted = await deleteRequirement(parsedId, req.user!);
    res.json({ success: true, data: deleted });
  } catch (err) {
    sendRouteError(res, err, 'Failed to delete requirement');
  }
});

// Update requirement status
router.patch('/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const parsed = validateInput(statusUpdateSchema.safeParse(req.body), res);
    if (!parsed) return;

    const user = req.user!;
    const requirement = await updateRequirementStatus(parsedId, parsed, user);
    res.json({ success: true, data: requirement });
  } catch (err) {
    sendRouteError(res, err, 'Failed to update status');
  }
});

// Submit design deliverables
router.patch('/:id/design', async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const parsed = validateInput(designSubmitSchema.safeParse(req.body), res);
    if (!parsed) return;

    const user = req.user!;
    const requirement = await submitRequirementDesign(parsedId, parsed, user);
    res.json({ success: true, data: requirement });
  } catch (err) {
    sendRouteError(res, err, 'Failed to submit design');
  }
});

// Save clarification answers collected outside chat sessions
router.patch('/:id/clarification', async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const parsed = validateInput(clarificationSchema.safeParse(req.body), res);
    if (!parsed) return;

    const clarificationData = parsed.clarification_data || parsed.clarificationData!;
    const user = req.user!;

    const requirement = await saveRequirementClarification(parsedId, clarificationData, user);
    res.json({ success: true, data: requirement });
  } catch (err) {
    sendRouteError(res, err, 'Failed to update clarification');
  }
});

// Generate analysis document
router.post('/:id/generate-analysis', async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const user = req.user!;

    const reportMarkdown = await generateRequirementAnalysis(parsedId, user);
    res.json({ success: true, data: { report: reportMarkdown } });
  } catch (err) {
    sendRouteError(res, err, 'Failed to generate analysis');
  }
});

// Generate full cycle document
router.post('/:id/generate-full-cycle', async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const user = req.user!;

    const fullCycleDoc = await generateRequirementFullCycleDocument(parsedId, user);
    res.json({ success: true, data: fullCycleDoc });
  } catch (err) {
    sendRouteError(res, err, 'Failed to generate full cycle document');
  }
});

// Add change request
router.post('/:id/changes', async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const parsed = validateInput(changeRequestSchema.safeParse(req.body), res);
    if (!parsed) return;

    const user = req.user!;
    const change = await addRequirementChange(parsedId, parsed, user);
    res.status(201).json({ success: true, data: change });
  } catch (err) {
    sendRouteError(res, err, 'Failed to add change request');
  }
});

// Merge change
router.patch('/:id/changes/:changeId/merge', async (req, res) => {
  try {
    const { id, changeId } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const parsedChangeId = validateInput(uuidSchema.safeParse(changeId), res);
    if (!parsedChangeId) return;

    const change = await mergeRequirementChange(parsedId, parsedChangeId, req.user!);
    res.json({ success: true, data: change });
  } catch (err) {
    sendRouteError(res, err, 'Failed to merge change');
  }
});

// Add comment
router.post('/:id/comments', async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const parsed = validateInput(commentSchema.safeParse(req.body), res);
    if (!parsed) return;

    const user = req.user!;
    const comment = await addRequirementComment(parsedId, parsed, user);
    res.status(201).json({ success: true, data: comment });
  } catch (err) {
    sendRouteError(res, err, 'Failed to add comment');
  }
});

// Create clarify session - AI analyzes requirement against checklist.md
router.post('/clarify-session', async (req, res) => {
  try {
    const parsed = validateInput(clarifySessionSchema.safeParse(req.body), res);
    if (!parsed) return;

    const { title, description, existingClarification } = parsed;
    const user = req.user!;

    // AI 对照 checklist.md 分析需求完整度，找出缺失项
    const result = await aiService.analyzeRequirement(title, description, existingClarification);

    res.json({
      success: true,
      data: {
        sessionId: uuidv4(),
        title,
        description,
        checklist: result.checklist,
        questions: result.questions,
        missingItems: result.missingItems,
      },
    });
  } catch (err) {
    console.error('Clarify session error:', err);
    res.status(500).json({ success: false, error: 'Failed to analyze requirement' });
  }
});

// Generate report from clarify session answers
router.post('/clarify-session/generate-report', async (req, res) => {
  try {
    const parsed = validateInput(clarifyReportSchema.safeParse(req.body), res);
    if (!parsed) return;

    const { title, description, answers } = parsed;
    const user = req.user!;

    const clarificationData = {
      title,
      description,
      answers: answers.reduce((acc: Record<string, string>, a: any) => {
        acc[a.checklistId] = a.answer;
        return acc;
      }, {}),
    };

    const reportMarkdown = await aiService.generateAnalysisReport(clarificationData);

    res.json({
      success: true,
      data: {
        report: reportMarkdown,
        sections: reportMarkdown.split(/^##\s+\d+\./m).filter(Boolean).map((s, i) => `## ${i + 1}.${s}`),
      },
    });
  } catch (err) {
    console.error('Generate report error:', err);
    res.status(500).json({ success: false, error: 'Failed to generate report' });
  }
});

// Manual assignment - Design Leader, Admin, or the requester themselves assigns designers to a requirement
router.patch('/:id/assign', async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const parsed = validateInput(assignSchema.safeParse(req.body), res);
    if (!parsed) return;

    const user = req.user!;
    const requirement = await assignRequirement(parsedId, parsed, user);
    res.json({ success: true, data: requirement });
  } catch (err) {
    sendRouteError(res, err, 'Failed to assign designers');
  }
});

export { router as requirementRouter };
