import { JWTPayload } from '../types';
import { query, transaction } from '../utils/db';
import { HttpError } from '../utils/httpError';
import { buildMemoryContextPrompt } from './memoryRetriever';
import { memoryEngine } from './memoryEngine';
import { canUseProjectWorkspace, ensureProjectWorkspaceAccess } from './projectAccess';
import { confirmToolRunMemoryCandidate, saveToolMemoryCandidates } from './toolMemoryCandidateService';
import {
  findTool,
  type ToolContext,
  type ToolDefinition,
  type ToolRunStatus,
} from './toolRegistry';

export type CreateToolRunInput = {
  command: string;
  text?: string;
  attachments?: Array<{
    url: string;
    name: string;
    mimeType: string;
    size: number;
  }>;
  parameters?: Record<string, unknown>;
  projectId?: string;
  requirementId?: string;
  chatSessionId?: string;
};

function formatToolRunChatContent(title: string, status: ToolRunStatus, result?: Record<string, unknown>, error?: string | null) {
  if (status === 'running' || status === 'queued') {
    return `**${title}**\n\n正在运行工具，请稍候。结果返回后会自动更新在这里。`;
  }
  if (status === 'failed') {
    return `**${title}**\n\n工具运行失败。\n\n运行失败：${error || '未知错误'}`;
  }
  const sections = Array.isArray(result?.sections) ? result.sections : [];
  const sectionText = sections
    .slice(0, 4)
    .map((section: any) => {
      const items = Array.isArray(section.items) ? section.items.slice(0, 5) : [];
      if (!section.title || items.length === 0) return '';
      return `\n\n### ${section.title}\n${items.map((item: unknown) => `- ${String(item)}`).join('\n')}`;
    })
    .filter(Boolean)
    .join('');
  return `**${title}**\n\n${typeof result?.summary === 'string' && result.summary.trim() ? result.summary : '工具已完成。'}${sectionText}`;
}

async function getOwnedChatSessionForTool(chatSessionId: string | undefined, user: JWTPayload, projectId?: string) {
  if (!chatSessionId) return null;

  const result = await query(
    `
    SELECT *
    FROM chat_sessions
    WHERE id = $1 AND user_id = $2
    `,
    [chatSessionId, user.userId]
  );
  const session = result.rows[0];
  if (!session) throw new HttpError(404, 'Chat session not found');

  const sessionProjectId = session.metadata?.designProjectId;
  if (projectId && sessionProjectId && sessionProjectId !== projectId) {
    throw new HttpError(400, 'Chat session does not belong to this project');
  }

  return session;
}

async function appendToolRunChatMessages(input: {
  chatSessionId?: string;
  command: string;
  text: string;
  runId: string;
  title: string;
}) {
  if (!input.chatSessionId) return;

  await query(
    `
    INSERT INTO chat_messages (session_id, role, content, metadata)
    VALUES
      ($1, 'user', $2, $3),
      ($1, 'assistant', $4, $5)
    `,
    [
      input.chatSessionId,
      `${input.command}${input.text ? ` ${input.text}` : ''}`,
      { toolRunId: input.runId, toolCommand: input.command, toolMessageType: 'request' },
      formatToolRunChatContent(input.title, 'running'),
      { toolRunId: input.runId, toolCommand: input.command, toolMessageType: 'result', toolStatus: 'running' },
    ]
  );
  await query('UPDATE chat_sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = $1', [input.chatSessionId]);
}

async function updateToolRunChatMessage(input: {
  chatSessionId?: string | null;
  runId: string;
  title: string;
  status: ToolRunStatus;
  result?: Record<string, unknown>;
  error?: string | null;
}) {
  if (!input.chatSessionId) return;

  await query(
    `
    UPDATE chat_messages
    SET content = $1,
        metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb
    WHERE session_id = $3
      AND role = 'assistant'
      AND metadata->>'toolRunId' = $4
      AND metadata->>'toolMessageType' = 'result'
    `,
    [
      formatToolRunChatContent(input.title, input.status, input.result, input.error),
      JSON.stringify({ toolStatus: input.status }),
      input.chatSessionId,
      input.runId,
    ]
  );
  await query('UPDATE chat_sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = $1', [input.chatSessionId]);
}

function appendMemoryCandidate(
  tool: ToolDefinition,
  ctx: ToolContext,
  input: Record<string, unknown>,
  result: Record<string, unknown>
) {
  if (!tool.memoryPolicy?.enabled) return result;

  const content = tool.memoryPolicy.extract(ctx, input, result)?.trim();
  if (!content) return result;

  return {
    ...result,
    memoryCandidate: {
      target: tool.memoryPolicy.target,
      type: tool.memoryPolicy.type,
      title: tool.memoryPolicy.title,
      content,
      source: 'tool_result',
    },
  };
}

