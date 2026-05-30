import { JWTPayload, RequirementStatus } from '../types';
import { query, transaction } from '../utils/db';
import { HttpError } from '../utils/httpError';
import { aiService } from './ai';
import {
  canGenerateFullCycleDocument,
  canTransitionRequirementStatus,
  hasMeaningfulDocument,
  normalizeTags,
} from './requirementWorkflow';

export interface CreateRequirementInput {
  title: string;
  description?: string | null;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  deadline?: string | null;
  designLeaderId?: string | null;
  designerId?: string | null;
  tags?: string | string[];
  analysisReport?: string | null;
  fullCycleDoc?: string | null;
}

export interface StatusUpdateInput {
  status: RequirementStatus;
  reason?: string | null;
}

export interface DesignSubmitInput {
  designPreviewUrl?: string | null;
  designLink?: string | null;
}

export interface AssignRequirementInput {
  designLeaderId?: string | null;
  designerId?: string | null;
}

export interface ChangeRequestInput {
  changeType: 'scope' | 'design' | 'deadline' | 'priority' | 'other';
  title: string;
  description: string;
}

export interface CommentInput {
  content: string;
  parentId?: string | null;
  annotationData?: Record<string, unknown>;
}

export async function createRequirement(input: CreateRequirementInput, user: JWTPayload) {
  const { title, description, priority, deadline, analysisReport, fullCycleDoc } = input;
  const tags = normalizeTags(input.tags);
  let finalLeaderId = input.designLeaderId;
  let finalDesignerId = input.designerId;

  if ((!finalLeaderId || !finalDesignerId) && tags.length > 0) {
    const usersResult = await query(
      'SELECT id, role FROM users WHERE is_active = true AND tags && $1',
      [tags]
    );

    for (const assignee of usersResult.rows) {
      if (assignee.role === 'design_leader' && !finalLeaderId) finalLeaderId = assignee.id;
      if (assignee.role === 'designer' && !finalDesignerId) finalDesignerId = assignee.id;
    }
  }

  const initialStatus = fullCycleDoc ? 'full_doc_ready' : analysisReport ? 'pending_review' : 'draft';
  const analysisDoc = analysisReport ? { content: analysisReport, generatedAt: new Date().toISOString() } : null;
  const fullCycleDocument = fullCycleDoc ? { content: fullCycleDoc, generatedAt: new Date().toISOString() } : null;

  const result = await query(
    `INSERT INTO requirements (title, description, requester_id, design_leader_id, designer_id, priority, status, deadline, analysis_document, full_cycle_document, tags)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
    [
      title,
      description,
      user.userId,
      finalLeaderId,
      finalDesignerId,
      priority,
      initialStatus,
      deadline,
      analysisDoc,
      fullCycleDocument,
      tags,
    ]
  );

  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, new_status, details)
     VALUES ($1, $2, $3, $4, $5)`,
    [result.rows[0].id, user.userId, 'create', initialStatus, { title }]
  );

  return result.rows[0];
}

export async function updateRequirementStatus(id: string, input: StatusUpdateInput, user: JWTPayload) {
  const oldResult = await query(
    'SELECT id, status, analysis_document, full_cycle_document FROM requirements WHERE id = $1',
    [id]
  );
  if (oldResult.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  const oldRequirement = oldResult.rows[0];
  const oldStatus = oldRequirement.status as RequirementStatus;
  if (oldStatus === input.status) {
    return oldRequirement;
  }

  if (!canTransitionRequirementStatus(user.role, oldStatus, input.status)) {
    throw new HttpError(403, 'Invalid status transition');
  }
  if (input.status === 'pending_review' && !hasMeaningfulDocument(oldRequirement.analysis_document)) {
    throw new HttpError(409, 'Analysis document is required before pending_review');
  }
  if (input.status === 'full_doc_ready' && !hasMeaningfulDocument(oldRequirement.full_cycle_document)) {
    throw new HttpError(409, 'Full cycle document is required before full_doc_ready');
  }

  const result = await query(
    'UPDATE requirements SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
    [input.status, id]
  );

  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, user.userId, 'status_change', oldStatus, input.status, { reason: input.reason }]
  );

  return result.rows[0];
}

