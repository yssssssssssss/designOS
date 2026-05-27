import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { query, transaction } from '../utils/db';
import { authenticateToken, requireRole } from '../middleware/auth';
import { aiService } from '../services/ai';
import { RequirementStatus } from '../types';

const router = Router();
router.use(authenticateToken);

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
    `, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Requirement not found' });
    }

    // Get changes
    const changes = await query(
      'SELECT * FROM requirement_changes WHERE requirement_id = $1 ORDER BY created_at DESC',
      [id]
    );

    // Get comments
    const comments = await query(
      'SELECT c.*, u.display_name as author_name FROM comments c JOIN users u ON c.author_id = u.id WHERE c.requirement_id = $1 ORDER BY c.created_at DESC',
      [id]
    );

    // Get activity logs
    const logs = await query(
      'SELECT l.*, u.display_name as actor_name FROM activity_logs l JOIN users u ON l.actor_id = u.id WHERE l.requirement_id = $1 ORDER BY l.created_at DESC',
      [id]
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
    const { title, description, priority = 'medium', deadline, designLeaderId, designerId, analysisReport, fullCycleDoc } = req.body;
    const user = req.user!;

    if (!title) {
      return res.status(400).json({ success: false, error: 'Title is required' });
    }

    // Auto-assign by tags if not specified
    let finalLeaderId = designLeaderId;
    let finalDesignerId = designerId;

    if (!finalLeaderId || !finalDesignerId) {
      const tags = req.body.tags || [];
      if (tags.length > 0) {
        const usersResult = await query(
          'SELECT id, role FROM users WHERE is_active = true AND tags && $1',
          [tags]
        );
        for (const u of usersResult.rows) {
          if (u.role === 'design_leader' && !finalLeaderId) finalLeaderId = u.id;
          if (u.role === 'designer' && !finalDesignerId) finalDesignerId = u.id;
        }
      }
    }

    // If analysisReport is provided, skip draft/clarifying and go straight to full_doc_ready
    const initialStatus = analysisReport ? 'full_doc_ready' : 'draft';
    const analysisDoc = analysisReport ? { content: analysisReport, generatedAt: new Date().toISOString() } : null;
    const fullCycleDocument = fullCycleDoc ? { content: fullCycleDoc, generatedAt: new Date().toISOString() } : null;

    const result = await query(
      `INSERT INTO requirements (title, description, requester_id, design_leader_id, designer_id, priority, status, deadline, analysis_document, full_cycle_document)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [title, description, user.userId, finalLeaderId, finalDesignerId, priority, initialStatus, deadline, analysisDoc, fullCycleDocument]
    );

    // Log activity
    await query(
      `INSERT INTO activity_logs (requirement_id, actor_id, action, new_status, details)
       VALUES ($1, $2, $3, $4, $5)`,
      [result.rows[0].id, user.userId, 'create', initialStatus, { title }]
    );

    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Create requirement error:', err);
    res.status(500).json({ success: false, error: 'Failed to create requirement' });
  }
});

// Update requirement status
router.patch('/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status, reason } = req.body;
    const user = req.user!;

    const oldResult = await query('SELECT status FROM requirements WHERE id = $1', [id]);
    if (oldResult.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Requirement not found' });
    }
    const oldStatus = oldResult.rows[0].status;

    // Validate status transition based on role
    const validTransitions: Record<string, string[]> = {
      'requester': ['draft', 'clarifying', 'clarified', 'pending_acceptance', 'completed'],
      'designer': ['pending_review', 'review_rejected', 'full_doc_ready', 'designing', 'design_review', 'design_rejected'],
      'design_leader': ['design_review', 'design_rejected', 'pending_acceptance'],
      'admin': ['draft', 'clarifying', 'clarified', 'pending_review', 'review_rejected', 'full_doc_ready', 'designing', 'design_review', 'design_rejected', 'pending_acceptance', 'completed', 'cancelled'],
    };

    if (!validTransitions[user.role]?.includes(status)) {
      return res.status(403).json({ success: false, error: 'Invalid status transition for your role' });
    }

    const result = await query(
      'UPDATE requirements SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
      [status, id]
    );

    // Log activity
    await query(
      `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, user.userId, 'status_change', oldStatus, status, { reason }]
    );

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Update status error:', err);
    res.status(500).json({ success: false, error: 'Failed to update status' });
  }
});

// Submit design deliverables
router.patch('/:id/design', async (req, res) => {
  try {
    const { id } = req.params;
    const { designPreviewUrl, designLink } = req.body;
    const user = req.user!;

    const result = await query(
      `UPDATE requirements SET design_preview_url = $1, design_link = $2, status = 'design_review', updated_at = CURRENT_TIMESTAMP
       WHERE id = $3 AND designer_id = $4 RETURNING *`,
      [designPreviewUrl, designLink, id, user.userId]
    );

    if (result.rows.length === 0) {
      return res.status(403).json({ success: false, error: 'Not authorized or requirement not found' });
    }

    await query(
      `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, user.userId, 'submit_design', 'designing', 'design_review', { designPreviewUrl, designLink }]
    );

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Submit design error:', err);
    res.status(500).json({ success: false, error: 'Failed to submit design' });
  }
});

