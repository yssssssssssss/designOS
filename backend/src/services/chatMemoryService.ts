import { JWTPayload } from '../types';
import { query, transaction } from '../utils/db';
import { extractChatMemory, type ChatMemoryExtractionItem } from './chatMemoryExtractor';
import { createMemoryEvent } from './memoryEvents';
import { createMemorySourceEvent } from './memorySourceEvents';

function userMemoryType(type: ChatMemoryExtractionItem['type']) {
  if (type === 'decision' || type === 'risk' || type === 'insight' || type === 'workflow') return type;
  return 'preference';
}

function projectMemoryType(type: ChatMemoryExtractionItem['type']) {
  if (type === 'decision' || type === 'risk' || type === 'insight') return type;
  return 'insight';
}

async function hasDuplicateMemory(input: {
  scope: 'personal' | 'project';
  userId: string;
  projectId?: string | null;
  title: string;
  content: string;
}) {
  const table = input.scope === 'personal' ? 'user_memories' : 'project_memories';
  const result = input.scope === 'personal'
    ? await query(
      `
      SELECT 1 FROM ${table}
      WHERE user_id = $1
        AND ($2::text IS NULL OR project_id = $2)
        AND status = 'active'
        AND (LOWER(title) = LOWER($3) OR LOWER(content) = LOWER($4))
      LIMIT 1
      `,
      [input.userId, input.projectId || null, input.title, input.content]
    )
    : await query(
      `
      SELECT 1 FROM ${table}
      WHERE project_id = $1
        AND status = 'active'
        AND (LOWER(title) = LOWER($2) OR LOWER(content) = LOWER($3))
      LIMIT 1
      `,
      [input.projectId || null, input.title, input.content]
    );
  return result.rows.length > 0;
}

export async function processChatMemory(input: {
  sessionId: string;
  projectId?: string | null;
  requirementId?: string | null;
  userMessage: string;
  assistantMessage: string;
  user: JWTPayload;
}) {
  const extraction = await extractChatMemory({
    projectId: input.projectId,
    userMessage: input.userMessage,
    assistantMessage: input.assistantMessage,
  });

  return transaction(async () => {
    const sourceEvent = await createMemorySourceEvent({
      sourceKind: 'chat',
      sourceId: input.sessionId,
      projectId: input.projectId || null,
      userId: input.user.userId,
      requirementId: input.requirementId || null,
      rawPayload: {
        userMessage: input.userMessage,
        assistantMessage: input.assistantMessage,
        extraction,
      },
    });

    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 14).toISOString();
    const shortTerm = await query(
      `
      INSERT INTO chat_session_memories
        (conversation_id, project_id, user_id, summary, entities, open_threads, expires_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (conversation_id)
      DO UPDATE SET
        project_id = EXCLUDED.project_id,
        user_id = EXCLUDED.user_id,
        summary = EXCLUDED.summary,
        entities = EXCLUDED.entities,
        open_threads = EXCLUDED.open_threads,
        expires_at = EXCLUDED.expires_at,
        updated_at = CURRENT_TIMESTAMP
      RETURNING *
      `,
      [
        input.sessionId,
        input.projectId || null,
        input.user.userId,
        extraction.summary,
        JSON.stringify(extraction.entities || {}),
        JSON.stringify(extraction.openThreads || []),
        expiresAt,
      ]
    );

    await createMemoryEvent({
      sourceType: 'user_memory',
      sourceId: input.user.userId,
      projectId: input.projectId || null,
      requirementId: input.requirementId || null,
      eventType: 'short_term_updated',
      actorId: input.user.userId,
      payload: {
        sessionId: input.sessionId,
        sourceEventId: sourceEvent.id,
        shortTermMemoryId: shortTerm.rows[0]?.id,
      },
    });

    const written: any[] = [];
    for (const item of extraction.items) {
      if (item.writePolicy !== 'auto') continue;
      if (item.targetScope !== 'personal' && item.targetScope !== 'project') continue;
      if (item.targetScope === 'project' && !input.projectId) continue;
      if (item.confidence < 0.6) continue;

      const duplicate = await hasDuplicateMemory({
        scope: item.targetScope,
        userId: input.user.userId,
        projectId: input.projectId || null,
        title: item.title,
        content: item.content,
      });
      if (duplicate) continue;

      if (item.targetScope === 'personal') {
        const result = await query(
          `
          INSERT INTO user_memories
            (user_id, project_id, requirement_id, type, title, content, created_by,
             source_kind, source_event_id, confidence, status, metadata)
          VALUES ($1, $2, $3, $4, $5, $6, $7, 'chat', $8, $9, 'active', $10)
          RETURNING *
          `,
          [
            input.user.userId,
            input.projectId || null,
            input.requirementId || null,
            userMemoryType(item.type),
            item.title,
            item.content,
            input.user.userId,
            sourceEvent.id,
            item.confidence,
            JSON.stringify({ autoWritten: true, sessionId: input.sessionId }),
          ]
        );
        written.push({ memoryType: 'personal', memory: result.rows[0] });
        await createMemoryEvent({
          sourceType: 'user_memory',
          sourceId: result.rows[0].id,
          projectId: input.projectId || null,
          requirementId: input.requirementId || null,
          eventType: 'memory_auto_written',
          actorId: input.user.userId,
          payload: { sourceEventId: sourceEvent.id, targetScope: item.targetScope },
        });
      } else {
        const result = await query(
          `
          INSERT INTO project_memories
            (project_id, requirement_id, type, title, content, created_by,
             source_kind, source_event_id, confidence, status, metadata)
          VALUES ($1, $2, $3, $4, $5, $6, 'chat', $7, $8, 'active', $9)
          RETURNING *
          `,
          [
            input.projectId || null,
            input.requirementId || null,
            projectMemoryType(item.type),
            item.title,
            item.content,
            input.user.userId,
            sourceEvent.id,
            item.confidence,
            JSON.stringify({ autoWritten: true, sessionId: input.sessionId }),
          ]
        );
        written.push({ memoryType: 'project', memory: result.rows[0] });
        await createMemoryEvent({
          sourceType: 'project_memory',
          sourceId: result.rows[0].id,
          projectId: input.projectId || null,
          requirementId: input.requirementId || null,
          eventType: 'memory_auto_written',
          actorId: input.user.userId,
          payload: { sourceEventId: sourceEvent.id, targetScope: item.targetScope },
        });
      }
    }

    return {
      sourceEvent,
      shortTermMemory: shortTerm.rows[0],
      written,
      extractedItems: extraction.items,
    };
  });
}
