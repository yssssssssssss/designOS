import { Response, Router } from 'express';
import { z } from 'zod';
import { authenticateToken, requireRole } from '../middleware/auth';
import { query, transaction } from '../utils/db';
import {
  optionalTextSchema,
  optionalUuidSchema,
  tagsInputSchema,
  uuidSchema,
  validateInput,
} from '../utils/validation';
import { createMemoryEvent } from '../services/memoryEvents';
import { createMemorySourceEvent } from '../services/memorySourceEvents';
import { listProjectSources, updateProjectSourceStatus } from '../services/projectSourceService';
import {
  createProjectSourceMemoryCandidate,
  getProjectSourceWithMemoryCandidates,
} from '../services/projectSourceMemoryService';
import { getProjectMeetingAttention, getProjectMeetingMetrics } from '../services/projectMeetingInsightService';
import { recordRetrospectiveSourcesBestEffort } from '../services/sourceService';
import { getProjectWorkRun, listProjectWorkRuns } from '../services/projectWorkRunService';
import { isHttpError } from '../utils/httpError';

const router = Router();
router.use(authenticateToken);

const projectStageSchema = z.enum(['before_design', 'designing', 'after_design']);
const projectStatusSchema = z.enum(['active', 'paused', 'archived']);

const listProjectsQuerySchema = z.object({
  status: projectStatusSchema.optional(),
  stage: projectStageSchema.optional(),
  q: optionalTextSchema(200),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const stakeholderInputSchema = z.object({
  id: optionalUuidSchema,
  name: z.string().trim().min(1).max(120),
  department: optionalTextSchema(160),
  relationType: z.enum(['business_owner', 'product_owner', 'reviewer']).default('business_owner'),
  notes: optionalTextSchema(1000),
  tags: tagsInputSchema,
});

const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: optionalTextSchema(5000),
  teamId: optionalUuidSchema,
  ownerId: optionalUuidSchema,
  stage: projectStageSchema.default('before_design'),
  requirementIds: z.array(uuidSchema).default([]),
  stakeholders: z.array(stakeholderInputSchema).max(10).default([]),
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: optionalTextSchema(5000),
  status: projectStatusSchema.optional(),
  stage: projectStageSchema.optional(),
  ownerId: optionalUuidSchema,
  teamId: optionalUuidSchema,
}).refine((data) => Object.values(data).some((value) => value !== undefined), {
  message: 'At least one field is required',
});

const linkRequirementsSchema = z.object({
  requirementIds: z.array(uuidSchema).min(1).max(100),
});