// Generate analysis document
router.post('/:id/generate-analysis', async (req, res) => {
  try {
    const { id } = req.params;
    const user = req.user!;

    const reqResult = await query('SELECT * FROM requirements WHERE id = $1', [id]);
    if (reqResult.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Requirement not found' });
    }

    const requirement = reqResult.rows[0];
    const clarificationData = requirement.clarification_data || {};

    // Generate report using AI
    const reportMarkdown = await aiService.generateAnalysisReport(clarificationData);

    // Update requirement
    await query(
      `UPDATE requirements SET analysis_document = $1, status = 'clarified', updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [{ content: reportMarkdown, generatedAt: new Date().toISOString() }, id]
    );

    await query(
      `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, user.userId, 'generate_analysis', requirement.status, 'clarified', {}]
    );

    res.json({ success: true, data: { report: reportMarkdown } });
  } catch (err) {
    console.error('Generate analysis error:', err);
    res.status(500).json({ success: false, error: 'Failed to generate analysis' });
  }
});

// Generate full cycle document
router.post('/:id/generate-full-cycle', async (req, res) => {
  try {
    const { id } = req.params;
    const user = req.user!;

    const reqResult = await query('SELECT * FROM requirements WHERE id = $1', [id]);
    if (reqResult.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Requirement not found' });
    }

    const requirement = reqResult.rows[0];
    const analysisDoc = requirement.analysis_document || {};

    // 智能检索：基于需求 tags + title + description 匹配竞品和资产
    const searchKeywords = new Set<string>();
    (requirement.tags || []).forEach((t: string) => searchKeywords.add(t.toLowerCase()));
    // 从标题和描述中提取简单关键词（空格分隔）
    const extractWords = (text: string) => {
      if (!text) return [];
      return text.toLowerCase().split(/[\s,，.。;；!！?？、]+/).filter((w) => w.length >= 2);
    };
    extractWords(requirement.title).forEach((w) => searchKeywords.add(w));
    extractWords(requirement.description).forEach((w) => searchKeywords.add(w));
    const keywords = Array.from(searchKeywords);

    // 如果没有关键词，兜底取最新数据
    let competitorSql = `SELECT * FROM competitor_references WHERE status = 'active' ORDER BY created_at DESC LIMIT 5`;
    let assetSql = `SELECT * FROM design_assets WHERE status = 'active' ORDER BY created_at DESC LIMIT 5`;
    let compParams: any[] = [];
    let assetParams: any[] = [];

    if (keywords.length > 0) {
      // 使用标签数组交集计算匹配度
      const tagConditions = keywords.map((_, i) => `$${i + 1} = ANY(tags)`).join(' OR ');
      competitorSql = `
        SELECT *, (
          (SELECT COUNT(*) FROM unnest(tags) AS t WHERE LOWER(t) = ANY($1::text[])) * 3 +
          CASE WHEN LOWER(name) = ANY($1::text[]) THEN 2 ELSE 0 END +
          CASE WHEN LOWER(platform) = ANY($1::text[]) THEN 2 ELSE 0 END +
          CASE WHEN LOWER(description) LIKE ANY($2::text[]) THEN 1 ELSE 0 END
        ) AS relevance_score
        FROM competitor_references
        WHERE status = 'active'
        ORDER BY relevance_score DESC, created_at DESC
        LIMIT 5
      `;
      assetSql = `
        SELECT *, (
          (SELECT COUNT(*) FROM unnest(tags) AS t WHERE LOWER(t) = ANY($1::text[])) * 3 +
          CASE WHEN LOWER(name) = ANY($1::text[]) THEN 2 ELSE 0 END +
          CASE WHEN LOWER(metadata->>'description') LIKE ANY($2::text[]) THEN 1 ELSE 0 END
        ) AS relevance_score
        FROM design_assets
        WHERE status = 'active'
        ORDER BY relevance_score DESC, created_at DESC
        LIMIT 5
      `;
      const likePatterns = keywords.map((k) => `%${k}%`);
      compParams = [keywords, likePatterns];
      assetParams = [keywords, likePatterns];
    }

    const competitors = await query(competitorSql, compParams);
    const assets = await query(assetSql, assetParams);

    // 清理内部字段，只返回前端需要的数据
    const cleanCompetitors = competitors.rows.map((r: any) => ({
      id: r.id, name: r.name, platform: r.platform, category: r.category,
      description: r.description, image_url: r.image_url, tags: r.tags, metadata: r.metadata,
    }));
    const cleanAssets = assets.rows.map((r: any) => ({
      id: r.id, name: r.name, type: r.type, file_url: r.file_url,
      thumbnail_url: r.thumbnail_url, tags: r.tags, metadata: r.metadata,
    }));

    const fullCycleDoc = {
      analysisDocument: analysisDoc,
      competitorReferences: cleanCompetitors,
      designAssets: cleanAssets,
      generatedAt: new Date().toISOString(),
      generatedBy: user.userId,
      searchKeywords: keywords,
    };

    await query(
      `UPDATE requirements SET full_cycle_document = $1, status = 'full_doc_ready', updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
      [fullCycleDoc, id]
    );

    await query(
      `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, user.userId, 'generate_full_cycle', requirement.status, 'full_doc_ready', {}]
    );

    res.json({ success: true, data: fullCycleDoc });
  } catch (err) {
    console.error('Generate full cycle error:', err);
    res.status(500).json({ success: false, error: 'Failed to generate full cycle document' });
  }
});

