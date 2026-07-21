import { Router } from 'express';
import { z } from 'zod';
import { query } from '../utils/db';
import { authenticateToken } from '../middleware/auth';
import { aiService } from '../services/ai';
import { aiRateLimiter } from '../middleware/rateLimit';
import { getMarkdownSkill } from '../services/markdownSkillRegistry';
import {
  buildClarificationMessages,
  buildInitialClarificationMessage,
  buildProjectChatMessages,
  listRecentProjectChatSources,
  saveClarificationInteraction,
} from '../services/chatService';
import { processChatMemory } from '../services/chatMemoryService';
import { searchDocumentChunks } from '../services/documentKnowledgeService';
import { getRequirementForAccess } from '../utils/access';
import {
  optionalTextSchema,
  optionalUuidSchema,
  uuidSchema,
  validateInput,
} from '../utils/validation';

const router = Router();
router.use(authenticateToken);

const chatSessionTypeSchema = z.enum(['clarification', 'design_review', 'general']);

const createSessionSchema = z.object({
  requirementId: optionalUuidSchema,
  designProjectId: optionalUuidSchema,
  sessionType: chatSessionTypeSchema.default('general'),
  title: optionalTextSchema(255),
});

const sendMessageSchema = z.object({
  content: z.string().trim().min(1).max(20000),
  skillName: optionalTextSchema(120),
});

function canUseProjectChat(role?: string) {
  return role === 'admin' || role === 'design_leader' || role === 'designer';
}

async function ensureProjectChatAccess(projectId: string, role?: string) {
  if (!canUseProjectChat(role)) {
    return { allowed: false, status: 403, error: 'Insufficient permissions' };
  }

  const projectResult = await query(
    `SELECT id FROM design_projects WHERE id = $1`,
    [projectId]
  );
  if (projectResult.rows.length === 0) {
    return { allowed: false, status: 404, error: 'Project not found' };
  }

  return { allowed: true, status: 200, error: null };
}

async function getOwnedSession(sessionId: string, userId: string) {
  const result = await query(
    `SELECT s.*
     FROM chat_sessions s
     LEFT JOIN requirements r ON s.requirement_id = r.id
     WHERE s.id = $1
       AND s.user_id = $2
       AND (s.requirement_id IS NULL OR r.deleted_at IS NULL)`,
    [sessionId, userId]
  );
  return result.rows[0] || null;
}

// List chat sessions
router.get('/sessions', async (req, res) => {
  try {
    const { requirementId, designProjectId, type } = req.query;
    let sql = `
      SELECT s.*
      FROM chat_sessions s
      LEFT JOIN requirements r ON s.requirement_id = r.id
      WHERE s.user_id = $1
        AND (s.requirement_id IS NULL OR r.deleted_at IS NULL)
    `;
    const params = [req.user!.userId];
    let idx = 2;

    if (requirementId) {
      const parsedRequirementId = validateInput(uuidSchema.safeParse(requirementId), res);
      if (!parsedRequirementId) return;
      sql += ` AND s.requirement_id = $${idx++}`;
      params.push(parsedRequirementId);
    }
    if (designProjectId) {
      const parsedProjectId = validateInput(uuidSchema.safeParse(designProjectId), res);
      if (!parsedProjectId) return;
      if (!canUseProjectChat(req.user?.role)) {
        return res.status(403).json({ success: false, error: 'Insufficient permissions' });
      }
      sql += ` AND s.metadata->>'designProjectId' = $${idx++}`;
      params.push(parsedProjectId);
    }
    if (type) {
      const parsedType = validateInput(chatSessionTypeSchema.safeParse(type), res);
      if (!parsedType) return;
      sql += ` AND s.session_type = $${idx++}`;
      params.push(parsedType);
    }

    sql += ' ORDER BY s.updated_at DESC';
    const result = await query(sql, params);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to list sessions' });
  }
});