const listMemoriesQuerySchema = z.object({
  target: z.enum(['all', 'personal', 'project', 'team', 'candidate']).default('all'),
  source: z.enum(['all', 'tool', 'meeting', 'chat', 'document', 'oxygen']).default('all'),
  status: z.enum(['all', 'pending', 'confirmed', 'rejected']).default('all'),
  q: optionalTextSchema(200),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const listProjectSourcesQuerySchema = z.object({
  kind: z.enum(['all', 'oxygen_metasearch', 'oxygen_kb', 'oxygen_comment', 'joyspace', 'tool', 'document', 'manual']).default('all'),
  status: z.enum(['active', 'archived', 'all']).default('active'),
  q: optionalTextSchema(200),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

const updateProjectSourceStatusSchema = z.object({
  status: z.enum(['active', 'archived']),
});

const createSourceMemoryCandidateSchema = z.object({
  target: z.enum(['personal', 'project']).default('project'),
  type: z.enum(['preference', 'workflow', 'decision', 'risk', 'insight', 'recommendation', 'evaluation']).default('insight'),
  title: optionalTextSchema(255),
  content: optionalTextSchema(5000),
});

const manualMemoryTypeSchema = z.enum([
  'preference',
  'workflow',
  'decision',
  'action_item',
  'risk',
  'insight',
  'recommendation',
  'evaluation',
]);

const createManualMemorySchema = z.object({
  target: z.enum(['personal', 'project', 'team']),
  type: manualMemoryTypeSchema,
  title: z.string().trim().min(1).max(255),
  content: z.string().trim().min(1).max(5000),
});

const listAgentActivityQuerySchema = z.object({
  kind: z.enum(['all', 'tool', 'memory', 'source']).default('all'),
  before: optionalTextSchema(80).refine((value) => !value || !Number.isNaN(Date.parse(value)), {
    message: 'before must be a valid date',
  }),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const listWorkRunsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

const workRunIdSchema = z.string().regex(
  /^(tool_run|research_run|meeting_candidate):[0-9a-f-]{36}$/i,
  'Invalid work run id'
);

const memoryKindSchema = z.enum(['project', 'personal', 'team']);
const memoryRelationNodeSchema = z.enum(['project', 'personal', 'team', 'tool_candidate', 'meeting_candidate', 'oxygen_source']);

const memoryRelationSchema = z.object({
  sourceMemoryType: memoryRelationNodeSchema,
  sourceMemoryId: uuidSchema,
  targetMemoryType: memoryRelationNodeSchema,
  targetMemoryId: uuidSchema,
  relationType: z.enum(['derived_from', 'supports', 'contradicts', 'updates', 'replaces']),
});

const memoryStatusActionSchema = z.object({
  action: z.enum(['archive', 'restore', 'supersede']),
  supersededBy: optionalUuidSchema,
});

const promoteTeamMemorySchema = z.object({
  sourceMemoryType: z.enum(['project', 'personal']),
  sourceMemoryId: uuidSchema,
});

function normalizeTags(value: unknown) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

function canManageProjects(role?: string) {
  return role === 'admin' || role === 'design_leader' || role === 'designer';
}

function canWriteTeamMemory(role?: string) {
  return role === 'admin' || role === 'design_leader';
}

function isManualMemoryTypeAllowed(
  target: z.infer<typeof createManualMemorySchema>['target'],
  type: z.infer<typeof manualMemoryTypeSchema>
) {
  if (target === 'project') {
    return ['decision', 'action_item', 'risk', 'insight', 'recommendation', 'evaluation'].includes(type);
  }
  if (target === 'personal') {
    return ['preference', 'workflow', 'decision', 'risk', 'insight', 'recommendation', 'evaluation'].includes(type);
  }
  return ['preference', 'workflow', 'decision', 'risk', 'insight', 'recommendation', 'evaluation'].includes(type);
}

function toProjectSummary(row: any) {
  return {
    ...row,
    requirement_count: Number(row.requirement_count || 0),
    meeting_count: Number(row.meeting_count || 0),
    stakeholder_count: Number(row.stakeholder_count || 0),
  };
}

function isProjectWorkspaceSchemaError(err: unknown) {
  const code = (err as { code?: string })?.code;
  return code === '42P01' || code === '42703';
}

function sendProjectWorkspaceSchemaError(res: Response) {
  return res.status(503).json({
    success: false,
    error: '项目工作台数据库结构未初始化，请先执行数据库迁移：cd backend && npm run db:migrate',
  });
}

async function ensureProjectExists(projectId: string) {
  const result = await query(
    `SELECT id FROM design_projects WHERE id = $1`,
    [projectId]
  );
  return result.rows.length > 0;
}

function sourceTypeForMemoryKind(kind: z.infer<typeof memoryKindSchema>) {
  if (kind === 'personal') return 'user_memory';
  if (kind === 'team') return 'team_memory';
  return 'project_memory';
}

async function getMemorySummary(kind: z.infer<typeof memoryRelationNodeSchema>, id: string) {
  if (kind === 'project') {
    const result = await query(
      `SELECT id, type, title, content, project_id
       FROM project_memories
       WHERE id = $1`,
      [id]
    );
    return result.rows[0] || null;
  }

  if (kind === 'personal') {
    const result = await query(
      `SELECT id, type, title, content, project_id
       FROM user_memories
       WHERE id = $1`,
      [id]
    );
    return result.rows[0] || null;
  }

  if (kind === 'tool_candidate') {
    const result = await query(
      `SELECT id, type, title, content, project_id
       FROM tool_memory_candidates
       WHERE id = $1`,
      [id]
    );
    return result.rows[0] || null;
  }

  if (kind === 'meeting_candidate') {
    const result = await query(
      `SELECT id, type, title, content, project_id
       FROM meeting_memory_update_candidates
       WHERE id = $1`,
      [id]
    );
    return result.rows[0] || null;
  }

  if (kind === 'oxygen_source') {
    const result = await query(
      `SELECT id, 'insight'::text AS type, source_kind AS title, raw_payload::text AS content, project_id
       FROM memory_source_events
       WHERE id = $1 AND source_kind = 'oxygen'`,
      [id]
    );
    return result.rows[0] || null;
  }

  const result = await query(
    `SELECT id, type, title, content, source_project_id AS project_id
     FROM team_memories
     WHERE id = $1`,
    [id]
  );
  return result.rows[0] || null;
}

function memoryTableForKind(kind: z.infer<typeof memoryKindSchema>) {
  if (kind === 'personal') return 'user_memories';
  if (kind === 'team') return 'team_memories';
  return 'project_memories';
}

function memoryProjectColumnForKind(kind: z.infer<typeof memoryKindSchema>) {
  return kind === 'team' ? 'source_project_id' : 'project_id';
}

function memoryProjectPredicateForKind(kind: z.infer<typeof memoryKindSchema>, paramIndex: number) {
  const column = memoryProjectColumnForKind(kind);
  return kind === 'team' ? `${column} = $${paramIndex}::text` : `${column} = $${paramIndex}`;
}

function retrospectiveEventLabel(eventType: string) {
  if (eventType === 'candidate_created') return '生成候选';
  if (eventType === 'candidate_confirmed') return '确认记忆';
  if (eventType === 'candidate_rejected') return '忽略候选';
  if (eventType === 'memory_referenced') return '引用记忆';
  if (eventType === 'memory_auto_written') return '自动沉淀';
  if (eventType === 'memory_archived') return '归档记忆';
  if (eventType === 'memory_restored') return '恢复记忆';
  if (eventType === 'memory_superseded') return '替代记忆';
  if (eventType === 'short_term_updated') return '更新短期记忆';
  return eventType;
}

function buildTimelineNarrative(projectName: string, events: any[], memories: any[]) {
  const timelineEvents = events.slice(0, 12).map((event) => ({
    id: event.id,
    type: event.event_type,
    label: retrospectiveEventLabel(event.event_type),
    sourceType: event.source_type,
    title: event.payload?.title || event.payload?.reason || retrospectiveEventLabel(event.event_type),
    occurredAt: event.created_at,
  }));
  const confirmed = events.filter((event) => event.event_type === 'candidate_confirmed').length;
  const referenced = events.filter((event) => event.event_type === 'memory_referenced').length;
  const archived = events.filter((event) => event.event_type === 'memory_archived' || event.event_type === 'memory_superseded').length;
  const autoWritten = events.filter((event) => event.event_type === 'memory_auto_written').length;
  const topMemory = memories[0];
  const narrative = [
    `项目「${projectName}」的认知演化共记录 ${events.length} 个关键记忆事件。`,
    confirmed > 0 ? `过程中有 ${confirmed} 次候选被确认，形成正式项目记忆。` : '当前还没有候选被确认成正式项目记忆。',
    autoWritten > 0 ? `项目对话自动沉淀了 ${autoWritten} 条明确偏好或项目事实。` : '',
    referenced > 0 ? `AI 工作流引用过 ${referenced} 次既有记忆，说明历史结论已经开始反哺后续分析。` : '',
    archived > 0 ? `有 ${archived} 条记忆被归档或替代，体现项目结论随阶段发生更新。` : '',
    topMemory ? `最近的核心记忆是「${topMemory.title}」，类型为 ${topMemory.type}。` : '',
  ].filter(Boolean).join('\n');
  const summary = `项目当前沉淀 ${memories.length} 条正式项目记忆，覆盖决策、风险和可复用经验；后续复盘可优先检查已确认记忆是否仍然有效。`;
  return { timelineEvents, timelineNarrative: narrative, memoryEvolutionSummary: summary };
}

async function insertProjectStakeholder(projectId: string, stakeholder: z.infer<typeof stakeholderInputSchema>) {
  let stakeholderId = stakeholder.id || null;

  if (!stakeholderId) {
    const created = await query(
      `INSERT INTO business_stakeholders (name, department, tags)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [stakeholder.name, stakeholder.department || null, normalizeTags(stakeholder.tags)]
    );
    stakeholderId = created.rows[0].id;
  }

  await query(
    `INSERT INTO project_stakeholders (project_id, stakeholder_id, relation_type, notes)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (project_id, stakeholder_id, relation_type)
     DO UPDATE SET notes = EXCLUDED.notes`,
    [projectId, stakeholderId, stakeholder.relationType, stakeholder.notes || null]
  );
}

router.get('/', async (req, res) => {
  try {
    const parsed = validateInput(listProjectsQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const role = req.user?.role;
    if (!canManageProjects(role) && role !== 'requester') {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }

    const { status, stage, q, page, limit } = parsed;
    const params: any[] = [];
    let idx = 1;
    let whereSql = `WHERE 1 = 1`;

    if (status) {
      whereSql += ` AND p.status = $${idx++}`;
      params.push(status);
    }

    if (stage) {
      whereSql += ` AND p.stage = $${idx++}`;
      params.push(stage);
    }

    if (q) {
      whereSql += ` AND (p.name ILIKE $${idx} OR p.description ILIKE $${idx})`;
      params.push(`%${q}%`);
      idx++;
    }

    const countResult = await query(
      `SELECT COUNT(*)::int AS total FROM design_projects p ${whereSql}`,
      params
    );
    const total = countResult.rows[0]?.total || 0;

    const result = await query(
      `
      SELECT
        p.*,
        owner.display_name AS owner_name,
        t.name AS team_name,
        COUNT(DISTINCT r.id)::int AS requirement_count,
        COUNT(DISTINCT m.id)::int AS meeting_count,
        COUNT(DISTINCT ps.id)::int AS stakeholder_count
      FROM design_projects p
      LEFT JOIN users owner ON p.owner_id = owner.id
      LEFT JOIN teams t ON p.team_id = t.id
      LEFT JOIN requirements r ON r.design_project_id = p.id AND r.deleted_at IS NULL
      LEFT JOIN meeting_goals mg ON mg.project_id = p.id::text
      LEFT JOIN meetings m ON m.goal_id = mg.id
      LEFT JOIN project_stakeholders ps ON ps.project_id = p.id
      ${whereSql}
      GROUP BY p.id, owner.display_name, t.name
      ORDER BY p.updated_at DESC
      LIMIT $${idx++} OFFSET $${idx++}
      `,
      [...params, limit, (page - 1) * limit]
    );

    res.json({
      success: true,
      data: result.rows.map(toProjectSummary),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    console.error('List design projects error:', err);
    if (isProjectWorkspaceSchemaError(err)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    res.status(500).json({ success: false, error: 'Failed to list design projects' });
  }
});

// Lightweight stakeholder list — accessible to any authenticated user who can list projects
router.get('/:id/stakeholders', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;

    const projectExists = await query('SELECT id FROM design_projects WHERE id = $1', [projectId]);
    if (projectExists.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const result = await query(
      `SELECT ps.id, ps.relation_type, ps.notes, bs.id AS stakeholder_id,
        bs.name, bs.department, bs.tags
      FROM project_stakeholders ps
      JOIN business_stakeholders bs ON ps.stakeholder_id = bs.id
      WHERE ps.project_id = $1
      ORDER BY ps.created_at DESC`,
      [projectId]
    );

    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('List project stakeholders error:', err);
    res.status(500).json({ success: false, error: 'Failed to list project stakeholders' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;

    if (!canManageProjects(req.user?.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }

    const projectResult = await query(
      `
      SELECT p.*, owner.display_name AS owner_name, t.name AS team_name
      FROM design_projects p
      LEFT JOIN users owner ON p.owner_id = owner.id
      LEFT JOIN teams t ON p.team_id = t.id
      WHERE p.id = $1
      `,
      [projectId]
    );
    if (projectResult.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const [
      requirementsResult,
      stakeholdersResult,
      timelineResult,
      memorySummaryResult,
      personalMemorySummaryResult,
      teamMemorySummaryResult,
    ] = await Promise.all([
      query(
        `
        SELECT r.id, r.title, r.status, r.priority, r.updated_at,
          req.display_name AS requester_name,
          d.display_name AS designer_name
        FROM requirements r
        LEFT JOIN users req ON r.requester_id = req.id
        LEFT JOIN users d ON r.designer_id = d.id
        WHERE r.design_project_id = $1 AND r.deleted_at IS NULL
        ORDER BY r.updated_at DESC
        LIMIT 20
        `,
        [projectId]
      ),
      query(
        `
        SELECT ps.id, ps.relation_type, ps.notes, bs.id AS stakeholder_id,
          bs.name, bs.department, bs.tags
        FROM project_stakeholders ps
        JOIN business_stakeholders bs ON ps.stakeholder_id = bs.id
        WHERE ps.project_id = $1
        ORDER BY ps.created_at DESC
        `,
        [projectId]
      ),
      query(
        `
        SELECT *
        FROM (
          SELECT
            'project_created'::text AS type,
            '项目创建'::text AS title,
            p.name::text AS description,
            p.created_at AS occurred_at,
            p.id::text AS source_id,
            'project'::text AS source_type,
            ('/projects/' || p.id::text) AS action_url
          FROM design_projects p
          WHERE p.id = $1

          UNION ALL

          SELECT
            'requirement'::text AS type,
            '需求'::text AS title,
            r.title::text AS description,
            r.created_at AS occurred_at,
            r.id::text AS source_id,
            'requirement'::text AS source_type,
            ('/requirements/' || r.id::text) AS action_url
          FROM requirements r
          WHERE r.design_project_id = $1 AND r.deleted_at IS NULL

          UNION ALL

          SELECT
            'meeting'::text AS type,
            '会议'::text AS title,
            m.title::text AS description,
            COALESCE(m.started_at, m.created_at) AS occurred_at,
            m.id::text AS source_id,
            'meeting'::text AS source_type,
            ('/meetings/' || m.id::text) AS action_url
          FROM meeting_goals g
          JOIN meetings m ON m.goal_id = g.id
          WHERE g.project_id = $1::text

          UNION ALL

          SELECT
            'tool'::text AS type,
            tr.title::text AS title,
            COALESCE(tr.result->>'summary', tr.input->>'text', tr.title)::text AS description,
            tr.created_at AS occurred_at,
            tr.id::text AS source_id,
            'tool'::text AS source_type,
            ('/projects/' || tr.project_id || '/tools/runs/' || tr.id::text) AS action_url
          FROM tool_runs tr
          WHERE tr.project_id = $1::text

          UNION ALL

          SELECT
            me.event_type::text AS type,
            '记忆事件'::text AS title,
            COALESCE(me.payload->>'title', me.event_type)::text AS description,
            me.created_at AS occurred_at,
            me.id::text AS source_id,
            'memory'::text AS source_type,
            ('/projects/' || me.project_id || '/memories') AS action_url
          FROM memory_events me
          WHERE me.project_id = $1::text

          UNION ALL

          SELECT
            'source'::text AS type,
            ps.source_title::text AS title,
            COALESCE(ps.summary, ps.content, ps.source_kind)::text AS description,
            ps.created_at AS occurred_at,
            ps.id::text AS source_id,
            'source'::text AS source_type,
            CASE
              WHEN ps.tool_run_id IS NOT NULL THEN ('/projects/' || ps.project_id || '/tools/runs/' || ps.tool_run_id::text)
              ELSE ('/projects/' || ps.project_id || '/sources')
            END AS action_url
          FROM project_sources ps
          WHERE ps.project_id = $1::text AND ps.status = 'active'
        ) events
        ORDER BY occurred_at DESC
        LIMIT 30
        `,
        [projectId]
      ),
      query(
        `
        SELECT
          (SELECT COUNT(*)::int FROM project_memories WHERE project_id = $1::text) AS confirmed,
          (
            SELECT COUNT(*)::int
            FROM tool_runs
            WHERE project_id = $1::text
              AND status = 'requires_confirmation'
              AND command = '$memory.propose'
          ) + (
            SELECT COUNT(*)::int
            FROM tool_memory_candidates
            WHERE project_id = $1::text
              AND target = 'project'
              AND status = 'pending'
          ) + (
            SELECT COUNT(*)::int
            FROM meeting_memory_update_candidates
            WHERE project_id = $1::text
              AND status = 'pending'
          ) AS pending
        `,
        [projectId]
      ),
      query(
        `
        SELECT
          (
            SELECT COUNT(*)::int
            FROM user_memories
            WHERE project_id = $1::text
              AND user_id = $2
          ) AS confirmed,
          (
            SELECT COUNT(*)::int
            FROM tool_runs
            WHERE project_id = $1::text
              AND created_by = $2
              AND status = 'requires_confirmation'
              AND result->'memoryCandidate'->>'target' = 'personal'
          ) + (
            SELECT COUNT(*)::int
            FROM tool_memory_candidates
            WHERE project_id = $1::text
              AND created_by = $2
              AND target = 'personal'
              AND status = 'pending'
          ) AS pending
        `,
        [projectId, req.user!.userId]
      ),
      query(
        `
        SELECT
          (
            SELECT COUNT(*)::int
            FROM team_memories
            WHERE source_project_id = $1::text
          ) AS confirmed,
          (
            SELECT COUNT(*)::int
            FROM team_memory_candidates
            WHERE project_id = $1::text
              AND status = 'pending'
          ) AS pending
        `,
        [projectId]
      ),
    ]);

    res.json({
      success: true,
      data: {
        ...projectResult.rows[0],
        requirements: requirementsResult.rows,
        stakeholders: stakeholdersResult.rows,
        timeline: timelineResult.rows,
        memorySummary: {
          personal: {
            confirmed: Number(personalMemorySummaryResult.rows[0]?.confirmed || 0),
            pending: Number(personalMemorySummaryResult.rows[0]?.pending || 0),
          },
          project: {
            confirmed: Number(memorySummaryResult.rows[0]?.confirmed || 0),
            pending: Number(memorySummaryResult.rows[0]?.pending || 0),
          },
          team: {
            confirmed: Number(teamMemorySummaryResult.rows[0]?.confirmed || 0),
            pending: Number(teamMemorySummaryResult.rows[0]?.pending || 0),
          },
        },
        reviewItems: [],
      },
    });
  } catch (err) {
    console.error('Get design project error:', err);
    if (isProjectWorkspaceSchemaError(err)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    res.status(500).json({ success: false, error: 'Failed to get design project' });
  }
});


router.get('/:id/work-runs', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;

    const parsed = validateInput(listWorkRunsQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    const items = await listProjectWorkRuns(projectId, req.user!, parsed.limit);
    return res.json({
      success: true,
      data: {
        items,
        page: { limit: parsed.limit },
      },
    });
  } catch (error) {
    if (isHttpError(error)) {
      return res.status(error.status).json({ success: false, error: error.message });
    }
    console.error('List project work runs error:', error);
    if (isProjectWorkspaceSchemaError(error)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    return res.status(500).json({ success: false, error: 'Failed to list project work runs' });
  }
});

router.get('/:id/work-runs/:workRunId', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;

    const workRunId = validateInput(workRunIdSchema.safeParse(req.params.workRunId), res);
    if (!workRunId) return;

    const item = await getProjectWorkRun(projectId, workRunId, req.user!);
    if (!item) {
      return res.status(404).json({ success: false, error: 'Project work run not found' });
    }
    return res.json({ success: true, data: item });
  } catch (error) {
    if (isHttpError(error)) {
      return res.status(error.status).json({ success: false, error: error.message });
    }
    console.error('Get project work run error:', error);
    if (isProjectWorkspaceSchemaError(error)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    return res.status(500).json({ success: false, error: 'Failed to get project work run' });
  }
});

router.get('/:id/agent-activity', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;

    const parsed = validateInput(listAgentActivityQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    if (!canManageProjects(req.user?.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }

    const projectResult = await query(
      `SELECT id, name FROM design_projects WHERE id = $1`,
      [projectId]
    );
    if (projectResult.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const activityResult = await query(
      `
      WITH events AS (
        SELECT
          tr.id::text AS id,
          'tool'::text AS kind,
          'tool_run'::text AS type,
          tr.title::text AS title,
          COALESCE(
            tr.result->'memoryCandidate'->>'content',
            tr.result->'candidate'->>'content',
            tr.result->>'summary',
            tr.error,
            tr.input->>'text',
            tr.title
          )::text AS description,
          tr.status::text AS status,
          tr.created_at AS occurred_at,
          tr.id::text AS source_id,
          'tool_run'::text AS source_type,
          ('/projects/' || tr.project_id || '/tools/runs/' || tr.id::text) AS action_url,
          jsonb_build_object('command', tr.command) AS metadata
        FROM tool_runs tr
        WHERE tr.project_id = $1::text

        UNION ALL

        SELECT
          me.id::text AS id,
          'memory'::text AS kind,
          me.event_type::text AS type,
          me.event_type::text AS title,
          COALESCE(me.payload->>'title', me.payload->>'reason', me.event_type)::text AS description,
          NULL::text AS status,
          me.created_at AS occurred_at,
          me.source_id::text AS source_id,
          me.source_type::text AS source_type,
          ('/projects/' || me.project_id || '/memories') AS action_url,
          me.payload AS metadata
        FROM memory_events me
        WHERE me.project_id = $1::text

        UNION ALL

        SELECT
          ps.id::text AS id,
          'source'::text AS kind,
          ('source_' || ps.source_kind)::text AS type,
          ps.source_title::text AS title,
          COALESCE(ps.summary, ps.content, ps.source_kind)::text AS description,
          ps.status::text AS status,
          ps.created_at AS occurred_at,
          ps.id::text AS source_id,
          ps.source_kind::text AS source_type,
          CASE
            WHEN ps.tool_run_id IS NOT NULL THEN ('/projects/' || ps.project_id || '/tools/runs/' || ps.tool_run_id::text)
            ELSE ('/projects/' || ps.project_id || '/sources')
          END AS action_url,
          jsonb_build_object('sourceKind', ps.source_kind, 'sourceUrl', ps.source_url) AS metadata
        FROM project_sources ps
        WHERE ps.project_id = $1::text
          AND ps.status = 'active'
      ),
      filtered AS (
        SELECT *
        FROM events
        WHERE ($2::text = 'all' OR kind = $2::text)
          AND ($3::timestamptz IS NULL OR occurred_at < $3::timestamptz)
      ),
      page AS (
        SELECT *
        FROM filtered
        ORDER BY occurred_at DESC
        LIMIT $4
      )
      SELECT
        COALESCE(
          (SELECT jsonb_agg(to_jsonb(page) ORDER BY occurred_at DESC) FROM page),
          '[]'::jsonb
        ) AS items,
        (
          SELECT jsonb_build_object(
            'all', COUNT(*)::int,
            'tool', (COUNT(*) FILTER (WHERE kind = 'tool'))::int,
            'memory', (COUNT(*) FILTER (WHERE kind = 'memory'))::int,
            'source', (COUNT(*) FILTER (WHERE kind = 'source'))::int
          )
          FROM filtered
        ) AS summary
      `,
      [projectId, parsed.kind, parsed.before || null, parsed.limit]
    );

    const items = activityResult.rows[0]?.items || [];
    res.json({
      success: true,
      data: {
        project: projectResult.rows[0],
        items,
        summary: activityResult.rows[0]?.summary || { all: 0, tool: 0, memory: 0, source: 0 },
        page: {
          limit: parsed.limit,
          before: parsed.before || null,
          nextBefore: items.length === parsed.limit ? items[items.length - 1]?.occurred_at : null,
        },
      },
    });
  } catch (err) {
    console.error('List agent activity error:', err);
    if (isProjectWorkspaceSchemaError(err)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    res.status(500).json({ success: false, error: 'Failed to list agent activity' });
  }
});

router.get('/:id/sources', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;

    const parsed = validateInput(listProjectSourcesQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    if (!canManageProjects(req.user?.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }

    if (!(await ensureProjectExists(projectId))) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const sources = await listProjectSources({
      projectId,
      kind: parsed.kind,
      status: parsed.status,
      q: parsed.q || null,
      limit: parsed.limit,
    });

    res.json({ success: true, data: sources });
  } catch (err) {
    console.error('List project sources error:', err);
    if (isProjectWorkspaceSchemaError(err)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    res.status(500).json({ success: false, error: 'Failed to list project sources' });
  }
});

router.patch('/:id/sources/:sourceId/status', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;
    const sourceId = validateInput(uuidSchema.safeParse(req.params.sourceId), res);
    if (!sourceId) return;
    const parsed = validateInput(updateProjectSourceStatusSchema.safeParse(req.body || {}), res);
    if (!parsed) return;

    if (!canManageProjects(req.user?.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }

    if (!(await ensureProjectExists(projectId))) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const source = await updateProjectSourceStatus({
      projectId,
      sourceId,
      status: parsed.status,
    });
    if (!source) {
      return res.status(404).json({ success: false, error: 'Project source not found' });
    }

    res.json({ success: true, data: source });
  } catch (err) {
    console.error('Update project source status error:', err);
    if (isProjectWorkspaceSchemaError(err)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    res.status(500).json({ success: false, error: 'Failed to update project source status' });
  }
});

router.get('/:id/sources/:sourceId', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;
    const sourceId = validateInput(uuidSchema.safeParse(req.params.sourceId), res);
    if (!sourceId) return;

    if (!canManageProjects(req.user?.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }

    if (!(await ensureProjectExists(projectId))) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const source = await getProjectSourceWithMemoryCandidates({ projectId, sourceId });
    if (!source) {
      return res.status(404).json({ success: false, error: 'Project source not found' });
    }

    res.json({ success: true, data: source });
  } catch (err) {
    console.error('Get project source error:', err);
    if (isProjectWorkspaceSchemaError(err)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    res.status(500).json({ success: false, error: 'Failed to get project source' });
  }
});

router.post('/:id/sources/:sourceId/memory-candidates', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;
    const sourceId = validateInput(uuidSchema.safeParse(req.params.sourceId), res);
    if (!sourceId) return;
    const parsed = validateInput(createSourceMemoryCandidateSchema.safeParse(req.body || {}), res);
    if (!parsed) return;

    if (!canManageProjects(req.user?.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }

    if (!(await ensureProjectExists(projectId))) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const result = await createProjectSourceMemoryCandidate({
      projectId,
      sourceId,
      userId: req.user!.userId,
      target: parsed.target,
      type: parsed.type,
      title: parsed.title,
      content: parsed.content,
    });
    if (result.status === 'source_not_found') {
      return res.status(404).json({ success: false, error: 'Project source not found' });
    }
    if (result.status === 'unsupported_source') {
      return res.status(409).json({
        success: false,
        error: 'Only tool-backed project sources can create memory candidates in this version',
      });
    }
    if (result.status === 'empty_source') {
      return res.status(400).json({ success: false, error: 'Source has no content to create memory candidate' });
    }
    res.status(result.status === 'created' ? 201 : 200).json({ success: true, data: result.candidate });
  } catch (err) {
    console.error('Create source memory candidate error:', err);
    if (isProjectWorkspaceSchemaError(err)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    res.status(500).json({ success: false, error: 'Failed to create source memory candidate' });
  }
});

router.get('/:id/memories', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;

    const parsed = validateInput(listMemoriesQuerySchema.safeParse(req.query), res);
    if (!parsed) return;

    if (!canManageProjects(req.user?.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }

    if (!(await ensureProjectExists(projectId))) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const q = parsed.q ? `%${parsed.q}%` : null;
    const limit = parsed.limit;
    const candidateSource = parsed.source;
    const candidateStatus = parsed.status;
    const shouldLoadCandidates = parsed.target === 'all' || parsed.target === 'candidate';
    const shouldLoadProject = parsed.target === 'all' || parsed.target === 'project';
    const shouldLoadPersonal = parsed.target === 'all' || parsed.target === 'personal';
    const shouldLoadTeam = parsed.target === 'all' || parsed.target === 'team';
    const formalMemoryStatus = 'all';

    const [candidatesResult, projectMemoriesResult, personalMemoriesResult, teamMemoriesResult, eventsResult] = await Promise.all([
      shouldLoadCandidates
        ? query(
          `
          SELECT *
          FROM (
            SELECT
              c.id,
              'tool'::text AS source_kind,
              c.tool_run_id,
              NULL::uuid AS meeting_id,
              c.project_id,
              c.requirement_id,
              c.target,
              c.type,
              c.title,
              c.content,
              c.confidence,
              c.status,
              tr.title AS source_title,
              tr.command AS source_command,
              c.created_at,
              c.updated_at
            FROM tool_memory_candidates c
            LEFT JOIN tool_runs tr ON tr.id = c.tool_run_id
            WHERE c.project_id = $1

            UNION ALL

            SELECT
              mc.id,
              'meeting'::text AS source_kind,
              NULL::uuid AS tool_run_id,
              mc.meeting_id,
              mc.project_id,
              mc.requirement_id,
              'project'::text AS target,
              mc.type,
              mc.title,
              mc.content,
              mc.confidence,
              mc.status,
              m.title AS source_title,
              'meeting-summary'::text AS source_command,
              mc.created_at,
              mc.updated_at
            FROM meeting_memory_update_candidates mc
            LEFT JOIN meetings m ON m.id = mc.meeting_id
            WHERE mc.project_id = $1
          ) c
          WHERE ($2::text IS NULL OR c.title ILIKE $2 OR c.content ILIKE $2 OR c.type ILIKE $2)
            AND ($4::text = 'all' OR c.source_kind = $4)
            AND ($5::text = 'all' OR c.status = $5)
          ORDER BY
            CASE c.status WHEN 'pending' THEN 0 WHEN 'confirmed' THEN 1 ELSE 2 END,
            c.created_at DESC
          LIMIT $3
          `,
          [projectId, q, limit, candidateSource, candidateStatus]
        )
        : Promise.resolve({ rows: [] }),
      shouldLoadProject
        ? query(
          `
          SELECT pm.*, tr.id AS tool_run_id, tr.title AS source_title, tr.command AS source_command
          FROM project_memories pm
          LEFT JOIN tool_memory_candidates c ON c.id = pm.source_candidate_id
          LEFT JOIN tool_runs tr ON tr.id = c.tool_run_id
          WHERE pm.project_id = $1
            AND ($2::text IS NULL OR pm.title ILIKE $2 OR pm.content ILIKE $2 OR pm.type ILIKE $2)
            AND ($4::text = 'all' OR COALESCE(pm.status, 'active') = $4)
          ORDER BY pm.created_at DESC
          LIMIT $3
          `,
          [projectId, q, limit, formalMemoryStatus]
        )
        : Promise.resolve({ rows: [] }),
      shouldLoadPersonal
        ? query(
          `
          SELECT um.*, tr.title AS source_title, tr.command AS source_command
          FROM user_memories um
          LEFT JOIN tool_runs tr ON tr.id = um.tool_run_id
          WHERE um.project_id = $1
            AND um.user_id = $2
            AND ($3::text IS NULL OR um.title ILIKE $3 OR um.content ILIKE $3 OR um.type ILIKE $3)
            AND ($5::text = 'all' OR COALESCE(um.status, 'active') = $5)
          ORDER BY um.created_at DESC
          LIMIT $4
          `,
          [projectId, req.user!.userId, q, limit, formalMemoryStatus]
        )
        : Promise.resolve({ rows: [] }),
      shouldLoadTeam
        ? query(
          `
          SELECT tm.*, tm.source_project_id AS project_id, NULL::uuid AS requirement_id,
            NULL::uuid AS meeting_id, NULL::uuid AS tool_run_id,
            '团队记忆'::text AS source_title,
            tm.source_memory_type AS source_command
          FROM team_memories tm
          LEFT JOIN design_projects dp ON dp.id = $1
          WHERE (
              tm.source_project_id = $1::text
              OR (dp.team_id IS NOT NULL AND tm.team_id = dp.team_id)
            )
            AND ($2::text IS NULL OR tm.title ILIKE $2 OR tm.content ILIKE $2 OR tm.type ILIKE $2)
            AND ($4::text = 'all' OR COALESCE(tm.status, 'active') = $4)
          ORDER BY tm.created_at DESC
          LIMIT $3
          `,
          [projectId, q, limit, formalMemoryStatus]
        )
        : Promise.resolve({ rows: [] }),
      query(
        `
        SELECT *
        FROM memory_events
        WHERE project_id = $1
          AND ($2::text IS NULL OR payload::text ILIKE $2 OR event_type ILIKE $2 OR source_type ILIKE $2)
        ORDER BY created_at DESC
        LIMIT 200
        `,
        [projectId, q]
      ),
    ]);

    res.json({
      success: true,
      data: {
        candidates: candidatesResult.rows,
        projectMemories: projectMemoriesResult.rows,
        personalMemories: personalMemoriesResult.rows,
        teamMemories: teamMemoriesResult.rows,
        events: eventsResult.rows,
        summary: {
          candidates: candidatesResult.rows.length,
          projectMemories: projectMemoriesResult.rows.length,
          personalMemories: personalMemoriesResult.rows.length,
          teamMemories: teamMemoriesResult.rows.length,
        },
      },
    });
  } catch (err) {
    console.error('List design project memories error:', err);
    if (isProjectWorkspaceSchemaError(err)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    res.status(500).json({ success: false, error: 'Failed to list design project memories' });
  }
});

router.post('/:id/memories', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;
    const parsed = validateInput(createManualMemorySchema.safeParse(req.body || {}), res);
    if (!parsed) return;

    if (parsed.target === 'project' && !canManageProjects(req.user?.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }
    if (parsed.target === 'team' && !canWriteTeamMemory(req.user?.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }
    if (!isManualMemoryTypeAllowed(parsed.target, parsed.type)) {
      return res.status(400).json({
        success: false,
        error: `Memory type ${parsed.type} is not allowed for ${parsed.target} memory`,
      });
    }

    const projectResult = await query('SELECT id, team_id FROM design_projects WHERE id = $1', [projectId]);
    const project = projectResult.rows[0];
    if (!project) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const memory = await transaction(async () => {
      const sourceEvent = await createMemorySourceEvent({
        sourceKind: 'manual',
        projectId,
        userId: req.user!.userId,
        rawPayload: {
          target: parsed.target,
          type: parsed.type,
          title: parsed.title,
          content: parsed.content,
        },
      });

      const metadata = JSON.stringify({
        manual: true,
        target: parsed.target,
      });
      let inserted;
      if (parsed.target === 'personal') {
        inserted = await query(
          `
          INSERT INTO user_memories
            (user_id, project_id, type, title, content, created_by,
             source_kind, source_event_id, confidence, status, metadata)
          VALUES ($1, $2, $3, $4, $5, $6, 'manual', $7, 1.0, 'active', $8)
          RETURNING *
          `,
          [
            req.user!.userId,
            projectId,
            parsed.type,
            parsed.title,
            parsed.content,
            req.user!.userId,
            sourceEvent.id,
            metadata,
          ]
        );
      } else if (parsed.target === 'project') {
        inserted = await query(
          `
          INSERT INTO project_memories
            (project_id, type, title, content, created_by,
             source_kind, source_event_id, confidence, status, metadata)
          VALUES ($1, $2, $3, $4, $5, 'manual', $6, 1.0, 'active', $7)
          RETURNING *
          `,
          [
            projectId,
            parsed.type,
            parsed.title,
            parsed.content,
            req.user!.userId,
            sourceEvent.id,
            metadata,
          ]
        );
      } else {
        inserted = await query(
          `
          INSERT INTO team_memories
            (team_id, source_project_id, source_memory_type, source_memory_id,
             type, title, content, created_by, confirmed_by,
             source_kind, source_event_id, confidence, status, metadata)
          VALUES ($1, $2, 'project', $3, $4, $5, $6, $7, $7, 'manual', $8, 1.0, 'active', $9)
          RETURNING *
          `,
          [
            project.team_id || null,
            projectId,
            projectId,
            parsed.type,
            parsed.title,
            parsed.content,
            req.user!.userId,
            sourceEvent.id,
            metadata,
          ]
        );
      }

      const row = inserted.rows[0];
      await createMemoryEvent({
        sourceType: sourceTypeForMemoryKind(parsed.target),
        sourceId: row.id,
        projectId,
        eventType: 'memory_auto_written',
        actorId: req.user!.userId,
        payload: {
          sourceKind: 'manual',
          target: parsed.target,
          type: parsed.type,
          title: parsed.title,
          sourceEventId: sourceEvent.id,
        },
      });
      return row;
    });

    res.status(201).json({ success: true, data: memory });
  } catch (err) {
    console.error('Create manual memory error:', err);
    if (isProjectWorkspaceSchemaError(err)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    res.status(500).json({ success: false, error: 'Failed to create manual memory' });
  }
});

router.post('/', requireRole('admin', 'design_leader', 'designer'), async (req, res) => {
  try {
    const parsed = validateInput(createProjectSchema.safeParse(req.body), res);
    if (!parsed) return;

    const user = req.user!;
    const project = await transaction(async () => {
      const projectResult = await query(
        `
        INSERT INTO design_projects (team_id, name, description, stage, owner_id, created_by)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *
        `,
        [
          parsed.teamId || null,
          parsed.name,
          parsed.description || null,
          parsed.stage,
          parsed.ownerId || user.userId,
          user.userId,
        ]
      );

      const projectId = projectResult.rows[0].id;

      if (parsed.requirementIds.length > 0) {
        await query(
          `UPDATE requirements
           SET design_project_id = $1, updated_at = CURRENT_TIMESTAMP
           WHERE id = ANY($2::uuid[]) AND deleted_at IS NULL`,
          [projectId, parsed.requirementIds]
        );
      }

      for (const stakeholder of parsed.stakeholders) {
        await insertProjectStakeholder(projectId, stakeholder);
      }

      return projectResult.rows[0];
    });

    res.status(201).json({ success: true, data: project });
  } catch (err) {
    console.error('Create design project error:', err);
    if (isProjectWorkspaceSchemaError(err)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    res.status(500).json({ success: false, error: 'Failed to create design project' });
  }
});

router.patch('/:id', requireRole('admin', 'design_leader', 'designer'), async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;

    const parsed = validateInput(updateProjectSchema.safeParse(req.body), res);
    if (!parsed) return;

    const result = await query(
      `
      UPDATE design_projects
      SET
        name = COALESCE($1, name),
        description = COALESCE($2, description),
        status = COALESCE($3, status),
        stage = COALESCE($4, stage),
        owner_id = COALESCE($5, owner_id),
        team_id = COALESCE($6, team_id),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $7
      RETURNING *
      `,
      [
        parsed.name,
        parsed.description,
        parsed.status,
        parsed.stage,
        parsed.ownerId,
        parsed.teamId,
        projectId,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Update design project error:', err);
    if (isProjectWorkspaceSchemaError(err)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    res.status(500).json({ success: false, error: 'Failed to update design project' });
  }
});

router.post('/:id/requirements', requireRole('admin', 'design_leader', 'designer'), async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;

    const parsed = validateInput(linkRequirementsSchema.safeParse(req.body), res);
    if (!parsed) return;

    if (!(await ensureProjectExists(projectId))) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const result = await query(
      `
      UPDATE requirements
      SET design_project_id = $1, updated_at = CURRENT_TIMESTAMP
      WHERE id = ANY($2::uuid[]) AND deleted_at IS NULL
      RETURNING id, title, status, priority, updated_at
      `,
      [projectId, parsed.requirementIds]
    );

    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('Link project requirements error:', err);
    if (isProjectWorkspaceSchemaError(err)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    res.status(500).json({ success: false, error: 'Failed to link requirements' });
  }
});

router.delete('/:id/requirements/:requirementId', requireRole('admin', 'design_leader', 'designer'), async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    const requirementId = validateInput(uuidSchema.safeParse(req.params.requirementId), res);
    if (!projectId || !requirementId) return;

    const DEFAULT_PROJECT_ID = '00000000-0000-0000-0000-000000000001';
    const targetProjectId = req.body?.targetProjectId || DEFAULT_PROJECT_ID;

    const result = await query(
      `
      UPDATE requirements
      SET design_project_id = $3, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND design_project_id = $2 AND deleted_at IS NULL
      RETURNING id, title
      `,
      [requirementId, projectId, targetProjectId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Requirement link not found' });
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Unlink project requirement error:', err);
    if (isProjectWorkspaceSchemaError(err)) {
      return sendProjectWorkspaceSchemaError(res);
    }
    res.status(500).json({ success: false, error: 'Failed to unlink requirement' });
  }
});

router.get('/:id/memory-relations', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;
    if (!canManageProjects(req.user?.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }

    const result = await query(
      `
      SELECT *
      FROM memory_relations
      WHERE project_id = $1
      ORDER BY created_at DESC
      LIMIT 100
      `,
      [projectId]
    );
    const enriched = await Promise.all(result.rows.map(async (relation) => ({
      ...relation,
      source_memory: await getMemorySummary(relation.source_memory_type, relation.source_memory_id),
      target_memory: await getMemorySummary(relation.target_memory_type, relation.target_memory_id),
    })));
    res.json({ success: true, data: enriched });
  } catch (err) {
    console.error('List memory relations error:', err);
    res.status(500).json({ success: false, error: 'Failed to list memory relations' });
  }
});

router.post('/:id/memory-relations', requireRole('admin', 'design_leader', 'designer'), async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;
    const parsed = validateInput(memoryRelationSchema.safeParse(req.body), res);
    if (!parsed) return;
    if (!(await ensureProjectExists(projectId))) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const result = await query(
      `
      INSERT INTO memory_relations
        (source_memory_type, source_memory_id, target_memory_type, target_memory_id, relation_type, project_id, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (source_memory_type, source_memory_id, target_memory_type, target_memory_id, relation_type)
      DO UPDATE SET project_id = EXCLUDED.project_id
      RETURNING *
      `,
      [
        parsed.sourceMemoryType,
        parsed.sourceMemoryId,
        parsed.targetMemoryType,
        parsed.targetMemoryId,
        parsed.relationType,
        projectId,
        req.user!.userId,
      ]
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Create memory relation error:', err);
    res.status(500).json({ success: false, error: 'Failed to create memory relation' });
  }
});

router.patch('/:id/memories/:kind/:memoryId/status', requireRole('admin', 'design_leader', 'designer'), async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    const kind = validateInput(memoryKindSchema.safeParse(req.params.kind), res);
    const memoryId = validateInput(uuidSchema.safeParse(req.params.memoryId), res);
    const parsed = validateInput(memoryStatusActionSchema.safeParse(req.body), res);
    if (!projectId || !kind || !memoryId || !parsed) return;

    if (!(await ensureProjectExists(projectId))) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const tableName = memoryTableForKind(kind);
    const currentResult = await query(
      `SELECT * FROM ${tableName} WHERE id = $1 AND ${memoryProjectPredicateForKind(kind, 2)}`,
      [memoryId, projectId]
    );
    const current = currentResult.rows[0];
    if (!current) {
      return res.status(404).json({ success: false, error: 'Memory not found' });
    }

    if (kind === 'personal' && current.user_id !== req.user!.userId && req.user!.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }

    const nextStatus = parsed.action === 'restore'
      ? 'active'
      : parsed.action === 'supersede'
        ? 'superseded'
        : 'archived';
    const eventType = parsed.action === 'restore'
      ? 'memory_restored'
      : parsed.action === 'supersede'
        ? 'memory_superseded'
        : 'memory_archived';

    const result = await query(
      `
      UPDATE ${tableName}
      SET status = $1,
          superseded_by = CASE WHEN $2::uuid IS NULL THEN superseded_by ELSE $2::uuid END,
          metadata = COALESCE(metadata, '{}'::jsonb) || $3::jsonb
      WHERE id = $4
      RETURNING *
      `,
      [
        nextStatus,
        parsed.supersededBy || null,
        JSON.stringify({
          lastStatusAction: parsed.action,
          lastStatusActorId: req.user!.userId,
          lastStatusChangedAt: new Date().toISOString(),
        }),
        memoryId,
      ]
    );

    await createMemoryEvent({
      sourceType: sourceTypeForMemoryKind(kind),
      sourceId: memoryId,
      projectId,
      eventType,
      actorId: req.user!.userId,
      payload: {
        previousStatus: current.status || 'active',
        nextStatus,
        supersededBy: parsed.supersededBy || null,
      },
    });

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Update memory status error:', err);
    res.status(500).json({ success: false, error: 'Failed to update memory status' });
  }
});

router.post('/:id/team-memory-candidates', requireRole('admin', 'design_leader', 'designer'), async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;
    const parsed = validateInput(promoteTeamMemorySchema.safeParse(req.body), res);
    if (!parsed) return;
    const projectResult = await query(`SELECT id, team_id FROM design_projects WHERE id = $1`, [projectId]);
    const project = projectResult.rows[0];
    if (!project) {
      return res.status(404).json({ success: false, error: 'Project not found' });
    }

    const tableName = parsed.sourceMemoryType === 'project' ? 'project_memories' : 'user_memories';
    const source = await query(
      `SELECT * FROM ${tableName} WHERE id = $1 AND project_id = $2`,
      [parsed.sourceMemoryId, projectId]
    );
    const memory = source.rows[0];
    if (!memory) {
      return res.status(404).json({ success: false, error: 'Source memory not found' });
    }

    const result = await query(
      `
      INSERT INTO team_memory_candidates
        (project_id, source_memory_type, source_memory_id, type, title, content, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
      `,
      [projectId, parsed.sourceMemoryType, parsed.sourceMemoryId, memory.type, memory.title, memory.content, req.user!.userId]
    );
    await createMemoryEvent({
      sourceType: 'team_candidate',
      sourceId: result.rows[0].id,
      projectId,
      eventType: 'candidate_created',
      actorId: req.user!.userId,
      payload: {
        title: result.rows[0].title,
        sourceMemoryType: parsed.sourceMemoryType,
        sourceMemoryId: parsed.sourceMemoryId,
        teamId: project.team_id || null,
      },
    });
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Create team memory candidate error:', err);
    res.status(500).json({ success: false, error: 'Failed to create team memory candidate' });
  }
});

router.get('/:id/team-memory-candidates', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;
    if (!canManageProjects(req.user?.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }
    const result = await query(
      `SELECT * FROM team_memory_candidates WHERE project_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [projectId]
    );
    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('List team memory candidates error:', err);
    res.status(500).json({ success: false, error: 'Failed to list team memory candidates' });
  }
});

router.post('/:id/team-memory-candidates/:candidateId/confirm', requireRole('admin', 'design_leader'), async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    const candidateId = validateInput(uuidSchema.safeParse(req.params.candidateId), res);
    if (!projectId || !candidateId) return;

    const projectResult = await query(`SELECT id, team_id FROM design_projects WHERE id = $1`, [projectId]);
    const project = projectResult.rows[0];
    if (!project) return res.status(404).json({ success: false, error: 'Project not found' });

    const candidateResult = await query(
      `SELECT * FROM team_memory_candidates WHERE id = $1 AND project_id = $2`,
      [candidateId, projectId]
    );
    const candidate = candidateResult.rows[0];
    if (!candidate) return res.status(404).json({ success: false, error: 'Team memory candidate not found' });
    if (candidate.status !== 'pending') return res.status(409).json({ success: false, error: 'Candidate already handled' });

    const updatedCandidate = await query(
      `
      UPDATE team_memory_candidates
      SET status = 'confirmed',
        confirmed_by = $1,
        confirmed_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $2 AND status = 'pending'
      RETURNING *
      `,
      [req.user!.userId, candidate.id]
    );
    if (!updatedCandidate.rows[0]) {
      return res.status(409).json({ success: false, error: 'Candidate already handled' });
    }

    const memoryResult = await query(
      `
      INSERT INTO team_memories
        (team_id, source_project_id, source_candidate_id, source_memory_type, source_memory_id, type, title, content, created_by, confirmed_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *
      `,
      [
        project.team_id || null,
        projectId,
        candidate.id,
        candidate.source_memory_type,
        candidate.source_memory_id,
        candidate.type,
        candidate.title,
        candidate.content,
        candidate.created_by,
        req.user!.userId,
      ]
    );

    const result = { candidate: updatedCandidate.rows[0], memory: memoryResult.rows[0] };

    await createMemoryEvent({
      sourceType: 'team_candidate',
      sourceId: candidate.id,
      projectId,
      eventType: 'candidate_confirmed',
      actorId: req.user!.userId,
      payload: {
        title: candidate.title,
        memoryId: result.memory.id,
        teamId: project.team_id || null,
      },
    });
    await createMemoryEvent({
      sourceType: 'team_memory',
      sourceId: result.memory.id,
      projectId,
      eventType: 'candidate_confirmed',
      actorId: req.user!.userId,
      payload: {
        title: result.memory.title,
        sourceCandidateId: candidate.id,
        teamId: project.team_id || null,
      },
    });

    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Confirm team memory candidate error:', err);
    res.status(500).json({ success: false, error: 'Failed to confirm team memory candidate' });
  }
});

router.post('/:id/team-memory-candidates/:candidateId/reject', requireRole('admin', 'design_leader'), async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    const candidateId = validateInput(uuidSchema.safeParse(req.params.candidateId), res);
    if (!projectId || !candidateId) return;

    const result = await query(
      `
      UPDATE team_memory_candidates
      SET status = 'rejected',
        rejected_by = $1,
        rejected_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $2 AND project_id = $3 AND status = 'pending'
      RETURNING *
      `,
      [req.user!.userId, candidateId, projectId]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, error: 'Pending team memory candidate not found' });
    }

    await createMemoryEvent({
      sourceType: 'team_candidate',
      sourceId: candidateId,
      projectId,
      eventType: 'candidate_rejected',
      actorId: req.user!.userId,
      payload: { title: result.rows[0].title },
    });

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Reject team memory candidate error:', err);
    res.status(500).json({ success: false, error: 'Failed to reject team memory candidate' });
  }
});

router.post('/:id/retrospectives', requireRole('admin', 'design_leader', 'designer'), async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;
    const projectResult = await query(`SELECT id, name FROM design_projects WHERE id = $1`, [projectId]);
    const project = projectResult.rows[0];
    if (!project) return res.status(404).json({ success: false, error: 'Project not found' });

    const memories = await query(
      `SELECT id, type, title, content, created_at FROM project_memories WHERE project_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [projectId]
    );
    const eventResult = await query(
      `
      SELECT id, source_type, source_id, event_type, payload, created_at
      FROM memory_events
      WHERE project_id = $1
      ORDER BY created_at ASC
      LIMIT 200
      `,
      [projectId]
    );
    const decisions = memories.rows.filter((memory) => memory.type === 'decision');
    const risks = memories.rows.filter((memory) => memory.type === 'risk');
    const reusable = memories.rows.filter((memory) => ['insight', 'recommendation', 'evaluation'].includes(memory.type));
    const suggestions = reusable.map((memory) => memory.content).slice(0, 8);
    const timeline = buildTimelineNarrative(project.name, eventResult.rows, memories.rows);
    const content = [
      `项目「${project.name}」复盘候选。`,
      `设计决策：${decisions.length} 条。`,
      `风险清单：${risks.length} 条。`,
      `可复用经验：${reusable.length} 条。`,
      '',
      timeline.timelineNarrative,
    ].join('\n');

    const result = await query(
      `
      INSERT INTO project_retrospective_candidates
        (project_id, title, content, decisions, risks, reusable_learnings, next_project_suggestions,
         timeline_events, timeline_narrative, memory_evolution_summary, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING *
      `,
      [
        projectId,
        `项目复盘：${project.name}`,
        content,
        JSON.stringify(decisions),
        JSON.stringify(risks),
        JSON.stringify(reusable),
        JSON.stringify(suggestions),
        JSON.stringify(timeline.timelineEvents),
        timeline.timelineNarrative,
        timeline.memoryEvolutionSummary,
        req.user!.userId,
      ]
    );
    await createMemoryEvent({
      sourceType: 'retrospective_candidate',
      sourceId: result.rows[0].id,
      projectId,
      eventType: 'candidate_created',
      actorId: req.user!.userId,
      payload: {
        title: result.rows[0].title,
        decisions: decisions.length,
        risks: risks.length,
        reusableLearnings: reusable.length,
        nextProjectSuggestions: suggestions.length,
      },
    });
    await recordRetrospectiveSourcesBestEffort({
      retrospectiveId: result.rows[0].id,
      projectId,
      memories: [...decisions, ...risks, ...reusable],
      createdBy: req.user!.userId,
    });
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Create project retrospective error:', err);
    res.status(500).json({ success: false, error: 'Failed to create project retrospective' });
  }
});

router.get('/:id/meeting-attention', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;
    if (!canManageProjects(req.user?.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }
    const data = await getProjectMeetingAttention(projectId);
    res.json({ success: true, data });
  } catch (err) {
    console.error('Get project meeting attention error:', err);
    res.status(500).json({ success: false, error: 'Failed to get project meeting attention' });
  }
});

router.get('/:id/meeting-metrics', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;
    if (!canManageProjects(req.user?.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }
    const data = await getProjectMeetingMetrics(projectId);
    res.json({ success: true, data });
  } catch (err) {
    console.error('Get project meeting metrics error:', err);
    res.status(500).json({ success: false, error: 'Failed to get project meeting metrics' });
  }
});

router.get('/:id/retrospectives', async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    if (!projectId) return;
    if (!canManageProjects(req.user?.role)) {
      return res.status(403).json({ success: false, error: 'Insufficient permissions' });
    }
    const result = await query(
      `SELECT * FROM project_retrospective_candidates WHERE project_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [projectId]
    );
    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('List project retrospectives error:', err);
    res.status(500).json({ success: false, error: 'Failed to list project retrospectives' });
  }
});

