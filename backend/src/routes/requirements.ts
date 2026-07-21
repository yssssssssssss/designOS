import fs from 'fs';
import { NextFunction, Request, Response, Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { query } from '../utils/db';
import { authenticateToken, requireRole } from '../middleware/auth';
import { aiRateLimiter } from '../middleware/rateLimit';
import { aiService } from '../services/ai';
import { enqueueAiJob, getAiJob } from '../services/aiJobService';
import { getArtifactSources, ArtifactType } from '../services/sourceService';
import {
  addRequirementChange,
  addRequirementComment,
  assignRequirement,
  buildRequirementAIContext,
  createRequirement,
  deleteRequirement,
  generateRequirementAnalysis,
  generateRequirementFullCycleDocument,
  mergeRequirementChange,
  restoreRequirement,
  saveRequirementClarification,
  submitRequirementDesign,
  updateRequirementStatus,
} from '../services/requirementService';
import { attachRequirementCapabilities } from '../services/requirementWorkflow';
import { getRequirementForAccess, getUserStakeholderProjectIds } from '../utils/access';
import { isHttpError } from '../utils/httpError';
import { createTextUpload, handleUploadError, removeUploadedFile } from '../utils/upload';
import {
  getPersonProfile,
  PersonProfileError,
} from '../modules/person-profiles/application/personProfileService';
import {
  optionalTextSchema,
  optionalUuidSchema,
  tagsInputSchema,
  uuidSchema,
  validateInput,
} from '../utils/validation';

const router = Router();
router.use(authenticateToken);

const MAX_PRD_FILE_SIZE = 5 * 1024 * 1024;
const MAX_PRD_CONTENT_LENGTH = 50000;
const uploadPrdFile = createTextUpload('requirement-prd', MAX_PRD_FILE_SIZE).single('prdFile');

function handlePrdUpload(req: Request, res: Response, next: NextFunction) {
  uploadPrdFile(req, res, (err) => {
    if (err && handleUploadError(err, res)) return;
    next(err);
  });
}

function readUploadedPrdText(file?: Express.Multer.File) {
  if (!file) return '';
  return fs.readFileSync(file.path, 'utf8').trim();
}

function mergePrdContent(inputContent?: string | null, uploadedContent = '', fileName?: string | null) {
  const contentParts = [inputContent, uploadedContent]
    .map((part) => String(part || '').trim())
    .filter(Boolean);

  if (contentParts.length === 0) return null;
  if (contentParts.length === 1) return contentParts[0];

  const fileHeader = fileName ? `上传文件：${fileName}` : '上传文件内容';
  return `${contentParts[0]}\n\n---\n\n${fileHeader}\n\n${contentParts[1]}`;
}

function rejectInvalidPrdContent(content: string | null, res: Response) {
  if (!content) return false;
  if (content.includes('\0')) {
    res.status(400).json({ success: false, error: 'PRD content is invalid' });
    return true;
  }
  if (content.length > MAX_PRD_CONTENT_LENGTH) {
    res.status(400).json({ success: false, error: 'PRD content is too large' });
    return true;
  }
  return false;
}

function sendRouteError(res: Response, err: unknown, fallback: string) {
  if (err instanceof PersonProfileError) {
    return res.status(err.status).json({ success: false, error: err.message });
  }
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
const derivedDesignLeaderSchema = z.preprocess(
  (value) => (value === '' || value === null ? undefined : value),
  z.undefined({ invalid_type_error: 'designLeaderId is derived from designerId' })
);

const createRequirementSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: optionalTextSchema(10000),
  priority: prioritySchema.default('medium'),
  deadline: optionalTextSchema(64),
  designLeaderId: derivedDesignLeaderSchema.optional(),
  design_leader_id: derivedDesignLeaderSchema.optional(),
  designerId: optionalUuidSchema,
  designProjectId: uuidSchema,
  originatorStakeholderId: optionalUuidSchema,
  tags: tagsInputSchema,
  analysisReport: optionalTextSchema(50000),
  fullCycleDoc: optionalTextSchema(50000),
  definitionId: optionalUuidSchema,
  prdContent: optionalTextSchema(MAX_PRD_CONTENT_LENGTH),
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
  requirementId: optionalUuidSchema,
  title: optionalTextSchema(200),
  description: optionalTextSchema(10000),
  existingClarification: z.record(z.unknown()).default({}),
}).refine((data) => data.requirementId || (data.title && data.description), {
  message: 'requirementId or title and description are required',
});

const clarifyReportSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: optionalTextSchema(10000),
  answers: z.array(z.object({
    checklistId: z.string().trim().min(1),
    answer: z.string().trim().min(1).max(5000),
  })).min(1),
});

const listRequirementsQuerySchema = z.object({
  status: requirementStatusSchema.optional(),
  priority: prioritySchema.optional(),
  mine: z.enum(['true', 'false']).optional(),
  projectId: optionalUuidSchema,
  q: optionalTextSchema(200),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const personGraphQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(60),
});

const personProfileQuerySchema = z.object({
  role: z.enum(['requester', 'designer']),
  periodDays: z.coerce.number().int().min(30).max(730).default(180),
});

const assignSchema = z.object({
  designLeaderId: derivedDesignLeaderSchema.optional(),
  design_leader_id: derivedDesignLeaderSchema.optional(),
  designerId: uuidSchema,
}).refine((data) => Boolean(data.designerId), {
  message: 'designerId is required',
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

function toIsoString(value: unknown) {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function toCalendarEvent(row: any) {
  return {
    id: `${row.type}:${row.source_type}:${row.source_id}`,
    type: row.type,
    title: row.title,
    description: row.description || '',
    occurredAt: toIsoString(row.occurred_at),
    sourceId: row.source_id,
    sourceType: row.source_type,
    actionUrl: row.action_url || null,
  };
}

// List requirements with filters
router.get('/', async (req, res) => {
  try {
    const parsed = validateInput(listRequirementsQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const { status, priority, mine, projectId, q, page, limit } = parsed;
    const user = req.user!;
    const userStakeholderProjects = await getUserStakeholderProjectIds(user.userId);

    let fromSql = `
      FROM requirements r
      LEFT JOIN users req ON r.requester_id = req.id
      LEFT JOIN users dl ON r.design_leader_id = dl.id
      LEFT JOIN users d ON r.designer_id = d.id
      LEFT JOIN business_stakeholders origbs ON r.originator_stakeholder_id = origbs.id
      WHERE r.deleted_at IS NULL
    `;
    const params: any[] = [];
    let paramIdx = 1;

    // mine=true: only show current user's requirements (including stakeholder projects)
    if (mine === 'true') {
      if (userStakeholderProjects.length > 0) {
        fromSql += ` AND (r.requester_id = $${paramIdx++} OR r.design_project_id = ANY($${paramIdx++}::uuid[]))`;
        params.push(user.userId, userStakeholderProjects);
      } else {
        fromSql += ` AND r.requester_id = $${paramIdx++}`;
        params.push(user.userId);
      }
    } else {
      // Role-based filtering
      if (user.role === 'requester') {
        if (userStakeholderProjects.length > 0) {
          fromSql += ` AND (r.requester_id = $${paramIdx++} OR r.design_project_id = ANY($${paramIdx++}::uuid[]))`;
          params.push(user.userId, userStakeholderProjects);
        } else {
          fromSql += ` AND r.requester_id = $${paramIdx++}`;
          params.push(user.userId);
        }
      } else if (user.role === 'designer') {
        if (userStakeholderProjects.length > 0) {
          fromSql += ` AND (r.designer_id = $${paramIdx++} OR r.design_project_id = ANY($${paramIdx++}::uuid[]))`;
          params.push(user.userId, userStakeholderProjects);
        } else {
          fromSql += ` AND r.designer_id = $${paramIdx++}`;
          params.push(user.userId);
        }
      }
      // design_leader and admin can see all
    }

    if (status) {
      fromSql += ` AND r.status = $${paramIdx++}`;
      params.push(status);
    }
    if (priority) {
      fromSql += ` AND r.priority = $${paramIdx++}`;
      params.push(priority);
    }
    if (projectId) {
      fromSql += ` AND r.design_project_id = $${paramIdx++}`;
      params.push(projectId);
    }
    if (q) {
      fromSql += ` AND (
        r.title ILIKE $${paramIdx}
        OR r.description ILIKE $${paramIdx}
        OR req.display_name ILIKE $${paramIdx}
        OR dl.display_name ILIKE $${paramIdx}
        OR d.display_name ILIKE $${paramIdx}
      )`;
      params.push(`%${q}%`);
      paramIdx++;
    }

    const countResult = await query(`SELECT COUNT(*)::int AS total ${fromSql}`, params);
    const total = countResult.rows[0]?.total || 0;
    const listParams = [...params, limit, (page - 1) * limit];

    const result = await query(`
      SELECT r.*,
        req.display_name as requester_name,
        dl.display_name as design_leader_name,
        d.display_name as designer_name,
        origbs.name as originator_stakeholder_name
      ${fromSql}
      ORDER BY r.created_at DESC
      LIMIT $${paramIdx++} OFFSET $${paramIdx++}
    `, listParams);

    res.json({
      success: true,
      data: result.rows.map((row: any) => attachRequirementCapabilities(row, user, userStakeholderProjects)),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    console.error('List requirements error:', err);
    res.status(500).json({ success: false, error: 'Failed to list requirements' });
  }
});

// List soft-deleted requirements (admin only)
router.get('/deleted', requireRole('admin'), async (req, res) => {
  try {
    const result = await query(`
      SELECT r.*,
        req.display_name as requester_name,
        dl.display_name as design_leader_name,
        d.display_name as designer_name,
        du.display_name as deleted_by_name
      FROM requirements r
      LEFT JOIN users req ON r.requester_id = req.id
      LEFT JOIN users dl ON r.design_leader_id = dl.id
      LEFT JOIN users d ON r.designer_id = d.id
      LEFT JOIN users du ON r.deleted_by = du.id
      WHERE r.deleted_at IS NOT NULL
      ORDER BY r.deleted_at DESC
    `);

    res.json({ success: true, data: result.rows.map((row: any) => attachRequirementCapabilities(row, req.user!)) });
  } catch (err) {
    console.error('List deleted requirements error:', err);
    res.status(500).json({ success: false, error: 'Failed to list deleted requirements' });
  }
});

router.get('/ai-jobs/:jobId', async (req, res) => {
  try {
    const parsedJobId = validateInput(uuidSchema.safeParse(req.params.jobId), res);
    if (!parsedJobId) return;

    const job = await getAiJob(parsedJobId, req.user!);
    res.json({ success: true, data: job });
  } catch (err) {
    sendRouteError(res, err, 'Failed to get AI job');
  }
});

router.get('/people/:personId/graph', async (req, res) => {
  try {
    const personId = validateInput(uuidSchema.safeParse(req.params.personId), res);
    if (!personId) return;

    const parsed = validateInput(personGraphQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const personResult = await query(
      'SELECT id, display_name, role, tags FROM users WHERE id = $1 AND is_active = true',
      [personId]
    );

    if (personResult.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const user = req.user!;
    let whereSql = `
      r.deleted_at IS NULL
      AND (
        r.requester_id = $1
        OR r.design_leader_id = $1
        OR r.designer_id = $1
      )
    `;
    const params: any[] = [personId];
    let idx = 2;

    if (user.role === 'requester') {
      const stakeholderProjects = await getUserStakeholderProjectIds(user.userId);
      if (stakeholderProjects.length > 0) {
        whereSql += ` AND (r.requester_id = $${idx++} OR r.design_project_id = ANY($${idx++}::uuid[]))`;
        params.push(user.userId, stakeholderProjects);
      } else {
        whereSql += ` AND r.requester_id = $${idx++}`;
        params.push(user.userId);
      }
    } else if (user.role === 'designer') {
      whereSql += ` AND r.designer_id = $${idx++}`;
      params.push(user.userId);
    }

    params.push(parsed.limit);

    const requirementsResult = await query(`
      SELECT r.id, r.title, r.status, r.priority, r.deadline, r.updated_at,
        r.requester_id,
        req.display_name as requester_name,
        req.role as requester_role,
        r.design_leader_id,
        dl.display_name as design_leader_name,
        dl.role as design_leader_role,
        r.designer_id,
        d.display_name as designer_name,
        d.role as designer_role
      FROM requirements r
      LEFT JOIN users req ON r.requester_id = req.id
      LEFT JOIN users dl ON r.design_leader_id = dl.id
      LEFT JOIN users d ON r.designer_id = d.id
      WHERE ${whereSql}
      ORDER BY r.updated_at DESC
      LIMIT $${idx}
    `, params);

    res.json({
      success: true,
      data: {
        person: personResult.rows[0],
        requirements: requirementsResult.rows,
      },
    });
  } catch (err) {
    sendRouteError(res, err, 'Failed to get person requirement graph');
  }
});

router.get('/people/:personId/profile', async (req, res) => {
  try {
    const personId = validateInput(uuidSchema.safeParse(req.params.personId), res);
    if (!personId) return;

    const parsed = validateInput(personProfileQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const profile = await getPersonProfile(personId, parsed.role, parsed.periodDays, req.user!);
    res.json({ success: true, data: profile });
  } catch (err) {
    sendRouteError(res, err, 'Failed to get person profile');
  }
});

// Requirement process calendar events
router.get('/:id/calendar-events', async (req, res) => {
  try {
    const parsedId = await ensureRequirementAccess(req.params.id, res, req.user!);
    if (!parsedId) return;

    const result = await query(
      `
      SELECT *
      FROM (
        SELECT
          'requirement_created'::text AS type,
          '需求提交'::text AS title,
          r.title::text AS description,
          r.created_at AS occurred_at,
          r.id::text AS source_id,
          'requirement'::text AS source_type,
          ('/requirements/' || r.id::text) AS action_url
        FROM requirements r
        WHERE r.id = $1 AND r.deleted_at IS NULL

        UNION ALL

        SELECT
          'meeting'::text AS type,
          '会议'::text AS title,
          m.title::text AS description,
          COALESCE(m.started_at, m.created_at) AS occurred_at,
          m.id::text AS source_id,
          'meeting'::text AS source_type,
          ('/meetings/' || m.id::text) AS action_url
        FROM meetings m
        WHERE m.requirement_id = $1

        UNION ALL

        SELECT
          'requirement_change'::text AS type,
          '需求变更'::text AS title,
          rc.title::text AS description,
          rc.created_at AS occurred_at,
          rc.id::text AS source_id,
          'requirement_change'::text AS source_type,
          ('/requirements/' || rc.requirement_id::text || '?tab=changes') AS action_url
        FROM requirement_changes rc
        WHERE rc.requirement_id = $1

        UNION ALL

        SELECT
          'design_delivery'::text AS type,
          '设计交付'::text AS title,
          COALESCE(al.details->>'designLink', al.details->>'designPreviewUrl', '设计交付已提交')::text AS description,
          al.created_at AS occurred_at,
          al.id::text AS source_id,
          'activity_log'::text AS source_type,
          ('/requirements/' || al.requirement_id::text) AS action_url
        FROM activity_logs al
        WHERE al.requirement_id = $1 AND al.action = 'submit_design'
      ) events
      ORDER BY occurred_at ASC, title ASC
      `,
      [parsedId]
    );

    res.json({ success: true, data: result.rows.map(toCalendarEvent) });
  } catch (err) {
    sendRouteError(res, err, 'Failed to get requirement calendar events');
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
        d.display_name as designer_name,
        origbs.name as originator_stakeholder_name
      FROM requirements r
      LEFT JOIN users req ON r.requester_id = req.id
      LEFT JOIN users dl ON r.design_leader_id = dl.id
      LEFT JOIN users d ON r.designer_id = d.id
      LEFT JOIN business_stakeholders origbs ON r.originator_stakeholder_id = origbs.id
      WHERE r.id = $1 AND r.deleted_at IS NULL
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
        ...attachRequirementCapabilities(result.rows[0], req.user!, await getUserStakeholderProjectIds(req.user!.userId)),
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
router.post('/', handlePrdUpload, async (req, res) => {
  try {
    const parsed = validateInput(createRequirementSchema.safeParse(req.body), res);
    if (!parsed) {
      removeUploadedFile(req.file);
      return;
    }

    const uploadedPrdContent = readUploadedPrdText(req.file);
    const prdContent = mergePrdContent(parsed.prdContent, uploadedPrdContent, req.file?.originalname);
    if (rejectInvalidPrdContent(prdContent, res)) {
      removeUploadedFile(req.file);
      return;
    }

    const user = req.user!;
    const requirement = await createRequirement({
      ...parsed,
      prdContent,
      prdFileUrl: req.file ? `/uploads/${req.file.filename}` : undefined,
      prdFileName: req.file?.originalname,
    }, user);
    res.status(201).json({ success: true, data: requirement });
  } catch (err) {
    removeUploadedFile(req.file);
    sendRouteError(res, err, 'Failed to create requirement');
  }
});

// Delete requirement
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const userStakeholderProjectIds = await getUserStakeholderProjectIds(req.user!.userId);
    const deleted = await deleteRequirement(parsedId, req.user!, userStakeholderProjectIds);
    res.json({ success: true, data: deleted });
  } catch (err) {
    sendRouteError(res, err, 'Failed to delete requirement');
  }
});

// Restore soft-deleted requirement (admin only)
router.patch('/:id/restore', requireRole('admin'), async (req, res) => {
  try {
    const parsedId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!parsedId) return;

    const restored = await restoreRequirement(parsedId, req.user!);
    res.json({ success: true, data: restored });
  } catch (err) {
    sendRouteError(res, err, 'Failed to restore requirement');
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
    const userStakeholderProjectIds = await getUserStakeholderProjectIds(user.userId);
    const requirement = await updateRequirementStatus(parsedId, parsed, user, userStakeholderProjectIds);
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
router.post('/:id/generate-analysis', aiRateLimiter, async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const user = req.user!;
    const userStakeholderProjectIds = await getUserStakeholderProjectIds(user.userId);

    const job = await enqueueAiJob('generate_analysis', user, async () => ({
      report: await generateRequirementAnalysis(parsedId, user, userStakeholderProjectIds),
    }));
    res.status(202).json({ success: true, data: { job } });
  } catch (err) {
    sendRouteError(res, err, 'Failed to generate analysis');
  }
});

// List source citations for a requirement's AI artifacts (analysis report by default)
router.get('/:id/sources', async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const artifactType = (req.query.artifactType as ArtifactType) || 'analysis_report';
    const sources = await getArtifactSources(artifactType, parsedId);
    res.json({ success: true, data: { artifactType, sources } });
  } catch (err) {
    sendRouteError(res, err, 'Failed to load requirement sources');
  }
});

// Generate full cycle document
router.post('/:id/generate-full-cycle', aiRateLimiter, async (req, res) => {
  try {
    const { id } = req.params;
    const parsedId = await ensureRequirementAccess(id, res, req.user!);
    if (!parsedId) return;

    const user = req.user!;
    const userStakeholderProjectIds = await getUserStakeholderProjectIds(user.userId);

    const job = await enqueueAiJob('generate_full_cycle', user, () => generateRequirementFullCycleDocument(parsedId, user, userStakeholderProjectIds));
    res.status(202).json({ success: true, data: { job } });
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
router.post('/clarify-session', aiRateLimiter, async (req, res) => {
  try {
    const parsed = validateInput(clarifySessionSchema.safeParse(req.body), res);
    if (!parsed) return;

    const user = req.user!;
    let title = parsed.title || '';
    let description = parsed.description || '';
    let existingClarification = parsed.existingClarification;
    let aiContext = {};

    if (parsed.requirementId) {
      const access = await getRequirementForAccess(parsed.requirementId, user);
      if (!access.allowed) {
        return res.status(access.status).json({ success: false, error: access.error });
      }

      const requirementResult = await query(
        `SELECT title, description, clarification_data, definition_snapshot, prd_content
         FROM requirements
         WHERE id = $1 AND deleted_at IS NULL`,
        [parsed.requirementId]
      );
      const requirement = requirementResult.rows[0];
      if (!requirement) {
        return res.status(404).json({ success: false, error: 'Requirement not found' });
      }

      title = title || requirement.title;
      description = description || requirement.description || '';
      if (Object.keys(existingClarification).length === 0) {
        existingClarification = requirement.clarification_data || {};
      }
      aiContext = buildRequirementAIContext(requirement);
    }

    if (!title.trim() || !description.trim()) {
      return res.status(400).json({ success: false, error: 'Requirement title and description are required' });
    }

    const sessionId = uuidv4();
    const job = await enqueueAiJob('clarify_session', user, async () => {
      const result = await aiService.analyzeRequirement(title, description, existingClarification, aiContext);
      return {
        sessionId,
        title,
        description,
        checklist: result.checklist,
        questions: result.questions,
        missingItems: result.missingItems,
        analysisMeta: result.analysisMeta,
      };
    });
    res.status(202).json({ success: true, data: { job } });
  } catch (err) {
    console.error('Clarify session error:', err);
    res.status(500).json({ success: false, error: 'Failed to analyze requirement' });
  }
});

// Generate report from clarify session answers
router.post('/clarify-session/generate-report', aiRateLimiter, async (req, res) => {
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

    const job = await enqueueAiJob('generate_report', user, async () => {
      const reportMarkdown = await aiService.generateAnalysisReport(clarificationData);
      return {
        report: reportMarkdown,
        sections: reportMarkdown.split(/^##\s+\d+\./m).filter(Boolean).map((s, i) => `## ${i + 1}.${s}`),
      };
    });

    res.status(202).json({ success: true, data: { job } });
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
    const userStakeholderProjectIds = await getUserStakeholderProjectIds(user.userId);
    const requirement = await assignRequirement(parsedId, parsed, user, userStakeholderProjectIds);
    res.json({ success: true, data: requirement });
  } catch (err) {
    sendRouteError(res, err, 'Failed to assign designers');
  }
});

export { router as requirementRouter };