export async function deleteRequirement(id: string, user: JWTPayload) {
  const result = await query('SELECT id, title, requester_id, status FROM requirements WHERE id = $1', [id]);
  if (result.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  const requirement = result.rows[0];
  const canDelete = user.role === 'admin' || (user.role === 'requester' && requirement.requester_id === user.userId);
  if (!canDelete) {
    throw new HttpError(403, 'Not authorized');
  }

  return transaction(async (client) => {
    await client.query('UPDATE notifications SET requirement_id = NULL WHERE requirement_id = $1', [id]);
    const deleted = await client.query(
      'DELETE FROM requirements WHERE id = $1 RETURNING id, title, status',
      [id]
    );
    return deleted.rows[0];
  });
}

export async function submitRequirementDesign(id: string, input: DesignSubmitInput, user: JWTPayload) {
  const oldResult = await query('SELECT status, designer_id FROM requirements WHERE id = $1', [id]);
  if (oldResult.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  const requirement = oldResult.rows[0];
  if (requirement.designer_id !== user.userId) {
    throw new HttpError(403, 'Not authorized');
  }

  const oldStatus = requirement.status as RequirementStatus;
  if (!canTransitionRequirementStatus(user.role, oldStatus, 'design_review')) {
    throw new HttpError(403, 'Invalid status transition');
  }

  const result = await query(
    `UPDATE requirements SET design_preview_url = $1, design_link = $2, status = 'design_review', updated_at = CURRENT_TIMESTAMP
     WHERE id = $3 RETURNING *`,
    [input.designPreviewUrl, input.designLink, id]
  );

  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, user.userId, 'submit_design', oldStatus, 'design_review', {
      designPreviewUrl: input.designPreviewUrl,
      designLink: input.designLink,
    }]
  );

  return result.rows[0];
}

export async function saveRequirementClarification(
  id: string,
  clarificationData: Record<string, unknown>,
  user: JWTPayload
) {
  const oldResult = await query('SELECT clarification_data FROM requirements WHERE id = $1', [id]);
  if (oldResult.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  const current = oldResult.rows[0].clarification_data || {};
  const nextClarificationData = {
    ...current,
    ...clarificationData,
    updatedAt: new Date().toISOString(),
    updatedBy: user.userId,
  };

  const result = await query(
    `UPDATE requirements
     SET clarification_data = $1, updated_at = CURRENT_TIMESTAMP
     WHERE id = $2
     RETURNING *`,
    [nextClarificationData, id]
  );

  const answers = clarificationData.answers;
  const answerCount = answers && typeof answers === 'object' ? Object.keys(answers).length : 0;
  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, details)
     VALUES ($1, $2, $3, $4)`,
    [id, user.userId, 'update_clarification', { answerCount }]
  );

  return result.rows[0];
}

export async function generateRequirementAnalysis(id: string, user: JWTPayload) {
  const reqResult = await query('SELECT * FROM requirements WHERE id = $1', [id]);
  if (reqResult.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  const requirement = reqResult.rows[0];
  const oldStatus = requirement.status as RequirementStatus;
  if (!canTransitionRequirementStatus(user.role, oldStatus, 'pending_review')) {
    throw new HttpError(403, 'Invalid status transition');
  }

  const reportMarkdown = await aiService.generateAnalysisReport(requirement.clarification_data || {});

  await query(
    `UPDATE requirements SET analysis_document = $1, status = 'pending_review', updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
    [{ content: reportMarkdown, generatedAt: new Date().toISOString() }, id]
  );

  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, user.userId, 'generate_analysis', oldStatus, 'pending_review', {}]
  );

  return reportMarkdown;
}

function extractRequirementKeywords(requirement: any): string[] {
  const searchKeywords = new Set<string>();
  (requirement.tags || []).forEach((tag: string) => searchKeywords.add(tag.toLowerCase()));

  const extractWords = (text: string) => {
    if (!text) return [];
    return text.toLowerCase().split(/[\s,，.。;；!！?？、]+/).filter((word) => word.length >= 2);
  };

  extractWords(requirement.title).forEach((word) => searchKeywords.add(word));
  extractWords(requirement.description).forEach((word) => searchKeywords.add(word));
  return Array.from(searchKeywords);
}

async function findRelevantCompetitorsAndAssets(keywords: string[]) {
  let competitorSql = `SELECT * FROM competitor_references WHERE status = 'active' ORDER BY created_at DESC LIMIT 5`;
  let assetSql = `SELECT * FROM design_assets WHERE status = 'active' ORDER BY created_at DESC LIMIT 5`;
  let compParams: any[] = [];
  let assetParams: any[] = [];

  if (keywords.length > 0) {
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
    const likePatterns = keywords.map((keyword) => `%${keyword}%`);
    compParams = [keywords, likePatterns];
    assetParams = [keywords, likePatterns];
  }

  const competitors = await query(competitorSql, compParams);
  const assets = await query(assetSql, assetParams);

  return {
    competitors: competitors.rows.map((row: any) => ({
      id: row.id,
      name: row.name,
      platform: row.platform,
      category: row.category,
      description: row.description,
      image_url: row.image_url,
      tags: row.tags,
      metadata: row.metadata,
    })),
    assets: assets.rows.map((row: any) => ({
      id: row.id,
      name: row.name,
      type: row.type,
      file_url: row.file_url,
      thumbnail_url: row.thumbnail_url,
      tags: row.tags,
      metadata: row.metadata,
    })),
  };
}