router.post('/:id/retrospectives/:retrospectiveId/confirm', requireRole('admin', 'design_leader'), async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    const retrospectiveId = validateInput(uuidSchema.safeParse(req.params.retrospectiveId), res);
    if (!projectId || !retrospectiveId) return;

    const result = await query(
      `
      UPDATE project_retrospective_candidates
      SET status = 'confirmed',
        confirmed_by = $1,
        confirmed_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $2 AND project_id = $3 AND status = 'pending'
      RETURNING *
      `,
      [req.user!.userId, retrospectiveId, projectId]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, error: 'Pending retrospective candidate not found' });
    }

    await createMemoryEvent({
      sourceType: 'retrospective_candidate',
      sourceId: retrospectiveId,
      projectId,
      eventType: 'candidate_confirmed',
      actorId: req.user!.userId,
      payload: { title: result.rows[0].title },
    });

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Confirm project retrospective error:', err);
    res.status(500).json({ success: false, error: 'Failed to confirm project retrospective' });
  }
});

router.post('/:id/retrospectives/:retrospectiveId/reject', requireRole('admin', 'design_leader'), async (req, res) => {
  try {
    const projectId = validateInput(uuidSchema.safeParse(req.params.id), res);
    const retrospectiveId = validateInput(uuidSchema.safeParse(req.params.retrospectiveId), res);
    if (!projectId || !retrospectiveId) return;

    const result = await query(
      `
      UPDATE project_retrospective_candidates
      SET status = 'rejected',
        rejected_by = $1,
        rejected_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $2 AND project_id = $3 AND status = 'pending'
      RETURNING *
      `,
      [req.user!.userId, retrospectiveId, projectId]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, error: 'Pending retrospective candidate not found' });
    }

    await createMemoryEvent({
      sourceType: 'retrospective_candidate',
      sourceId: retrospectiveId,
      projectId,
      eventType: 'candidate_rejected',
      actorId: req.user!.userId,
      payload: { title: result.rows[0].title },
    });

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Reject project retrospective error:', err);
    res.status(500).json({ success: false, error: 'Failed to reject project retrospective' });
  }
});

export const designProjectRouter = router;
