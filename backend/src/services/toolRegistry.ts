import { z } from 'zod';
import { config } from '../config';
import { JWTPayload } from '../types';
import { HttpError } from '../utils/httpError';
import { query } from '../utils/db';
import {
  runResearchTool,
  type ResearchToolKind,
} from './researchToolAdapter';
import { memoryEngine } from './memoryEngine';
import {
  getOxygenStatus,
  searchOxygenComments,
  searchOxygenKnowledge,
  searchOxygenProducts,
} from './oxygenConnector';
import {
  getJoyspaceStatus,
  searchJoyspaceDocuments,
  type JoyspaceSearchScope,
} from './joyspaceConnector';
import { createProjectSource } from './projectSourceService';
import { ensureProjectWorkspaceAccess } from './projectAccess';

export {
  confirmToolMemoryCandidateById,
  rejectToolMemoryCandidateById,
  restoreToolMemoryCandidateById,
  updateToolMemoryCandidateById,
} from './toolMemoryCandidateService';

export type ToolRunStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'requires_confirmation'
  | 'cancelled';

export type ToolScope = 'private' | 'project';

export type ToolContext = {
  user: JWTPayload;
  projectId?: string;
  requirementId?: string;
  chatSessionId?: string;
  toolRunId?: string;
};

export type ToolRunResult = {
  status: Extract<ToolRunStatus, 'completed' | 'requires_confirmation'>;
  result: Record<string, unknown>;
};

export type ToolMemoryPolicy = {
  enabled: boolean;
  target: 'personal' | 'project';
  type: 'preference' | 'workflow' | 'decision' | 'risk' | 'insight' | 'recommendation' | 'evaluation';
  title: string;
  extract: (ctx: ToolContext, input: Record<string, unknown>, result: Record<string, unknown>) => string | null;
};

export type ToolDefinition = {
  command: string;
  title: string;
  description: string;
  usage: string;
  placeholder: string;
  aliases?: string[];
  scope: ToolScope;
  requiresInput: boolean;
  confirmationRequired: boolean;
  memoryPolicy?: ToolMemoryPolicy;
  inputSchema: z.ZodTypeAny;
  run: (ctx: ToolContext, input: Record<string, unknown>) => Promise<ToolRunResult>;
  confirm?: (ctx: ToolContext, run: any) => Promise<Record<string, unknown>>;
};

export type ToolRuntimeStatus = {
  command: string;
  title: string;
  status: 'ready' | 'degraded' | 'unavailable';
  message: string;
  dependencies: string[];
};

const textToolInputSchema = z.object({
  text: z.string().trim().max(5000).default(''),
});

const researchToolInputSchema = z.object({
  text: z.string().trim().min(1).max(5000),
  attachments: z.array(z.object({
    url: z.string().trim().min(1).max(2000),
    name: z.string().trim().min(1).max(255),
    mimeType: z.string().trim().min(1).max(100),
    size: z.number().int().min(1).max(10 * 1024 * 1024),
  })).max(8).default([]),
  parameters: z.record(z.unknown()).default({}),
});

const memorySearchInputSchema = z.object({
  text: z.string().trim().min(1).max(500),
});

const oxygenSearchInputSchema = z.object({
  text: z.string().trim().min(1).max(200),
  parameters: z.object({
    limit: z.number().int().min(1).max(30).optional(),
    view: z.string().trim().max(40).optional(),
  }).passthrough().default({}),
});

const joyspaceSearchInputSchema = z.object({
  text: z.string().trim().min(1).max(200),
  parameters: z.object({
    limit: z.number().int().min(1).max(30).optional(),
    scope: z.enum(['auto', 'related', 'all', 'team']).optional(),
    team: z.string().trim().max(120).optional(),
    filter: z.string().trim().max(80).optional(),
  }).passthrough().default({}),
});

const projectContextInputSchema = z.object({
  text: z.string().trim().max(500).default(''),
  parameters: z.object({
    limit: z.number().int().min(1).max(30).optional(),
  }).passthrough().default({}),
});

function serializeTool(definition: ToolDefinition) {
  return {
    command: definition.command,
    title: definition.title,
    description: definition.description,
    usage: definition.usage,
    placeholder: definition.placeholder,
    aliases: definition.aliases || [],
    scope: definition.scope,
    requiresInput: definition.requiresInput,
    confirmationRequired: definition.confirmationRequired,
    memoryPolicy: definition.memoryPolicy ? {
      enabled: definition.memoryPolicy.enabled,
      target: definition.memoryPolicy.target,
      type: definition.memoryPolicy.type,
      title: definition.memoryPolicy.title,
    } : undefined,
  };
}

function parseOxygenSearchText(rawText: string, parameters: Record<string, unknown>) {
  const tokens = rawText.split(/\s+/).filter(Boolean);
  const queryTokens: string[] = [];
  let limit = Number.isFinite(Number(parameters.limit)) ? Number(parameters.limit) : undefined;
  let view = typeof parameters.view === 'string' ? parameters.view.trim() : '';

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--limit' || token === '-n') {
      const value = Number(tokens[index + 1]);
      if (Number.isFinite(value)) limit = value;
      index += 1;
      continue;
    }
    if (token.startsWith('--limit=')) {
      const value = Number(token.slice('--limit='.length));
      if (Number.isFinite(value)) limit = value;
      continue;
    }
    if (token === '--view') {
      view = tokens[index + 1] || view;
      index += 1;
      continue;
    }
    if (token.startsWith('--view=')) {
      view = token.slice('--view='.length) || view;
      continue;
    }
    queryTokens.push(token);
  }

  const intentWords = new Set(['价格', '报价', '多少钱', 'price']);
  const inferredView = queryTokens.some((token) => intentWords.has(token.toLowerCase())) ? 'price' : view;
  const query = queryTokens
    .filter((token) => !intentWords.has(token.toLowerCase()))
    .join(' ')
    .trim() || rawText.trim();

  return {
    query,
    view: inferredView || undefined,
    limit: Math.min(Math.max(Math.trunc(limit || 10), 1), 30),
  };
}