async function executeToolRun(run: any, tool: ToolDefinition, ctx: ToolContext, parsedInput: Record<string, unknown>) {
  try {
    const runCtx = { ...ctx, toolRunId: run.id };
    const memories = run.project_id
      ? await memoryEngine.searchAndLog({
        projectId: run.project_id,
        text: parsedInput.text ? String(parsedInput.text) : '',
        limit: 6,
        contextType: 'tool',
        contextId: run.id,
        user: runCtx.user,
        reason: `tool:${tool.command}`,
      })
      : [];
    const memoryContext = buildMemoryContextPrompt(memories);
    const toolInput = memoryContext
      ? { ...parsedInput, memoryContext }
      : parsedInput;
    const output = await tool.run(runCtx, toolInput);
    const nextStatus = output.status === 'completed' && tool.memoryPolicy?.enabled ? 'requires_confirmation' : output.status;
    const nextResult = appendMemoryCandidate(tool, ctx, toolInput, output.result);

    await saveToolMemoryCandidates(
      run.id,
      runCtx,
      Array.isArray((output.result as any).memoryCandidates) ? (output.result as any).memoryCandidates : []
    );

    await query(
      `
      UPDATE tool_runs
      SET status = $1, result = $2, error = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = $3
      `,
      [
        nextStatus,
        JSON.stringify(nextResult),
        run.id,
      ]
    );
    await updateToolRunChatMessage({
      chatSessionId: run.chat_session_id,
      runId: run.id,
      title: run.title,
      status: nextStatus,
      result: nextResult,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Tool run failed';
    await query(
      `UPDATE tool_runs SET status = 'failed', error = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [message, run.id]
    );
    await updateToolRunChatMessage({
      chatSessionId: run.chat_session_id,
      runId: run.id,
      title: run.title,
      status: 'failed',
      error: message,
    });
  }

  const completed = await query('SELECT * FROM tool_runs WHERE id = $1', [run.id]);
  return completed.rows[0];
}

function executeToolRunInBackground(run: any, tool: ToolDefinition, ctx: ToolContext, parsedInput: Record<string, unknown>) {
  setImmediate(() => {
    void executeToolRun(run, tool, ctx, parsedInput).catch((err) => {
      console.error('Background tool run failed', err);
    });
  });
}

async function prepareToolRun(input: CreateToolRunInput, user: JWTPayload) {
  const tool = findTool(input.command);
  if (!tool) throw new HttpError(404, 'Tool not found');
  await getOwnedChatSessionForTool(input.chatSessionId, user, input.projectId);

  const parsedInput = tool.inputSchema.parse({
    text: input.text || '',
    attachments: input.attachments || [],
    parameters: input.parameters || {},
  });
  const ctx: ToolContext = {
    user,
    projectId: input.projectId,
    requirementId: input.requirementId,
    chatSessionId: input.chatSessionId,
  };

  const created = await query(
    `
    INSERT INTO tool_runs
      (command, title, status, input, project_id, requirement_id, chat_session_id, created_by)
    VALUES ($1, $2, 'running', $3, $4, $5, $6, $7)
    RETURNING *
    `,
    [
      tool.command,
      tool.title,
      JSON.stringify(parsedInput),
      input.projectId || null,
      input.requirementId || null,
      input.chatSessionId || null,
      user.userId,
    ]
  );
  await appendToolRunChatMessages({
    chatSessionId: input.chatSessionId,
    command: tool.command,
    text: input.text || '',
    runId: created.rows[0].id,
    title: tool.title,
  });

  return {
    run: created.rows[0],
    tool,
    ctx,
    parsedInput,
  };
}

export async function createToolRun(input: CreateToolRunInput, user: JWTPayload) {
  const prepared = await prepareToolRun(input, user);
  executeToolRunInBackground(prepared.run, prepared.tool, prepared.ctx, prepared.parsedInput);
  return prepared.run;
}

export async function createToolRunAndWait(input: CreateToolRunInput, user: JWTPayload) {
  const prepared = await prepareToolRun(input, user);
  return executeToolRun(prepared.run, prepared.tool, prepared.ctx, prepared.parsedInput);
}

export async function getToolRun(runId: string, user: JWTPayload) {
  const run = await getToolRunForUser(runId, user);
  const candidates = await query(
    `
    SELECT *
    FROM tool_memory_candidates
    WHERE tool_run_id = $1
    ORDER BY created_at ASC
    `,
    [runId]
  );
  const projectMemories = await query(
    `
    SELECT pm.*, 'project'::text AS memory_type
    FROM project_memories pm
    JOIN tool_memory_candidates c ON c.id = pm.source_candidate_id
    WHERE c.tool_run_id = $1
    ORDER BY pm.created_at ASC
    `,
    [runId]
  );
  const personalMemories = await query(
    `
    SELECT um.*, 'personal'::text AS memory_type
    FROM user_memories um
    WHERE um.tool_run_id = $1
    ORDER BY um.created_at ASC
    `,
    [runId]
  );

  return {
    ...run,
    memoryCandidates: candidates.rows,
    memories: [...projectMemories.rows, ...personalMemories.rows],
  };
}

export async function listToolRuns(input: {
  projectId?: string;
  status?: ToolRunStatus | 'all';
  q?: string | null;
  limit: number;
}, user: JWTPayload) {
  const q = input.q ? `%${input.q}%` : null;
  const status = input.status || 'all';

  if (input.projectId) {
    if (!canUseProjectWorkspace(user.role)) throw new HttpError(403, 'Insufficient permissions');
    await ensureProjectWorkspaceAccess(input.projectId, user);
    const result = await query(
      `
      SELECT
        r.*,
        COALESCE(candidate_stats.memory_candidate_count, 0) AS memory_candidate_count,
        COALESCE(candidate_stats.pending_memory_candidate_count, 0) AS pending_memory_candidate_count,
        COALESCE(candidate_stats.confirmed_memory_candidate_count, 0) AS confirmed_memory_candidate_count,
        COALESCE(candidate_stats.rejected_memory_candidate_count, 0) AS rejected_memory_candidate_count
      FROM tool_runs r
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*)::int AS memory_candidate_count,
          COUNT(*) FILTER (WHERE c.status = 'pending')::int AS pending_memory_candidate_count,
          COUNT(*) FILTER (WHERE c.status = 'confirmed')::int AS confirmed_memory_candidate_count,
          COUNT(*) FILTER (WHERE c.status = 'rejected')::int AS rejected_memory_candidate_count
        FROM tool_memory_candidates c
        WHERE c.tool_run_id = r.id
      ) candidate_stats ON TRUE
      WHERE r.project_id = $1
        AND ($2::text = 'all' OR r.status = $2)
        AND ($3::text IS NULL OR r.command ILIKE $3 OR r.title ILIKE $3 OR r.input::text ILIKE $3 OR r.result::text ILIKE $3)
      ORDER BY r.created_at DESC
      LIMIT $4
      `,
      [input.projectId, status, q, input.limit]
    );
    return result.rows;
  }

  const result = await query(
    `
    SELECT
      r.*,
      COALESCE(candidate_stats.memory_candidate_count, 0) AS memory_candidate_count,
      COALESCE(candidate_stats.pending_memory_candidate_count, 0) AS pending_memory_candidate_count,
      COALESCE(candidate_stats.confirmed_memory_candidate_count, 0) AS confirmed_memory_candidate_count,
      COALESCE(candidate_stats.rejected_memory_candidate_count, 0) AS rejected_memory_candidate_count
    FROM tool_runs r
    LEFT JOIN LATERAL (
      SELECT
        COUNT(*)::int AS memory_candidate_count,
        COUNT(*) FILTER (WHERE c.status = 'pending')::int AS pending_memory_candidate_count,
        COUNT(*) FILTER (WHERE c.status = 'confirmed')::int AS confirmed_memory_candidate_count,
        COUNT(*) FILTER (WHERE c.status = 'rejected')::int AS rejected_memory_candidate_count
      FROM tool_memory_candidates c
      WHERE c.tool_run_id = r.id
    ) candidate_stats ON TRUE
    WHERE r.created_by = $1
      AND ($2::text = 'all' OR r.status = $2)
      AND ($3::text IS NULL OR r.command ILIKE $3 OR r.title ILIKE $3 OR r.input::text ILIKE $3 OR r.result::text ILIKE $3)
    ORDER BY r.created_at DESC
    LIMIT $4
    `,
    [user.userId, status, q, input.limit]
  );
  return result.rows;
}

async function getToolRunForUser(runId: string, user: JWTPayload) {
  const result = await query('SELECT * FROM tool_runs WHERE id = $1', [runId]);
  const run = result.rows[0];
  if (!run) throw new HttpError(404, 'Tool run not found');
  if (run.created_by === user.userId || user.role === 'admin') {
    return run;
  }
  if (run.project_id && canUseProjectWorkspace(user.role)) {
    await ensureProjectWorkspaceAccess(run.project_id, user);
    return run;
  }
  if (run.created_by !== user.userId) {
    throw new HttpError(403, 'Not authorized');
  }
  return run;
}

export async function confirmToolRun(runId: string, user: JWTPayload) {
  const run = await getToolRunForUser(runId, user);
  if (run.status !== 'requires_confirmation') {
    throw new HttpError(409, 'Tool run does not require confirmation');
  }

  const tool = findTool(run.command);
  const hasGenericMemoryCandidate = Boolean(run.result?.memoryCandidate);
  if (!tool?.confirm && !hasGenericMemoryCandidate) throw new HttpError(409, 'Tool cannot be confirmed');
  const confirm = tool?.confirm || confirmToolRunMemoryCandidate;

  return transaction(async () => {
    const confirmedResult = await confirm({
      user,
      projectId: run.project_id || undefined,
      requirementId: run.requirement_id || undefined,
      chatSessionId: run.chat_session_id || undefined,
    }, run);

    const updated = await query(
      `
      UPDATE tool_runs
      SET status = 'completed',
          result = $1,
          confirmed_by = $2,
          confirmed_at = CURRENT_TIMESTAMP
      WHERE id = $3
      RETURNING *
      `,
      [JSON.stringify(confirmedResult), user.userId, runId]
    );
    return updated.rows[0];
  });
}
