import { Router } from 'express';
import { query } from '../utils/db';
import { authenticateToken } from '../middleware/auth';
import { aiService } from '../services/ai';

const router = Router();
router.use(authenticateToken);

// List chat sessions
router.get('/sessions', async (req, res) => {
  try {
    const { requirementId, type } = req.query;
    let sql = 'SELECT * FROM chat_sessions WHERE user_id = $1';
    const params = [req.user!.userId];
    let idx = 2;

    if (requirementId) {
      sql += ` AND requirement_id = $${idx++}`;
      params.push(requirementId as string);
    }
    if (type) {
      sql += ` AND session_type = $${idx++}`;
      params.push(type as string);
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
    const { requirementId, sessionType, title } = req.body;
    const result = await query(
      `INSERT INTO chat_sessions (requirement_id, user_id, session_type, title)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [requirementId, req.user!.userId, sessionType, title]
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to create session' });
  }
});

// Get messages
router.get('/sessions/:sessionId/messages', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const result = await query(
      'SELECT * FROM chat_messages WHERE session_id = $1 ORDER BY created_at ASC',
      [sessionId]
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
    const { content } = req.body;
    const user = req.user!;

    // Save user message
    await query(
      `INSERT INTO chat_messages (session_id, role, content) VALUES ($1, $2, $3)`,
      [sessionId, 'user', content]
    );

    // Get session context
    const sessionResult = await query('SELECT * FROM chat_sessions WHERE id = $1', [sessionId]);
    if (sessionResult.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Session not found' });
    }
    const session = sessionResult.rows[0];

    // Get previous messages for context
    const messagesResult = await query(
      'SELECT * FROM chat_messages WHERE session_id = $1 ORDER BY created_at DESC LIMIT 10',
      [sessionId]
    );

    const messages = messagesResult.rows.reverse().map((m: any) => ({
      role: m.role,
      content: m.content,
    }));

    // Add system prompt for clarification sessions
    if (session.session_type === 'clarification') {
      const reqResult = await query('SELECT * FROM requirements WHERE id = $1', [session.requirement_id]);
      const requirement = reqResult.rows[0];
      const clarificationData = requirement?.clarification_data || {};

      // 对照 checklist 评估缺失项，加入对话上下文
      let checklistContext = '';
      const evalResult = aiService.evaluateChecklist(clarificationData);
      if (evalResult.missing.length > 0 || evalResult.partial.length > 0) {
        checklistContext = `\n【检查清单评估结果】\n`;
        if (evalResult.missing.length > 0) {
          checklistContext += `以下【必需】项尚未确认，请优先追问：\n`;
          for (const item of evalResult.missing.filter((i) => i.required)) {
            checklistContext += `  - ${item.name}(${item.id})：${item.description}\n    示例：${item.example}\n`;
          }
        }
        if (evalResult.partial.length > 0) {
          checklistContext += `以下项信息不完整，需要补充：\n`;
          for (const item of evalResult.partial) {
            checklistContext += `  - ${item.name}(${item.id})\n`;
          }
        }
      }

      const systemPrompt = aiService.getClarificationSystemPrompt();
      const contextPrompt = `已收集信息：${JSON.stringify(clarificationData, null, 2)}\n\n检查清单定义：\n${aiService.formatChecklistPrompt()}${checklistContext}`;

      messages.unshift({ role: 'system', content: systemPrompt });
      if (Object.keys(clarificationData).length > 0 || checklistContext) {
        messages.unshift({ role: 'system', content: contextPrompt });
      }
    }

    // Get AI response
    const aiResponse = await aiService.chatCompletion(messages);

    // Save AI message
    await query(
      `INSERT INTO chat_messages (session_id, role, content, metadata) VALUES ($1, $2, $3, $4)`,
      [sessionId, 'assistant', aiResponse, { aiGenerated: true }]
    );

    // Update session updated_at
    await query('UPDATE chat_sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = $1', [sessionId]);

    // If clarification session, try to extract structured data and update requirement
    if (session.session_type === 'clarification') {
      try {
        const reqResult = await query('SELECT * FROM requirements WHERE id = $1', [session.requirement_id]);
        if (reqResult.rows.length > 0) {
          const currentData = reqResult.rows[0].clarification_data || {};
          const updatedData = { ...currentData, lastInteraction: { user: content, ai: aiResponse, at: new Date().toISOString() } };
          await query(
            'UPDATE requirements SET clarification_data = $1 WHERE id = $2',
            [updatedData, session.requirement_id]
          );
        }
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