// Create chat session
router.post('/sessions', aiRateLimiter, async (req, res) => {
  try {
    const parsed = validateInput(createSessionSchema.safeParse(req.body), res);
    if (!parsed) return;

    const { requirementId, designProjectId, sessionType, title } = parsed;
    if (sessionType === 'clarification' && !requirementId) {
      return res.status(400).json({
        success: false,
        error: 'Clarification sessions require a requirementId',
      });
    }

    if (requirementId) {
      const access = await getRequirementForAccess(requirementId, req.user!);
      if (!access.allowed) {
        return res.status(access.status).json({ success: false, error: access.error });
      }
    }

    if (designProjectId) {
      const access = await ensureProjectChatAccess(designProjectId, req.user?.role);
      if (!access.allowed) {
        return res.status(access.status).json({ success: false, error: access.error });
      }
    }

    const result = await query(
      `INSERT INTO chat_sessions (requirement_id, user_id, session_type, title, metadata)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [
        requirementId,
        req.user!.userId,
        sessionType,
        title,
        designProjectId ? { designProjectId } : {},
      ]
    );
    const session = result.rows[0];

    if (sessionType === 'clarification') {
      const initialMessage = await buildInitialClarificationMessage(requirementId || null);
      await query(
        `INSERT INTO chat_messages (session_id, role, content, metadata) VALUES ($1, $2, $3, $4)`,
        [session.id, 'assistant', initialMessage, { aiGenerated: true, initial: true }]
      );
    }

    res.status(201).json({ success: true, data: session });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to create session' });
  }
});

// Get messages
router.get('/sessions/:sessionId/messages', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const parsedSessionId = validateInput(uuidSchema.safeParse(sessionId), res);
    if (!parsedSessionId) return;

    const session = await getOwnedSession(parsedSessionId, req.user!.userId);
    if (!session) {
      return res.status(404).json({ success: false, error: 'Session not found' });
    }

    const result = await query(
      'SELECT * FROM chat_messages WHERE session_id = $1 ORDER BY created_at ASC',
      [parsedSessionId]
    );
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to get messages' });
  }
});

// Send message
router.post('/sessions/:sessionId/messages', aiRateLimiter, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const parsedSessionId = validateInput(uuidSchema.safeParse(sessionId), res);
    if (!parsedSessionId) return;

    const parsed = validateInput(sendMessageSchema.safeParse(req.body), res);
    if (!parsed) return;

    const { content, skillName } = parsed;
    const user = req.user!;

    const session = await getOwnedSession(parsedSessionId, user.userId);
    if (!session) {
      return res.status(404).json({ success: false, error: 'Session not found' });
    }

    const designProjectId = session.metadata?.designProjectId;
    if (designProjectId) {
      const access = await ensureProjectChatAccess(designProjectId, user.role);
      if (!access.allowed) {
        return res.status(access.status).json({ success: false, error: access.error });
      }
    }

    // Save user message
    await query(
      `INSERT INTO chat_messages (session_id, role, content) VALUES ($1, $2, $3)`,
      [parsedSessionId, 'user', content]
    );

    // Get previous messages for context
    const messagesResult = await query(
      'SELECT * FROM chat_messages WHERE session_id = $1 ORDER BY created_at DESC LIMIT 10',
      [parsedSessionId]
    );

    let messages = messagesResult.rows.reverse().map((m: any) => ({
      role: m.role,
      content: m.content,
    }));

    if (session.session_type === 'clarification') {
      messages = await buildClarificationMessages(session.requirement_id, messages);
    } else {
      messages = await buildProjectChatMessages(designProjectId || null, messages);
    }

    const promptDocumentChunks: Awaited<ReturnType<typeof searchDocumentChunks>> = [];
    const projectContextSources: Awaited<ReturnType<typeof listRecentProjectChatSources>> = [];

    if (skillName) {
      const skill = await getMarkdownSkill(skillName);
      const latestUserMessage = [...messages].reverse().find((message: any) => message.role === 'user');
      if (latestUserMessage) {
        latestUserMessage.content = [
          `请使用「${skill.title}」这个 Markdown Skill 处理用户任务。`,
          '',
          'Skill 指令：',
          '```md',
          skill.content || '',
          '```',
          '',
          '用户任务：',
          content,
        ].join('\n');
      }
    }

    // Get AI response
    const aiResponse = await aiService.chatCompletion(messages);

    const documentReferences = promptDocumentChunks.map((chunk) => ({
        id: chunk.id,
        collectionName: chunk.collectionName,
        relativePath: chunk.relativePath,
        sourceTitle: chunk.sourceTitle,
        chunkTitle: chunk.chunkTitle,
        headingPath: chunk.headingPath,
        score: chunk.score,
      }));

    // Save AI message
    await query(
      `INSERT INTO chat_messages (session_id, role, content, metadata) VALUES ($1, $2, $3, $4)`,
      [
        parsedSessionId,
        'assistant',
        aiResponse,
        {
          aiGenerated: true,
          documentReferences,
          projectContextSources,
        },
      ]
    );

    // Update session updated_at
    await query('UPDATE chat_sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = $1', [parsedSessionId]);

    // If clarification session, try to extract structured data and update requirement
    if (session.session_type === 'clarification') {
      try {
        await saveClarificationInteraction(session.requirement_id, content, aiResponse);
      } catch (e) {
        // Non-critical, continue
      }
    }

    let memoryResult: any = null;
    if (designProjectId) {
      try {
        memoryResult = await processChatMemory({
          sessionId: parsedSessionId,
          projectId: designProjectId,
          requirementId: session.requirement_id || null,
          userMessage: content,
          assistantMessage: aiResponse,
          user,
        });
      } catch (e) {
        console.warn('[memory] failed to process chat memory:', e instanceof Error ? e.message : e);
      }
    }

    res.json({
      success: true,
      data: {
        response: aiResponse,
        documentReferences,
        projectContextSources,
        memory: memoryResult
          ? {
            shortTermUpdated: Boolean(memoryResult.shortTermMemory),
            writtenCount: memoryResult.written.length,
            written: memoryResult.written.map((item: any) => ({
              memoryType: item.memoryType,
              id: item.memory.id,
              title: item.memory.title,
              type: item.memory.type,
            })),
          }
          : null,
      },
    });
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ success: false, error: 'Failed to process message' });
  }
});

export { router as chatRouter };