// Add change request
router.post('/:id/changes', async (req, res) => {
  try {
    const { id } = req.params;
    const { changeType, title, description } = req.body;
    const user = req.user!;

    const result = await query(
      `INSERT INTO requirement_changes (requirement_id, change_type, title, description, proposed_by, status)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [id, changeType, title, description, user.userId, 'pending']
    );

    await query(
      `INSERT INTO activity_logs (requirement_id, actor_id, action, details)
       VALUES ($1, $2, $3, $4)`,
      [id, user.userId, 'propose_change', { changeId: result.rows[0].id, changeType, title }]
    );

    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Add change error:', err);
    res.status(500).json({ success: false, error: 'Failed to add change request' });
  }
});

// Merge change
router.patch('/:id/changes/:changeId/merge', async (req, res) => {
  try {
    const { id, changeId } = req.params;
    const user = req.user!;

    const result = await query(
      `UPDATE requirement_changes SET status = 'approved', merged_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND requirement_id = $2 RETURNING *`,
      [changeId, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Change request not found' });
    }

    await query(
      `INSERT INTO activity_logs (requirement_id, actor_id, action, details)
       VALUES ($1, $2, $3, $4)`,
      [id, user.userId, 'merge_change', { changeId }]
    );

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Merge change error:', err);
    res.status(500).json({ success: false, error: 'Failed to merge change' });
  }
});

// Add comment
router.post('/:id/comments', async (req, res) => {
  try {
    const { id } = req.params;
    const { content, parentId, annotationData } = req.body;
    const user = req.user!;

    const result = await query(
      `INSERT INTO comments (requirement_id, author_id, parent_id, content, annotation_data)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [id, user.userId, parentId, content, annotationData]
    );

    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Add comment error:', err);
    res.status(500).json({ success: false, error: 'Failed to add comment' });
  }
});

// Create clarify session - AI analyzes requirement against checklist.md
router.post('/clarify-session', async (req, res) => {
  try {
    const { title, description, existingClarification = {} } = req.body;
    const user = req.user!;

    if (!title || !description) {
      return res.status(400).json({ success: false, error: 'Title and description are required' });
    }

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
    const { title, description, answers } = req.body;
    const user = req.user!;

    if (!title || !answers || !Array.isArray(answers)) {
      return res.status(400).json({ success: false, error: 'Title and answers are required' });
    }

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
    const { designLeaderId, designerId } = req.body;
    const user = req.user!;

    // Verify requirement exists
    const reqResult = await query('SELECT status, requester_id FROM requirements WHERE id = $1', [id]);
    if (reqResult.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Requirement not found' });
    }

    const requirement = reqResult.rows[0];

    // Permission check:
    // - design_leader and admin can assign any requirement
    // - requester can only assign their own requirement
    if (user.role !== 'design_leader' && user.role !== 'admin') {
      if (user.role !== 'requester' || requirement.requester_id !== user.userId) {
        return res.status(403).json({ success: false, error: 'Only Design Leader, Admin, or the requester themselves can assign designers' });
      }
    }

    const oldStatus = requirement.status;

    // Validate that at least one assignee is provided
    if (!designLeaderId && !designerId) {
      return res.status(400).json({ success: false, error: 'At least one of designLeaderId or designerId is required' });
    }

    // Update requirement with assignees and transition to designing status
    const result = await query(
      `UPDATE requirements 
       SET design_leader_id = COALESCE($1, design_leader_id), 
           designer_id = COALESCE($2, designer_id), 
           status = 'designing', 
           updated_at = CURRENT_TIMESTAMP 
       WHERE id = $3 
       RETURNING *`,
      [designLeaderId, designerId, id]
    );

    // Log activity
    await query(
      `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, user.userId, 'assign_designers', oldStatus, 'designing', { designLeaderId, designerId }]
    );

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    console.error('Assign designers error:', err);
    res.status(500).json({ success: false, error: 'Failed to assign designers' });
  }
});

export { router as requirementRouter };
