import { Router } from 'express';
import { z } from 'zod';
import { query } from '../utils/db';
import { authenticateToken } from '../middleware/auth';
import { aiService } from '../services/ai';
import {
  buildClarificationMessages,
  buildInitialClarificationMessage,
  saveClarificationInteraction,
} from '../services/chatService';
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
  sessionType: chatSessionTypeSchema.default('general'),
  title: optionalTextSchema(255),
});

const sendMessageSchema = z.object({
  content: z.string().trim().min(1).max(20000),
});

async function getOwnedSession(sessionId: string, userId: string) {
  const result = await query('SELECT * FROM chat_sessions WHERE id = $1 AND user_id = $2', [sessionId, userId]);
  return result.rows[0] || null;
}

// List chat sessions
router.get('/sessions', async (req, res) => {
  try {
    const { requirementId, type } = req.query;
    let sql = 'SELECT * FROM chat_sessions WHERE user_id = $1';
    const params = [req.user!.userId];
    let idx = 2;

    if (requirementId) {
      const parsedRequirementId = validateInput(uuidSchema.safeParse(requirementId), res);
      if (!parsedRequirementId) return;
      sql += ` AND requirement_id = $${idx++}`;
      params.push(parsedRequirementId);
    }
    if (type) {
      const parsedType = validateInput(chatSessionTypeSchema.safeParse(type), res);
      if (!parsedType) return;
      sql += ` AND session_type = $${idx++}`;
      params.push(parsedType);
    }

    sql += ' ORDER BY updated_at DESC';
    const result = await query(sql, params);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to list sessions' });
  }
});

// Create chat session
router.post('/sessions', async (req, res) => {
  try {
    const parsed = validateInput(createSessionSchema.safeParse(req.body), res);
    if (!parsed) return;

    const { requirementId, sessionType, title } = parsed;
    if (requirementId) {
      const access = await getRequirementForAccess(requirementId, req.user!);
      if (!access.allowed) {
        return res.status(access.status).json({ success: false, error: access.error });
      }
    }

    const result = await query(
      `INSERT INTO chat_sessions (requirement_id, user_id, session_type, title)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [requirementId, req.user!.userId, sessionType, title]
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
router.post('/sessions/:sessionId/messages', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const parsedSessionId = validateInput(uuidSchema.safeParse(sessionId), res);
    if (!parsedSessionId) return;

    const parsed = validateInput(sendMessageSchema.safeParse(req.body), res);
    if (!parsed) return;

    const { content } = parsed;
    const user = req.user!;

    const session = await getOwnedSession(parsedSessionId, user.userId);
    if (!session) {
      return res.status(404).json({ success: false, error: 'Session not found' });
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
    }

    // Get AI response
    const aiResponse = await aiService.chatCompletion(messages);

    // Save AI message
    await query(
      `INSERT INTO chat_messages (session_id, role, content, metadata) VALUES ($1, $2, $3, $4)`,
      [parsedSessionId, 'assistant', aiResponse, { aiGenerated: true }]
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

    res.json({ success: true, data: { response: aiResponse } });
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ success: false, error: 'Failed to process message' });
  }
});

export { router as chatRouter };