function parseJoyspaceSearchText(rawText: string, parameters: Record<string, unknown>) {
  const tokens = rawText.split(/\s+/).filter(Boolean);
  const queryTokens: string[] = [];
  let limit = Number.isFinite(Number(parameters.limit)) ? Number(parameters.limit) : undefined;
  let scope: JoyspaceSearchScope = parameters.scope === 'related' || parameters.scope === 'all' || parameters.scope === 'team'
    ? parameters.scope
    : 'auto';
  let team = typeof parameters.team === 'string' ? parameters.team.trim() : '';
  let filter = typeof parameters.filter === 'string' ? parameters.filter.trim() : '';

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '--limit' || token === '-n') {
      const value = Number(tokens[index + 1]);
      if (Number.isFinite(value)) limit = value;
      index += 1;
      continue;
    }
    if (token.startsWith('--limit=')) {
      const value = Number(token.slice('--limit='.length));
      if (Number.isFinite(value)) limit = value;
      continue;
    }
    if (token === '--scope') {
      const value = tokens[index + 1];
      if (value === 'auto' || value === 'related' || value === 'all' || value === 'team') scope = value;
      index += 1;
      continue;
    }
    if (token.startsWith('--scope=')) {
      const value = token.slice('--scope='.length);
      if (value === 'auto' || value === 'related' || value === 'all' || value === 'team') scope = value;
      continue;
    }
    if (token === '--team') {
      team = tokens[index + 1] || team;
      index += 1;
      continue;
    }
    if (token.startsWith('--team=')) {
      team = token.slice('--team='.length) || team;
      continue;
    }
    if (token === '--filter') {
      filter = tokens[index + 1] || filter;
      index += 1;
      continue;
    }
    if (token.startsWith('--filter=')) {
      filter = token.slice('--filter='.length) || filter;
      continue;
    }
    queryTokens.push(token);
  }

  return {
    query: queryTokens.join(' ').trim() || rawText.trim(),
    limit: Math.min(Math.max(Math.trunc(limit || 10), 1), 30),
    scope,
    team: team || undefined,
    filter: filter || undefined,
  };
}