function buildFullCycleContent(competitorCount: number, assetCount: number, keywords: string[], generatedAt: string) {
  return [
    '# 全周期文档',
    '',
    '> 面向设计执行阶段的资源索引文档，用于把需求分析、竞品参考和组件资源串起来。',
    '',
    '## 一、文档摘要',
    '',
    '| 项目 | 内容 |',
    '| --- | --- |',
    `| 竞品参考 | ${competitorCount} 个 |`,
    `| 组件推荐 | ${assetCount} 个 |`,
    `| 检索关键词 | ${keywords.length ? keywords.join('、') : '暂无'} |`,
    `| 生成时间 | ${new Date(generatedAt).toLocaleString()} |`,
    '',
    '## 二、使用方式',
    '',
    '1. 先阅读 **AI 分析报告**，确认目标用户、核心场景和设计重点。',
    '2. 再查看 **竞品分析**，对比可参考的页面结构、交互模式和视觉表达。',
    '3. 最后查看 **组件推荐**，选择可复用组件或素材进入设计执行。',
    '',
    '## 三、后续动作',
    '',
    '- 若资源不足，请先补充竞品库或组件库。',
    '- 若关键词不准确，请回到需求描述或标签中补充更具体的信息。',
  ].join('\n');
}

export async function generateRequirementFullCycleDocument(id: string, user: JWTPayload) {
  const reqResult = await query('SELECT * FROM requirements WHERE id = $1', [id]);
  if (reqResult.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  const requirement = reqResult.rows[0];
  const oldStatus = requirement.status as RequirementStatus;
  if (!canGenerateFullCycleDocument(user.role, oldStatus)) {
    throw new HttpError(403, 'Invalid status transition');
  }

  const keywords = extractRequirementKeywords(requirement);
  const { competitors, assets } = await findRelevantCompetitorsAndAssets(keywords);
  const generatedAt = new Date().toISOString();
  const fullCycleDoc = {
    content: buildFullCycleContent(competitors.length, assets.length, keywords, generatedAt),
    analysisDocument: requirement.analysis_document || {},
    competitorReferences: competitors,
    designAssets: assets,
    generatedAt,
    generatedBy: user.userId,
    searchKeywords: keywords,
  };
  const nextStatus = oldStatus === 'pending_review' ? 'full_doc_ready' : oldStatus;

  await query(
    `UPDATE requirements SET full_cycle_document = $1, status = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3`,
    [fullCycleDoc, nextStatus, id]
  );

  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, user.userId, 'generate_full_cycle', oldStatus, nextStatus, {}]
  );

  return fullCycleDoc;
}

export async function addRequirementChange(id: string, input: ChangeRequestInput, user: JWTPayload) {
  const { changeType, title, description } = input;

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

  return result.rows[0];
}

export async function mergeRequirementChange(id: string, changeId: string, user: JWTPayload) {
  const result = await query(
    `UPDATE requirement_changes SET status = 'approved', merged_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND requirement_id = $2 RETURNING *`,
    [changeId, id]
  );

  if (result.rows.length === 0) {
    throw new HttpError(404, 'Change request not found');
  }

  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, details)
     VALUES ($1, $2, $3, $4)`,
    [id, user.userId, 'merge_change', { changeId }]
  );

  return result.rows[0];
}

export async function addRequirementComment(id: string, input: CommentInput, user: JWTPayload) {
  const result = await query(
    `INSERT INTO comments (requirement_id, author_id, parent_id, content, annotation_data)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [id, user.userId, input.parentId, input.content, input.annotationData]
  );

  return result.rows[0];
}

export async function assignRequirement(id: string, input: AssignRequirementInput, user: JWTPayload) {
  const reqResult = await query('SELECT status, requester_id, full_cycle_document FROM requirements WHERE id = $1', [id]);
  if (reqResult.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  const requirement = reqResult.rows[0];

  if (user.role !== 'design_leader' && user.role !== 'admin') {
    if (user.role !== 'requester' || requirement.requester_id !== user.userId) {
      throw new HttpError(403, 'Only Design Leader, Admin, or the requester themselves can assign designers');
    }
  }

  const oldStatus = requirement.status as RequirementStatus;
  if (oldStatus !== 'full_doc_ready') {
    throw new HttpError(409, 'Requirement must be full_doc_ready before assignment');
  }
  if (!hasMeaningfulDocument(requirement.full_cycle_document)) {
    throw new HttpError(409, 'Full cycle document is required before assignment');
  }

  const result = await query(
    `UPDATE requirements
     SET design_leader_id = COALESCE($1, design_leader_id),
         designer_id = COALESCE($2, designer_id),
         status = 'designing',
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $3
     RETURNING *`,
    [input.designLeaderId, input.designerId, id]
  );

  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, user.userId, 'assign_designers', oldStatus, 'designing', input]
  );

  return result.rows[0];
}
