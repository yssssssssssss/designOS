import { JWTPayload } from '../types';
import { query } from '../utils/db';
import { createMemoryEvent } from './memoryEvents';

export type MemoryContextType = 'chat' | 'tool' | 'meeting';

export type RetrievedMemory = {
  memoryType: 'session' | 'project' | 'personal' | 'team';
  id: string;
  projectId?: string | null;
  requirementId?: string | null;
  toolRunId?: string | null;
  meetingId?: string | null;
  type: string;
  title: string;
  content: string;
  createdAt: string;
};

function keywordsFromText(text?: string | null) {
  const words = String(text || '')
    .toLowerCase()
    .split(/[\s,，。；;、:：/\\|()[\]{}"'!?！？<>\-]+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 2)
    .slice(0, 8);
  return Array.from(new Set(words));
}

function buildSearchPatterns(text?: string | null) {
  const words = keywordsFromText(text);
  if (words.length === 0) return [];
  return words.slice(0, 4).map((word) => `%${word}%`);
}

function formatMemoryContext(memories: RetrievedMemory[]) {
  if (memories.length === 0) return '';
  const labelByType: Record<RetrievedMemory['memoryType'], string> = {
    session: '当前会话短期记忆',
    project: '项目记忆',
    personal: '个人记忆',
    team: '团队记忆',
  };
  const priority: Record<RetrievedMemory['memoryType'], number> = {
    session: 0,
    project: 1,
    personal: 2,
    team: 3,
  };
  const sorted = [...memories].sort((a, b) => {
    const typeDelta = priority[a.memoryType] - priority[b.memoryType];
    if (typeDelta !== 0) return typeDelta;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
  const lines = sorted.map((memory, index) => {
    const content = memory.content.length > 360 ? `${memory.content.slice(0, 360)}...` : memory.content;
    return `${index + 1}. [${labelByType[memory.memoryType]}/${memory.type}] ${memory.title}: ${content}`;
  });
  return ['可参考的已确认记忆：', ...lines].join('\n');
}

export function groupRetrievedMemories(memories: RetrievedMemory[]) {
  return {
    session: memories.filter((memory) => memory.memoryType === 'session'),
    project: memories.filter((memory) => memory.memoryType === 'project'),
    personal: memories.filter((memory) => memory.memoryType === 'personal'),
    team: memories.filter((memory) => memory.memoryType === 'team'),
  };
}

export async function retrieveMemories(input: {
  projectId?: string | null;
  userId?: string | null;
  text?: string | null;
  limit?: number;
}) {
  const limit = Math.min(Math.max(input.limit || 6, 1), 12);
  const patterns = buildSearchPatterns(input.text);
  const projectId = input.projectId || null;
  const userId = input.userId || null;

  const [sessionResult, projectResult, personalResult, teamResult] = await Promise.all([
    userId
      ? query(
        `
        SELECT 'session'::text AS memory_type, id, project_id, NULL::uuid AS requirement_id,
          NULL::uuid AS tool_run_id, NULL::uuid AS meeting_id, 'short_term'::text AS type,
          '当前会话摘要'::text AS title, summary AS content, updated_at AS created_at
        FROM chat_session_memories
        WHERE user_id = $1
          AND ($2::text IS NULL OR project_id = $2)
          AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)
          AND summary <> ''
        ORDER BY updated_at DESC
        LIMIT 2
        `,
        [userId, projectId]
      )
      : Promise.resolve({ rows: [] }),
    projectId
      ? query(
        `
        SELECT 'project'::text AS memory_type, id, project_id, requirement_id, NULL::uuid AS tool_run_id,
          meeting_id, type, title, content, created_at
        FROM project_memories
        WHERE project_id = $1
          AND COALESCE(status, 'active') = 'active'
          AND (
            cardinality($2::text[]) = 0
            OR EXISTS (
              SELECT 1 FROM unnest($2::text[]) pattern
              WHERE title ILIKE pattern OR content ILIKE pattern OR type ILIKE pattern
            )
          )
        ORDER BY created_at DESC
        LIMIT $3
        `,
        [projectId, patterns, limit]
      )
      : Promise.resolve({ rows: [] }),
    userId
      ? query(
        `
        SELECT 'personal'::text AS memory_type, id, project_id, requirement_id, tool_run_id,
          NULL::uuid AS meeting_id, type, title, content, created_at
        FROM user_memories
        WHERE user_id = $1
          AND ($2::text IS NULL OR project_id = $2)
          AND COALESCE(status, 'active') = 'active'
          AND (
            cardinality($3::text[]) = 0
            OR EXISTS (
              SELECT 1 FROM unnest($3::text[]) pattern
              WHERE title ILIKE pattern OR content ILIKE pattern OR type ILIKE pattern
            )
          )
        ORDER BY created_at DESC
        LIMIT $4
        `,
        [userId, projectId, patterns, limit]
      )
      : Promise.resolve({ rows: [] }),
    projectId
      ? query(
        `
        SELECT 'team'::text AS memory_type, tm.id, tm.source_project_id AS project_id,
          NULL::uuid AS requirement_id, NULL::uuid AS tool_run_id, NULL::uuid AS meeting_id,
          tm.type, tm.title, tm.content, tm.created_at
        FROM team_memories tm
        LEFT JOIN design_projects dp ON dp.id = $1
        WHERE COALESCE(tm.status, 'active') = 'active'
          AND (
            (dp.team_id IS NOT NULL AND tm.team_id = dp.team_id)
            OR tm.source_project_id = $1::text
          )
          AND (
            cardinality($2::text[]) = 0
            OR EXISTS (
              SELECT 1 FROM unnest($2::text[]) pattern
              WHERE tm.title ILIKE pattern OR tm.content ILIKE pattern OR tm.type ILIKE pattern
            )
          )
        ORDER BY tm.created_at DESC
        LIMIT $3
        `,
        [projectId, patterns, limit]
      )
      : Promise.resolve({ rows: [] }),
  ]);

  const rows = [...sessionResult.rows, ...projectResult.rows, ...personalResult.rows, ...teamResult.rows]
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, limit);

  return rows.map((row: any): RetrievedMemory => ({
    memoryType: row.memory_type,
    id: row.id,
    projectId: row.project_id,
    requirementId: row.requirement_id,
    toolRunId: row.tool_run_id,
    meetingId: row.meeting_id,
    type: row.type,
    title: row.title,
    content: row.content,
    createdAt: row.created_at,
  }));
}

export async function logMemoryUsage(input: {
  memories: RetrievedMemory[];
  projectId?: string | null;
  contextType: MemoryContextType;
  contextId?: string | null;
  user: JWTPayload;
  reason?: string;
}) {
  for (const memory of input.memories) {
    if (memory.memoryType === 'session') continue;
    await query(
      `
      INSERT INTO memory_usage_logs
        (memory_type, memory_id, project_id, user_id, context_type, context_id, reason)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [
        memory.memoryType,
        memory.id,
        input.projectId || memory.projectId || null,
        input.user.userId,
        input.contextType,
        input.contextId || null,
        input.reason || null,
      ]
    );
    await createMemoryEvent({
      sourceType: memory.memoryType === 'personal'
        ? 'user_memory'
        : memory.memoryType === 'team'
          ? 'team_memory'
          : 'project_memory',
      sourceId: memory.id,
      projectId: input.projectId || memory.projectId || null,
      requirementId: memory.requirementId || null,
      meetingId: memory.meetingId || null,
      eventType: 'memory_referenced',
      actorId: input.user.userId,
      payload: {
        contextType: input.contextType,
        contextId: input.contextId || null,
        reason: input.reason || null,
      },
    });
  }
}

export async function retrieveAndLogMemories(input: {
  projectId?: string | null;
  text?: string | null;
  limit?: number;
  contextType: MemoryContextType;
  contextId?: string | null;
  user: JWTPayload;
  reason?: string;
}) {
  const memories = await retrieveMemories({
    projectId: input.projectId,
    userId: input.user.userId,
    text: input.text,
    limit: input.limit,
  });
  await logMemoryUsage({
    memories,
    projectId: input.projectId,
    contextType: input.contextType,
    contextId: input.contextId,
    user: input.user,
    reason: input.reason,
  });
  return memories;
}

export function buildMemoryContextPrompt(memories: RetrievedMemory[]) {
  return formatMemoryContext(memories);
}