function parsePrice(value: unknown) {
  const number = Number(String(value ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(number) ? number : null;
}

function buildOxygenProductOverview(records: Awaited<ReturnType<typeof searchOxygenProducts>>['records']) {
  const prices = records
    .map((record) => parsePrice(record.price))
    .filter((price): price is number => price !== null)
    .sort((a, b) => a - b);
  const selfCount = records.filter((record) => record.isSelf === true).length;
  const shopDistribution = records.reduce<Record<string, number>>((acc, record) => {
    const shop = record.shopName || '未知店铺';
    acc[shop] = (acc[shop] || 0) + 1;
    return acc;
  }, {});

  return {
    total: records.length,
    priceMin: prices[0] ?? null,
    priceMax: prices[prices.length - 1] ?? null,
    primaryPrice: prices.length ? prices[Math.floor(prices.length / 2)] : null,
    selfCount,
    shopDistribution,
    topRecords: records.slice(0, 3),
  };
}

function compactToolText(value?: string | null, max = 220) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}...` : text;
}

function statusLabel(status?: string | null) {
  if (status === 'active') return '进行中';
  if (status === 'paused') return '已暂停';
  if (status === 'archived') return '已归档';
  if (status === 'completed') return '已完成';
  if (status === 'failed') return '失败';
  if (status === 'requires_confirmation') return '待确认';
  if (status === 'running' || status === 'queued') return '运行中';
  return status || '未知';
}

function stageLabel(stage?: string | null) {
  if (stage === 'before_design') return '设计前';
  if (stage === 'designing') return '设计中';
  if (stage === 'after_design') return '设计后';
  return stage || '未设置';
}

async function getProjectContextData(ctx: ToolContext, limit = 10) {
  await ensureProjectWorkspaceAccess(ctx.projectId, ctx.user);
  const safeLimit = Math.min(Math.max(Math.trunc(limit || 10), 1), 30);

  const [projectResult, requirementsResult, sourcesResult, memoriesResult, toolRunsResult, meetingsResult] = await Promise.all([
    query(
      `
      SELECT p.id, p.name, p.description, p.stage, p.status,
        owner.display_name AS owner_name,
        t.name AS team_name
      FROM design_projects p
      LEFT JOIN users owner ON p.owner_id = owner.id
      LEFT JOIN teams t ON p.team_id = t.id
      WHERE p.id = $1
      `,
      [ctx.projectId]
    ),
    query(
      `
      SELECT id, title, status, priority, created_at, updated_at
      FROM requirements
      WHERE design_project_id = $1
        AND deleted_at IS NULL
      ORDER BY updated_at DESC
      LIMIT $2
      `,
      [ctx.projectId, safeLimit]
    ),
    query(
      `
      SELECT id, source_kind, source_title, summary, content, source_url, created_at
      FROM project_sources
      WHERE project_id = $1
        AND status = 'active'
      ORDER BY created_at DESC
      LIMIT $2
      `,
      [ctx.projectId, safeLimit]
    ),
    query(
      `
      SELECT id, type, title, content, created_at
      FROM project_memories
      WHERE project_id = $1
      ORDER BY created_at DESC
      LIMIT $2
      `,
      [ctx.projectId, safeLimit]
    ),
    query(
      `
      SELECT id, command, title, status, result, error, created_at
      FROM tool_runs
      WHERE project_id = $1
      ORDER BY created_at DESC
      LIMIT $2
      `,
      [ctx.projectId, safeLimit]
    ),
    query(
      `
      SELECT m.id, m.title, COALESCE(m.started_at, m.created_at) AS occurred_at
      FROM meeting_goals g
      JOIN meetings m ON m.goal_id = g.id
      WHERE g.project_id = $1
      ORDER BY COALESCE(m.started_at, m.created_at) DESC
      LIMIT $2
      `,
      [ctx.projectId, safeLimit]
    ),
  ]);

  return {
    project: projectResult.rows[0],
    requirements: requirementsResult.rows,
    sources: sourcesResult.rows,
    memories: memoriesResult.rows,
    toolRuns: toolRunsResult.rows,
    meetings: meetingsResult.rows,
  };
}

function buildProjectContextSections(data: Awaited<ReturnType<typeof getProjectContextData>>) {
  const project = data.project;
  return [
    {
      title: '项目概况',
      items: [
        project ? `项目：${project.name}` : '项目：未找到',
        project ? `阶段：${stageLabel(project.stage)}；状态：${statusLabel(project.status)}` : '',
        project?.owner_name ? `负责人：${project.owner_name}` : '',
        project?.team_name ? `团队：${project.team_name}` : '',
        project?.description ? `描述：${compactToolText(project.description, 260)}` : '',
      ].filter(Boolean),
    },
    {
      title: '已关联需求',
      items: data.requirements.length
        ? data.requirements.map((item: any) => `${item.title}（${statusLabel(item.status)}${item.priority ? ` / ${item.priority}` : ''}）`)
        : ['暂无已关联需求。'],
    },
    {
      title: '当前项目资料',
      items: data.sources.length
        ? data.sources.map((item: any) => `[${item.source_kind}] ${item.source_title}${item.summary ? `：${compactToolText(item.summary)}` : ''}`)
        : ['暂无 active 项目资料。'],
    },
    {
      title: '已确认项目记忆',
      items: data.memories.length
        ? data.memories.map((item: any) => `${item.title}（${item.type}）：${compactToolText(item.content)}`)
        : ['暂无已确认项目记忆。'],
    },
    {
      title: '最近工具运行',
      items: data.toolRuns.length
        ? data.toolRuns.map((item: any) => `${item.title} / ${item.command}（${statusLabel(item.status)}）${item.result?.summary ? `：${compactToolText(item.result.summary)}` : ''}`)
        : ['暂无工具运行记录。'],
    },
  ];
}

function buildProjectGapSections(data: Awaited<ReturnType<typeof getProjectContextData>>) {
  const hasRequirements = data.requirements.length > 0;
  const hasSources = data.sources.length > 0;
  const hasMemories = data.memories.length > 0;
  const hasMeetings = data.meetings.length > 0;
  const sourceKinds = new Set(data.sources.map((source: any) => source.source_kind));
  const hasJoyspace = sourceKinds.has('joyspace');
  const hasOxygen = [...sourceKinds].some((kind) => String(kind).startsWith('oxygen_'));

  return [
    {
      title: '当前证据不足',
      items: [
        hasRequirements ? '' : '还没有关联需求，项目目标、范围和验收标准缺少正式输入。',
        hasSources ? '' : '还没有 active 项目资料，AI 无法基于证据做项目级判断。',
        hasJoyspace ? '' : '缺少 JoySpace / 内部文档来源，历史方案、规范和内部共识不足。',
        hasOxygen ? '' : '缺少 Oxygen 来源，商品、竞品、评论或知识库证据不足。',
        hasMeetings ? '' : '缺少会议记录，决策过程和共识来源不足。',
        hasMemories ? '' : '缺少已确认项目记忆，长期经验尚未沉淀。',
      ].filter(Boolean),
    },
    {
      title: '已有证据',
      items: [
        `需求：${data.requirements.length} 条`,
        `项目资料：${data.sources.length} 条`,
        `项目记忆：${data.memories.length} 条`,
        `会议：${data.meetings.length} 条`,
        `工具运行：${data.toolRuns.length} 条`,
      ],
    },
    {
      title: '建议补齐',
      items: [
        hasRequirements ? '检查需求是否已经覆盖目标用户、业务指标和交付边界。' : '先关联或创建需求，明确项目目标、用户对象和验收口径。',
        hasJoyspace ? '继续归档有效 JoySpace 资料，归档噪音资料。' : '用 $joyspace.search 搜索 PRD、历史方案、规范或相关周报。',
        hasOxygen ? '将有效 Oxygen 搜索结果确认成项目记忆或保留为项目资料。' : '用 $oxygen.search / $oxygen.kb / $oxygen.comments 补齐外部商品、内部知识和反馈证据。',
        hasMeetings ? '把关键会议结论生成候选记忆，确认后进入项目记忆。' : '如已有会议或群聊记录，导入并生成总结。',
      ],
    },
  ];
}

async function searchProjectMemories(ctx: ToolContext, input: Record<string, unknown>) {
  await ensureProjectWorkspaceAccess(ctx.projectId, ctx.user);
  const text = String(input.text || '').trim();
  const result = await query(
    `
    SELECT id, type, title, content, created_at
    FROM project_memories
    WHERE project_id = $1
      AND (
        title ILIKE $2
        OR content ILIKE $2
        OR type ILIKE $2
      )
    ORDER BY created_at DESC
    LIMIT 10
    `,
    [ctx.projectId, `%${text}%`]
  );

  return {
    status: 'completed' as const,
    result: {
      summary: result.rows.length > 0
        ? `找到 ${result.rows.length} 条项目记忆。`
        : '没有找到匹配的项目记忆。',
      memories: result.rows,
    },
  };
}

async function proposeProjectMemory(ctx: ToolContext, input: Record<string, unknown>) {
  await ensureProjectWorkspaceAccess(ctx.projectId, ctx.user);
  const content = String(input.text || '').trim();
  if (!content) throw new HttpError(400, 'Memory content is required');

  return {
    status: 'requires_confirmation' as const,
    result: {
      summary: '已生成候选项目记忆，确认后才会写入共享项目记忆。',
      candidate: {
        type: 'decision',
        title: '项目经验',
        content,
      },
    },
  };
}

async function confirmProposedProjectMemory(ctx: ToolContext, run: any) {
  await ensureProjectWorkspaceAccess(run.project_id || ctx.projectId, ctx.user);
  const candidate = run.result?.candidate;
  const content = String(candidate?.content || '').trim();
  if (!content) throw new HttpError(409, 'Tool run has no memory candidate');

  const memoryResult = await query(
    `
    INSERT INTO project_memories
      (project_id, requirement_id, type, title, content, source_candidate_id, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    RETURNING *
    `,
    [
      run.project_id || null,
      run.requirement_id || null,
      candidate.type || 'decision',
      candidate.title || '项目经验',
      content,
      run.id,
      ctx.user.userId,
    ]
  );

  return {
    ...run.result,
    summary: '候选项目记忆已确认并写入共享项目记忆。',
    memory: memoryResult.rows[0],
  };
}

async function runResearchToolCommand(kind: ResearchToolKind, ctx: ToolContext, input: Record<string, unknown>) {
  await ensureProjectWorkspaceAccess(ctx.projectId, ctx.user);
  const result = await runResearchTool(kind, ctx, input);

  return {
    status: 'completed' as const,
    result: {
      ...result,
      memoryCandidateCount: result.memoryCandidates.length,
    },
  };
}

async function getSystemInfo(ctx: ToolContext) {
  const projectResult = ctx.projectId
    ? await query(
      `
      SELECT p.id, p.name, p.stage, p.status,
        COUNT(DISTINCT r.id)::int AS requirement_count
      FROM design_projects p
      LEFT JOIN requirements r ON r.design_project_id = p.id AND r.deleted_at IS NULL
      WHERE p.id = $1
      GROUP BY p.id
      `,
      [ctx.projectId]
    )
    : { rows: [] };

  return {
    status: 'completed' as const,
    result: {
      summary: '当前项目助手配置已返回。',
      model: {
        provider: config.ai.defaultProvider,
        openaiModel: config.ai.openai.model,
        jdcloudModel: config.ai.jdcloud.model,
      },
      project: projectResult.rows[0] || null,
      tools: tools.map((tool) => ({
        command: tool.command,
        title: tool.title,
        status: 'ready',
      })),
    },
  };
}

async function runProjectContextTool(ctx: ToolContext, input: Record<string, unknown>) {
  const parameters = input.parameters && typeof input.parameters === 'object'
    ? input.parameters as Record<string, unknown>
    : {};
  const data = await getProjectContextData(ctx, Number(parameters.limit) || 10);
  const sections = buildProjectContextSections(data);
  const projectName = data.project?.name || '当前项目';

  return {
    status: 'completed' as const,
    result: {
      summary: `已读取「${projectName}」的项目概况、需求、active 项目资料、已确认记忆和最近工具运行。`,
      mode: 'explicit_project_context',
      sections,
      counts: {
        requirements: data.requirements.length,
        sources: data.sources.length,
        memories: data.memories.length,
        meetings: data.meetings.length,
        toolRuns: data.toolRuns.length,
      },
    },
  };
}

async function runProjectSourcesTool(ctx: ToolContext, input: Record<string, unknown>) {
  const parameters = input.parameters && typeof input.parameters === 'object'
    ? input.parameters as Record<string, unknown>
    : {};
  const data = await getProjectContextData(ctx, Number(parameters.limit) || 15);
  const grouped = data.sources.reduce<Record<string, any[]>>((acc, source: any) => {
    const kind = source.source_kind || 'unknown';
    acc[kind] = acc[kind] || [];
    acc[kind].push(source);
    return acc;
  }, {});
  const sections = Object.entries(grouped).map(([kind, items]) => ({
    title: `${kind} 来源`,
    items: items.map((item: any) => `${item.source_title}${item.summary ? `：${compactToolText(item.summary)}` : ''}`),
  }));

  return {
    status: 'completed' as const,
    result: {
      summary: data.sources.length
        ? `当前项目有 ${data.sources.length} 条 active 项目资料。`
        : '当前项目还没有 active 项目资料。',
      mode: 'explicit_project_sources',
      sections: sections.length ? sections : [{ title: '项目资料', items: ['暂无 active 项目资料。'] }],
      sources: data.sources.map((source: any) => ({
        id: source.id,
        kind: source.source_kind,
        title: source.source_title,
        summary: source.summary || null,
        url: source.source_url || null,
        createdAt: source.created_at,
      })),
    },
  };
}

async function runProjectGapsTool(ctx: ToolContext, input: Record<string, unknown>) {
  const parameters = input.parameters && typeof input.parameters === 'object'
    ? input.parameters as Record<string, unknown>
    : {};
  const data = await getProjectContextData(ctx, Number(parameters.limit) || 15);
  const sections = buildProjectGapSections(data);
  const gapCount = sections[0]?.items?.length || 0;

  return {
    status: 'completed' as const,
    result: {
      summary: gapCount > 0
        ? `发现 ${gapCount} 类证据缺口，需要先补齐再做项目级判断。`
        : '当前项目的基础证据比较完整，可以进入下一步分析或方案推进。',
      mode: 'explicit_project_gaps',
      sections,
      counts: {
        requirements: data.requirements.length,
        sources: data.sources.length,
        memories: data.memories.length,
        meetings: data.meetings.length,
        toolRuns: data.toolRuns.length,
      },
    },
  };
}

async function runProjectNextTool(ctx: ToolContext, input: Record<string, unknown>) {
  const parameters = input.parameters && typeof input.parameters === 'object'
    ? input.parameters as Record<string, unknown>
    : {};
  const data = await getProjectContextData(ctx, Number(parameters.limit) || 15);
  const gapSections = buildProjectGapSections(data);
  const gapItems = gapSections[0]?.items || [];
  const sourceKinds = new Set(data.sources.map((source: any) => source.source_kind));
  const nextItems = [
    data.requirements.length === 0 ? '先创建或关联需求，明确项目目标、用户对象和验收标准。' : '',
    sourceKinds.has('joyspace') ? '' : '调用 $joyspace.search 补齐内部文档、历史方案和规范来源。',
    [...sourceKinds].some((kind) => String(kind).startsWith('oxygen_')) ? '' : '调用 $oxygen.search / $oxygen.kb / $oxygen.comments 补齐商品、竞品、知识库或反馈证据。',
    data.memories.length === 0 ? '从有效资料或会议结论中生成候选记忆，并由用户确认写入项目记忆。' : '',
    gapItems.length === 0 ? '基于已有资料进入方案梳理、风险评估或设计策略讨论。' : '归档无效资料，保留可作为证据的 active 项目资料。',
  ].filter(Boolean);

  return {
    status: 'completed' as const,
    result: {
      summary: nextItems.length
        ? `基于当前证据，建议优先执行 ${nextItems.length} 个动作。`
        : '当前没有明确的下一步建议。',
      mode: 'explicit_project_next',
      sections: [
        {
          title: '下一步建议',
          items: nextItems,
        },
        {
          title: '判断依据',
          items: [
            `需求 ${data.requirements.length} 条`,
            `active 项目资料 ${data.sources.length} 条`,
            `已确认项目记忆 ${data.memories.length} 条`,
            `会议 ${data.meetings.length} 条`,
            `工具运行 ${data.toolRuns.length} 条`,
          ],
        },
      ],
    },
  };
}

async function runOxygenProductSearch(ctx: ToolContext, input: Record<string, unknown>) {
  await ensureProjectWorkspaceAccess(ctx.projectId, ctx.user);
  const text = String(input.text || '').trim();
  const parameters = input.parameters && typeof input.parameters === 'object'
    ? input.parameters as Record<string, unknown>
    : {};
  const searchInput = parseOxygenSearchText(text, parameters);
  const result = await searchOxygenProducts({ query: searchInput.query, limit: searchInput.limit });
  const overview = buildOxygenProductOverview(result.records);

  const topRecords = result.records.slice(0, 5);
  const memoryContent = topRecords.length > 0
    ? [
      `Oxygen 商品/竞品搜索「${searchInput.query}」返回 ${result.records.length} 条结果，可作为当前项目竞品和市场参考。`,
      ...topRecords.map((record, index) => `${index + 1}. ${record.title}${record.brand ? ` / 品牌：${record.brand}` : ''}${record.price ? ` / 价格：${record.price}` : ''}${record.shopName ? ` / 店铺：${record.shopName}` : ''}`),
    ].join('\n')
    : '';

  const source = ctx.projectId
    ? await createProjectSource({
      projectId: ctx.projectId,
      requirementId: ctx.requirementId || null,
      toolRunId: ctx.toolRunId || null,
      sourceKind: 'oxygen_metasearch',
      sourceTitle: `Oxygen 商品搜索：${searchInput.query}`,
      summary: result.summary,
      content: memoryContent || result.summary,
      payload: {
        query: result.query,
        source: result.source,
        view: searchInput.view,
        overview,
        records: result.records,
        raw: result.raw,
      },
      createdBy: ctx.user.userId,
    })
    : null;

  return {
    status: 'completed' as const,
    result: {
      summary: result.summary,
      query: result.query,
      source: result.source,
      view: searchInput.view || null,
      overview,
      records: result.records,
      raw: result.raw,
      projectSourceId: source?.id || null,
      memoryCandidates: memoryContent ? [{
        target: 'project',
        type: 'insight',
        title: `Oxygen 商品搜索：${searchInput.query}`,
        content: memoryContent,
        confidence: 0.76,
      }] : [],
    },
  };
}

async function runOxygenKnowledgeSearch(ctx: ToolContext, input: Record<string, unknown>) {
  await ensureProjectWorkspaceAccess(ctx.projectId, ctx.user);
  const text = String(input.text || '').trim();
  const parameters = input.parameters && typeof input.parameters === 'object'
    ? input.parameters as Record<string, unknown>
    : {};
  const limit = Number.isFinite(Number(parameters.limit)) ? Number(parameters.limit) : 10;
  const result = await searchOxygenKnowledge({ query: text, limit });
  const lines = result.records.slice(0, 5).map((record, index) => {
    const title = record.title || record.name || record.question || record.fileName || record.value || `资料 ${index + 1}`;
    const content = record.content || record.answer || record.summary || record.text || '';
    return `${index + 1}. ${String(title)}${content ? `：${String(content).slice(0, 180)}` : ''}`;
  });
  const memoryContent = lines.length > 0
    ? [`Oxygen 知识库检索「${text}」返回 ${result.records.length} 条资料，可作为当前项目内部资料来源。`, ...lines].join('\n')
    : '';
  const source = ctx.projectId
    ? await createProjectSource({
      projectId: ctx.projectId,
      requirementId: ctx.requirementId || null,
      toolRunId: ctx.toolRunId || null,
      sourceKind: 'oxygen_kb',
      sourceTitle: `Oxygen 知识库检索：${text}`,
      summary: result.summary,
      content: memoryContent || result.summary,
      payload: {
        query: result.query,
        source: result.source,
        records: result.records,
        raw: result.raw,
      },
      createdBy: ctx.user.userId,
    })
    : null;

  return {
    status: 'completed' as const,
    result: {
      summary: result.summary,
      query: result.query,
      source: result.source,
      records: result.records,
      raw: result.raw,
      projectSourceId: source?.id || null,
      memoryCandidates: memoryContent ? [{
        target: 'project',
        type: 'insight',
        title: `Oxygen 知识库：${text}`,
        content: memoryContent,
        confidence: 0.74,
      }] : [],
    },
  };
}

async function runOxygenCommentSearch(ctx: ToolContext, input: Record<string, unknown>) {
  await ensureProjectWorkspaceAccess(ctx.projectId, ctx.user);
  const text = String(input.text || '').trim();
  const parameters = input.parameters && typeof input.parameters === 'object'
    ? input.parameters as Record<string, unknown>
    : {};
  const limit = Number.isFinite(Number(parameters.limit)) ? Number(parameters.limit) : 20;
  const result = await searchOxygenComments({ query: text, limit });
  const lines = result.records.slice(0, 8).map((record, index) => {
    const content = record.content || record.commentContent || record.comment || record.text || record.value || '';
    const sku = record.skuId || record.sku_id || record.skuName || record.sku_name || '';
    return `${index + 1}. ${sku ? `SKU/商品：${String(sku)}；` : ''}${String(content).slice(0, 220)}`;
  });
  const memoryContent = lines.length > 0
    ? [`Oxygen 评论查询「${text}」返回 ${result.records.length} 条用户反馈，可用于当前项目用户痛点和舆情判断。`, ...lines].join('\n')
    : '';
  const source = ctx.projectId
    ? await createProjectSource({
      projectId: ctx.projectId,
      requirementId: ctx.requirementId || null,
      toolRunId: ctx.toolRunId || null,
      sourceKind: 'oxygen_comment',
      sourceTitle: `Oxygen 评论查询：${text}`,
      summary: result.summary,
      content: memoryContent || result.summary,
      payload: {
        query: result.query,
        source: result.source,
        records: result.records,
        raw: result.raw,
      },
      createdBy: ctx.user.userId,
    })
    : null;

  return {
    status: 'completed' as const,
    result: {
      summary: result.summary,
      query: result.query,
      source: result.source,
      records: result.records,
      raw: result.raw,
      projectSourceId: source?.id || null,
      memoryCandidates: memoryContent ? [{
        target: 'project',
        type: 'insight',
        title: `Oxygen 用户反馈：${text}`,
        content: memoryContent,
        confidence: 0.72,
      }] : [],
    },
  };
}

async function runJoyspaceSearch(ctx: ToolContext, input: Record<string, unknown>) {
  await ensureProjectWorkspaceAccess(ctx.projectId, ctx.user);
  const text = String(input.text || '').trim();
  const parameters = input.parameters && typeof input.parameters === 'object'
    ? input.parameters as Record<string, unknown>
    : {};
  const searchInput = parseJoyspaceSearchText(text, parameters);
  const result = await searchJoyspaceDocuments(searchInput);
  const lines = result.records.slice(0, 8).map((record, index) => {
    const author = record.author || record.erp || '';
    const preview = record.preview ? `：${record.preview.slice(0, 180)}` : '';
    return `${index + 1}. ${record.title}${author ? ` / ${author}` : ''}${preview}${record.url ? `\n   ${record.url}` : ''}`;
  });
  const memoryContent = lines.length > 0
    ? [
      `JoySpace 文档搜索「${searchInput.query}」返回 ${result.records.length} 条资料，可作为当前项目的内部文档、历史方案或规范来源。`,
      ...lines,
    ].join('\n')
    : '';
  const source = ctx.projectId
    ? await createProjectSource({
      projectId: ctx.projectId,
      requirementId: ctx.requirementId || null,
      toolRunId: ctx.toolRunId || null,
      sourceKind: 'joyspace',
      sourceTitle: `JoySpace 文档搜索：${searchInput.query}`,
      summary: result.summary,
      content: memoryContent || result.summary,
      sourceUrl: result.records[0]?.url || null,
      payload: {
        query: result.query,
        source: result.source,
        scope: searchInput.scope,
        team: searchInput.team || null,
        filter: searchInput.filter || null,
        records: result.records,
        raw: result.raw,
      },
      createdBy: ctx.user.userId,
    })
    : null;

  return {
    status: 'completed' as const,
    result: {
      summary: result.summary,
      query: result.query,
      source: result.source,
      scope: searchInput.scope,
      team: searchInput.team || null,
      filter: searchInput.filter || null,
      records: result.records,
      raw: result.raw,
      projectSourceId: source?.id || null,
      memoryCandidates: memoryContent ? [{
        target: 'project',
        type: 'insight',
        title: `JoySpace 文档：${searchInput.query}`,
        content: memoryContent,
        confidence: 0.75,
      }] : [],
    },
  };
}

const tools: ToolDefinition[] = [
  {
    command: '$memory.search',
    title: '查询记忆/经验',
    description: '检索当前项目已确认的共享记忆。',
    usage: '$memory.search 搜索链路体验优化的历史经验',
    placeholder: '输入要查询的项目、经验或关键词',
    aliases: ['$memory', '$search.memory'],
    scope: 'project',
    requiresInput: true,
    confirmationRequired: false,
    inputSchema: memorySearchInputSchema,
    run: searchProjectMemories,
  },
  {
    command: '$memory.propose',
    title: '创建候选项目记忆',
    description: '把可复用结论提炼为候选记忆，等待确认。',
    usage: '$memory.propose 首屏效率优先适用于转化目标项目',
    placeholder: '输入要沉淀的经验或方法论',
    aliases: ['$memory.save', '$knowledge.propose'],
    scope: 'project',
    requiresInput: true,
    confirmationRequired: true,
    inputSchema: textToolInputSchema,
    run: proposeProjectMemory,
    confirm: confirmProposedProjectMemory,
  },
  {
    command: '$system.info',
    title: '查询系统/模型配置',
    description: '查看当前项目助手使用的模型和工具状态。',
    usage: '$system.info',
    placeholder: '无需额外输入',
    aliases: ['$model', '$system'],
    scope: 'private',
    requiresInput: false,
    confirmationRequired: false,
    memoryPolicy: {
      enabled: true,
      target: 'personal',
      type: 'workflow',
      title: '系统工具使用记录',
      extract: (_ctx, _input, result) => {
        const tools = Array.isArray(result.tools) ? result.tools.length : 0;
        return `用户查看过当前项目助手的模型与工具配置，当前返回了 ${tools} 个工具状态。`;
      },
    },
    inputSchema: textToolInputSchema,
    run: getSystemInfo,
  },
  {
    command: '$project.context',
    title: '读取项目上下文',
    description: '显式读取项目概况、需求、资料、记忆和工具运行。',
    usage: '$project.context',
    placeholder: '可留空，或输入关注点',
    aliases: ['$project', '$项目上下文'],
    scope: 'project',
    requiresInput: false,
    confirmationRequired: false,
    inputSchema: projectContextInputSchema,
    run: runProjectContextTool,
  },
  {
    command: '$project.sources',
    title: '汇总项目资料',
    description: '显式汇总当前 active 项目资料，不读取归档资料。',
    usage: '$project.sources',
    placeholder: '可留空，或输入要关注的资料方向',
    aliases: ['$sources', '$项目资料'],
    scope: 'project',
    requiresInput: false,
    confirmationRequired: false,
    inputSchema: projectContextInputSchema,
    run: runProjectSourcesTool,
  },
  {
    command: '$project.gaps',
    title: '分析证据缺口',
    description: '检查需求、资料、会议和记忆是否足够支撑后续设计。',
    usage: '$project.gaps',
    placeholder: '可留空，或输入要检查的证据方向',
    aliases: ['$gaps', '$证据缺口'],
    scope: 'project',
    requiresInput: false,
    confirmationRequired: false,
    inputSchema: projectContextInputSchema,
    run: runProjectGapsTool,
  },
  {
    command: '$project.next',
    title: '推荐下一步',
    description: '基于当前证据状态给出下一步项目推进动作。',
    usage: '$project.next',
    placeholder: '可留空，或输入当前卡点',
    aliases: ['$next', '$下一步'],
    scope: 'project',
    requiresInput: false,
    confirmationRequired: false,
    inputSchema: projectContextInputSchema,
    run: runProjectNextTool,
  },
  {
    command: '$oxygen.search',
    title: 'Oxygen 商品/竞品搜索',
    description: '通过 oxygen-metasearch 查询真实商品、SKU 和竞品线索。',
    usage: '$oxygen.search 搜索要分析的商品、品类或竞品关键词',
    placeholder: '输入商品、品类、SKU 或竞品关键词',
    aliases: ['$oxygen', '$product.search', '$competitor.search', '$商品搜索', '$竞品搜索'],
    scope: 'project',
    requiresInput: true,
    confirmationRequired: false,
    inputSchema: oxygenSearchInputSchema,
    run: runOxygenProductSearch,
  },
  {
    command: '$oxygen.kb',
    title: 'Oxygen 知识库检索',
    description: '通过 o2-kb 查询内部知识库、历史资料和规范。',
    usage: '$oxygen.kb 搜索内部知识库关键词',
    placeholder: '输入要检索的内部资料、规范或历史案例关键词',
    aliases: ['$kb.search', '$knowledge.search', '$知识库'],
    scope: 'project',
    requiresInput: true,
    confirmationRequired: false,
    inputSchema: oxygenSearchInputSchema,
    run: runOxygenKnowledgeSearch,
  },
  {
    command: '$oxygen.comments',
    title: 'Oxygen 评论/反馈查询',
    description: '通过 oxygen-comment 查询商品评论和用户反馈。',
    usage: '$oxygen.comments 输入商品名或 SKU',
    placeholder: '输入商品名、SKU 或反馈关键词',
    aliases: ['$comments.search', '$feedback.search', '$评论查询', '$用户反馈'],
    scope: 'project',
    requiresInput: true,
    confirmationRequired: false,
    inputSchema: oxygenSearchInputSchema,
    run: runOxygenCommentSearch,
  },
  {
    command: '$joyspace.search',
    title: 'JoySpace 文档搜索',
    description: '通过 Oxygen WebCLI 查询 JoySpace 文档、历史方案和内部资料。',
    usage: '$joyspace.search 搜索文档关键词 --limit 10 --scope auto',
    placeholder: '输入要检索的 JoySpace 文档关键词',
    aliases: ['$joyspace', '$doc.search', '$docs.search', '$文档搜索', '$资料搜索'],
    scope: 'project',
    requiresInput: true,
    confirmationRequired: false,
    inputSchema: joyspaceSearchInputSchema,
    run: runJoyspaceSearch,
  },
  {
    command: '$research.persona',
    title: '模拟用户',
    description: '模拟目标用户对当前项目或方案的反馈。',
    usage: '$research.persona 描述要评估的设计方案、目标用户或问题',
    placeholder: '描述要让模拟用户评审的方案、页面或问题',
    aliases: ['$persona', '$模拟用户'],
    scope: 'project',
    requiresInput: true,
    confirmationRequired: false,
    inputSchema: researchToolInputSchema,
    run: (ctx, input) => runResearchToolCommand('persona', ctx, input),
  },
  {
    command: '$research.aesthetic',
    title: '美学量化',
    description: '从视觉层级、注意力、对比和信息密度角度评估设计风险。',
    usage: '$research.aesthetic 描述要量化评估的设计稿或视觉问题',
    placeholder: '描述要量化分析的设计稿、首屏、ROI 或视觉问题',
    aliases: ['$aesthetic', '$美学量化'],
    scope: 'project',
    requiresInput: true,
    confirmationRequired: false,
    inputSchema: researchToolInputSchema,
    run: (ctx, input) => runResearchToolCommand('aesthetic', ctx, input),
  },
  {
    command: '$research.vision',
    title: '视觉评审',
    description: '从视觉专家视角评估层级、可读性和行动点。',
    usage: '$research.vision 描述要评审的视觉方案或页面',
    placeholder: '描述要视觉评审的页面、方案、风险或目标',
    aliases: ['$vision', '$视觉评审'],
    scope: 'project',
    requiresInput: true,
    confirmationRequired: false,
    inputSchema: researchToolInputSchema,
    run: (ctx, input) => runResearchToolCommand('vision', ctx, input),
  },
  {
    command: '$research.experience',
    title: '体验模型评估',
    description: '用体验模型框架评估认知负担、任务路径和决策摩擦。',
    usage: '$research.experience 描述要评估的体验链路或方案',
    placeholder: '描述要用体验模型评估的链路、场景或方案',
    aliases: ['$experience', '$体验模型'],
    scope: 'project',
    requiresInput: true,
    confirmationRequired: false,
    inputSchema: researchToolInputSchema,
    run: (ctx, input) => runResearchToolCommand('experience', ctx, input),
  },
];

const toolByCommand = new Map<string, ToolDefinition>();
for (const tool of tools) {
  toolByCommand.set(tool.command, tool);
  for (const alias of tool.aliases || []) {
    toolByCommand.set(alias, tool);
  }
}

export function listTools() {
  return tools.map(serializeTool);
}

export function findTool(command: string) {
  return toolByCommand.get(command);
}

function statusForTool(
  tool: ToolDefinition,
  checks: {
    oxygen: Awaited<ReturnType<typeof getOxygenStatus>> | null;
    joyspace: Awaited<ReturnType<typeof getJoyspaceStatus>> | null | undefined;
  }
): ToolRuntimeStatus {
  const base = {
    command: tool.command,
    title: tool.title,
  };

  if (tool.command === '$oxygen.search') {
    const ready = Boolean(checks.oxygen?.o2Available || checks.oxygen?.metasearchAvailable);
    return {
      ...base,
      status: ready ? 'ready' : 'unavailable',
      message: ready
        ? 'Oxygen 商品搜索可用。'
        : '未检测到 o2 或 oxygen-metasearch，商品搜索不可用。',
      dependencies: ['o2 metasearch', 'oxygen-metasearch'],
    };
  }

  if (tool.command === '$oxygen.kb') {
    const ready = Boolean(checks.oxygen?.knowledgeBaseAvailable);
    return {
      ...base,
      status: ready ? 'ready' : 'unavailable',
      message: ready
        ? 'Oxygen 知识库检索可用。'
        : '未检测到 o2-kb，知识库检索不可用。',
      dependencies: ['o2-kb'],
    };
  }

  if (tool.command === '$oxygen.comments') {
    const ready = Boolean(checks.oxygen?.commentAvailable);
    return {
      ...base,
      status: ready ? 'ready' : 'unavailable',
      message: ready
        ? 'Oxygen 评论查询可用。'
        : '未检测到 oxygen-comment，评论查询不可用。',
      dependencies: ['oxygen-comment'],
    };
  }

  if (tool.command === '$joyspace.search') {
    if (checks.joyspace === undefined) {
      return {
        ...base,
        status: 'degraded',
        message: 'JoySpace 状态未自动检查，避免唤起 webcli / Browser Bridge；运行 JoySpace 搜索或手动检查连接时再检测。',
        dependencies: ['o2', 'webcli', 'Browser Bridge'],
      };
    }

    const ready = Boolean(checks.joyspace?.ready);
    return {
      ...base,
      status: ready ? 'ready' : 'unavailable',
      message: ready
        ? 'JoySpace 文档搜索可用。'
        : 'JoySpace 搜索需要 o2、webcli、Browser Bridge 扩展和 JoySpace 登录状态。',
      dependencies: ['o2', 'webcli', 'Browser Bridge'],
    };
  }

  if (tool.command.startsWith('$research.')) {
    const hasExternalService = Boolean(config.researchTools.baseUrl);
    return {
      ...base,
      status: hasExternalService ? 'ready' : 'degraded',
      message: hasExternalService
        ? '外部研究服务已配置，可进行完整分析。'
        : '未配置 RESEARCH_TOOLS_BASE_URL，将使用本地降级分析；图片只会作为附件保存。',
      dependencies: ['RESEARCH_TOOLS_BASE_URL'],
    };
  }

  return {
    ...base,
    status: 'ready',
    message: 'DesignOS 内置工具可用。',
    dependencies: [],
  };
}

export async function listToolRuntimeStatuses(options: { checkJoyspace?: boolean } = {}) {
  const oxygen = await getOxygenStatus().catch(() => null);
  const joyspace = options.checkJoyspace
    ? await getJoyspaceStatus().catch(() => null)
    : undefined;

  return {
    generatedAt: new Date().toISOString(),
    tools: tools.map((tool) => statusForTool(tool, { oxygen, joyspace })),
    dependencies: {
      oxygen,
      joyspace,
      researchTools: {
        ready: Boolean(config.researchTools.baseUrl),
        baseUrlConfigured: Boolean(config.researchTools.baseUrl),
        timeoutMs: config.researchTools.timeoutMs,
      },
    },
  };
}
