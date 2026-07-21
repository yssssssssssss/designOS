import { JWTPayload, RequirementStatus } from '../types';
import { query } from '../utils/db';
import { HttpError } from '../utils/httpError';
import { aiService, ChecklistItem, RequirementAIContext } from './ai';
import { markRequirementProfilesDirtyBestEffort } from '../modules/person-profiles/application/personProfileService';
import { recordAnalysisReportSourcesBestEffort, recordRecommendationSourcesBestEffort } from './sourceService';
import {
  attachRequirementCapabilities,
  canDeleteRequirement,
  canMergeRequirementChange,
  canRestoreDeletedRequirement,
  getRequirementAnalysisGenerationViolation,
  getRequirementAssignmentViolation,
  getRequirementDesignSubmissionViolation,
  getRequirementFullCycleGenerationViolation,
  getRequirementStatusTransitionViolation,
  normalizeTags,
} from './requirementWorkflow';

export interface CreateRequirementInput {
  title: string;
  description?: string | null;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  deadline?: string | null;
  designerId?: string | null;
  designProjectId: string;
  originatorStakeholderId?: string | null;
  tags?: string | string[];
  analysisReport?: string | null;
  fullCycleDoc?: string | null;
  definitionId?: string | null;
  prdContent?: string | null;
  prdFileUrl?: string | null;
  prdFileName?: string | null;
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
  designerId: string;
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

function throwWorkflowViolation(violation: { httpStatus: number; message: string } | null) {
  if (violation) {
    throw new HttpError(violation.httpStatus, violation.message);
  }
}

function normalizeChecklistItems(value: unknown): ChecklistItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is ChecklistItem =>
    item &&
    typeof item === 'object' &&
    typeof (item as ChecklistItem).id === 'string' &&
    typeof (item as ChecklistItem).name === 'string' &&
    typeof (item as ChecklistItem).description === 'string' &&
    typeof (item as ChecklistItem).required === 'boolean'
  );
}

function assertRequiredClarificationComplete(requirement: any) {
  const snapshot = requirement.definition_snapshot || {};
  const checklistItems = normalizeChecklistItems(snapshot.checklistItems || snapshot.checklist_items);
  const clarificationData = requirement.clarification_data || {};
  const answers = clarificationData.answers && typeof clarificationData.answers === 'object'
    ? clarificationData.answers
    : clarificationData;
  const evaluationAnswers = { ...answers };

  if (!String(evaluationAnswers.one_liner || '').trim()) {
    evaluationAnswers.one_liner = [requirement.title, requirement.description]
      .map((value) => String(value || '').trim())
      .filter(Boolean)
      .join(' ');
  }

  const evaluation = aiService.evaluateChecklist(
    { ...clarificationData, answers: evaluationAnswers },
    checklistItems
  );
  const incompleteRequired = [...evaluation.missing, ...evaluation.partial].filter((item) => item.required);

  if (incompleteRequired.length > 0) {
    const names = incompleteRequired.map((item) => item.name || item.id).join(', ');
    throw new HttpError(409, `Required clarification items are incomplete: ${names}`);
  }
}

async function loadRequirementDefinitionSnapshot(definitionId?: string | null) {
  if (!definitionId) return null;

  const result = await query(
    `SELECT id, name, content, checklist_items, source_file_name, version
     FROM requirement_definitions
     WHERE id = $1 AND status = 'active'`,
    [definitionId]
  );
  if (result.rows.length === 0) {
    throw new HttpError(404, 'Requirement definition not found');
  }

  const definition = result.rows[0];
  return {
    id: definition.id,
    name: definition.name,
    version: definition.version,
    content: definition.content,
    checklistItems: normalizeChecklistItems(definition.checklist_items),
    sourceFileName: definition.source_file_name || null,
    capturedAt: new Date().toISOString(),
  };
}

export function buildRequirementAIContext(requirement: any): RequirementAIContext {
  const snapshot = requirement.definition_snapshot || {};
  return {
    definitionName: snapshot.name,
    definitionContent: snapshot.content,
    checklistItems: normalizeChecklistItems(snapshot.checklistItems || snapshot.checklist_items),
    prdContent: requirement.prd_content,
  };
}

async function resolveDesignerLeaderId(designerId?: string | null): Promise<string | null> {
  if (!designerId) return null;

  const result = await query(
    `SELECT d.id, d.design_leader_id
     FROM users d
     WHERE d.id = $1 AND d.role = 'designer' AND d.is_active = true`,
    [designerId]
  );
  if (result.rows.length === 0) {
    throw new HttpError(409, 'Designer is invalid or inactive');
  }

  const leaderId = result.rows[0].design_leader_id;
  if (!leaderId) {
    throw new HttpError(409, 'Selected designer is not linked to a design leader');
  }

  const leaderResult = await query(
    `SELECT id
     FROM users
     WHERE id = $1 AND role = 'design_leader' AND is_active = true`,
    [leaderId]
  );
  if (leaderResult.rows.length === 0) {
    throw new HttpError(409, 'Linked design leader is invalid or inactive');
  }

  return leaderId;
}

export async function createRequirement(input: CreateRequirementInput, user: JWTPayload) {
  const { title, description, priority, deadline, analysisReport, fullCycleDoc } = input;
  const tags = normalizeTags(input.tags);
  let finalLeaderId: string | null = null;
  let finalDesignerId = input.designerId;
  const definitionSnapshot = await loadRequirementDefinitionSnapshot(input.definitionId);

  const projectCheck = await query(
    'SELECT id FROM design_projects WHERE id = $1',
    [input.designProjectId]
  );
  if (projectCheck.rows.length === 0) {
    throw new HttpError(400, 'Design project not found');
  }

  let originatorStakeholderId: string | null = input.originatorStakeholderId || null;
  if (originatorStakeholderId) {
    const stakeholderCheck = await query(
      `SELECT bs.id FROM business_stakeholders bs
       JOIN project_stakeholders ps ON ps.stakeholder_id = bs.id
       WHERE bs.id = $1 AND ps.project_id = $2`,
      [originatorStakeholderId, input.designProjectId]
    );
    if (stakeholderCheck.rows.length === 0) {
      throw new HttpError(400, 'Originator stakeholder not found in the specified project');
    }
  } else {
    const autoStakeholder = await query(
      `SELECT bs.id FROM business_stakeholders bs
       JOIN project_stakeholders ps ON ps.stakeholder_id = bs.id
       WHERE bs.linked_user_id = $1 AND ps.project_id = $2 LIMIT 1`,
      [user.userId, input.designProjectId]
    );
    if (autoStakeholder.rows.length > 0) {
      originatorStakeholderId = autoStakeholder.rows[0].id;
    }
  }

  if (!finalDesignerId && tags.length > 0) {
    const usersResult = await query(
      'SELECT id, role FROM users WHERE is_active = true AND tags && $1',
      [tags]
    );

    for (const assignee of usersResult.rows) {
      if (assignee.role === 'designer' && !finalDesignerId) finalDesignerId = assignee.id;
    }
  }

  if (finalDesignerId) {
    finalLeaderId = await resolveDesignerLeaderId(finalDesignerId);
  }

  const initialStatus = fullCycleDoc ? 'full_doc_ready' : analysisReport ? 'pending_review' : 'draft';
  const analysisDoc = analysisReport ? { content: analysisReport, generatedAt: new Date().toISOString() } : null;
  const fullCycleDocument = fullCycleDoc ? { content: fullCycleDoc, generatedAt: new Date().toISOString() } : null;

  const result = await query(
    `INSERT INTO requirements (
       title, description, requester_id, design_leader_id, designer_id, priority, status,
       deadline, analysis_document, full_cycle_document, tags, definition_id,
       definition_snapshot, prd_content, prd_file_url, prd_file_name, design_project_id, originator_stakeholder_id
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     RETURNING *`,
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
      definitionSnapshot?.id || null,
      definitionSnapshot || {},
      input.prdContent || null,
      input.prdFileUrl || null,
      input.prdFileName || null,
      input.designProjectId,
      originatorStakeholderId,
    ]
  );

  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, new_status, details)
     VALUES ($1, $2, $3, $4, $5)`,
    [result.rows[0].id, user.userId, 'create', initialStatus, { title }]
  );

  const created = await query(
    `SELECT r.*,
       req.display_name as requester_name,
       dl.display_name as design_leader_name,
       d.display_name as designer_name,
       origbs.name as originator_stakeholder_name
     FROM requirements r
     LEFT JOIN users req ON r.requester_id = req.id
     LEFT JOIN users dl ON r.design_leader_id = dl.id
     LEFT JOIN users d ON r.designer_id = d.id
     LEFT JOIN business_stakeholders origbs ON r.originator_stakeholder_id = origbs.id
     WHERE r.id = $1`,
    [result.rows[0].id]
  );

  await markRequirementProfilesDirtyBestEffort(result.rows[0].id, {
    sourceType: 'requirement',
    sourceId: result.rows[0].id,
    reason: 'requirement_created',
  });

  return attachRequirementCapabilities(created.rows[0], user);
}

export async function updateRequirementStatus(id: string, input: StatusUpdateInput, user: JWTPayload, userStakeholderProjectIds: string[] = []) {
  const oldResult = await query(
    `SELECT id, title, description, status, analysis_document, full_cycle_document, clarification_data, definition_snapshot, design_project_id, requester_id
     FROM requirements
     WHERE id = $1 AND deleted_at IS NULL`,
    [id]
  );
  if (oldResult.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  const oldRequirement = oldResult.rows[0];
  const oldStatus = oldRequirement.status as RequirementStatus;
  if (oldStatus === input.status) {
    return attachRequirementCapabilities(oldRequirement, user, userStakeholderProjectIds);
  }

  throwWorkflowViolation(getRequirementStatusTransitionViolation(oldRequirement, user, input.status, userStakeholderProjectIds));
  if (input.status === 'clarified') {
    assertRequiredClarificationComplete(oldRequirement);
  }

  const result = await query(
    'UPDATE requirements SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND deleted_at IS NULL RETURNING *',
    [input.status, id]
  );

  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, user.userId, 'status_change', oldStatus, input.status, { reason: input.reason }]
  );

  await markRequirementProfilesDirtyBestEffort(id, {
    sourceType: 'requirement',
    sourceId: id,
    reason: 'requirement_status_changed',
  });

  return attachRequirementCapabilities(result.rows[0], user, userStakeholderProjectIds);
}

export async function deleteRequirement(id: string, user: JWTPayload, userStakeholderProjectIds: string[] = []) {
  const result = await query('SELECT id, title, requester_id, status, design_project_id FROM requirements WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (result.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  const requirement = result.rows[0];
  if (!canDeleteRequirement(requirement, user, userStakeholderProjectIds)) {
    throw new HttpError(403, 'Not authorized');
  }

  const deleted = await query(
    `UPDATE requirements
     SET deleted_at = CURRENT_TIMESTAMP, deleted_by = $1, updated_at = CURRENT_TIMESTAMP
     WHERE id = $2 AND deleted_at IS NULL
     RETURNING id, title, status, deleted_at`,
    [user.userId, id]
  );
  if (deleted.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, details)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, user.userId, 'delete_requirement', requirement.status, { title: requirement.title }]
  );

  await markRequirementProfilesDirtyBestEffort(id, {
    sourceType: 'requirement',
    sourceId: id,
    reason: 'requirement_deleted',
  });

  return attachRequirementCapabilities(deleted.rows[0], user, userStakeholderProjectIds);
}

export async function restoreRequirement(id: string, user: JWTPayload) {
  if (!canRestoreDeletedRequirement(user)) {
    throw new HttpError(403, 'Not authorized');
  }

  const result = await query(
    'SELECT id, title, status FROM requirements WHERE id = $1 AND deleted_at IS NOT NULL',
    [id]
  );
  if (result.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  const requirement = result.rows[0];
  const restored = await query(
    `UPDATE requirements
     SET deleted_at = NULL, deleted_by = NULL, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND deleted_at IS NOT NULL
     RETURNING *`,
    [id]
  );
  if (restored.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, new_status, details)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, user.userId, 'restore_requirement', requirement.status, { title: requirement.title }]
  );

  await markRequirementProfilesDirtyBestEffort(id, {
    sourceType: 'requirement',
    sourceId: id,
    reason: 'requirement_restored',
  });

  return attachRequirementCapabilities(restored.rows[0], user);
}

export async function submitRequirementDesign(id: string, input: DesignSubmitInput, user: JWTPayload) {
  const oldResult = await query('SELECT status, designer_id FROM requirements WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (oldResult.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  const requirement = oldResult.rows[0];
  const oldStatus = requirement.status as RequirementStatus;
  throwWorkflowViolation(getRequirementDesignSubmissionViolation(requirement, user));

  const result = await query(
    `UPDATE requirements SET design_preview_url = $1, design_link = $2, status = 'design_review', updated_at = CURRENT_TIMESTAMP
     WHERE id = $3 AND deleted_at IS NULL RETURNING *`,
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

  await markRequirementProfilesDirtyBestEffort(id, {
    sourceType: 'activity_log',
    sourceId: id,
    reason: 'design_submitted',
  });

  return attachRequirementCapabilities(result.rows[0], user);
}

export async function saveRequirementClarification(
  id: string,
  clarificationData: Record<string, unknown>,
  user: JWTPayload
) {
  const oldResult = await query('SELECT clarification_data FROM requirements WHERE id = $1 AND deleted_at IS NULL', [id]);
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
     WHERE id = $2 AND deleted_at IS NULL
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

  await markRequirementProfilesDirtyBestEffort(id, {
    sourceType: 'requirement',
    sourceId: id,
    reason: 'clarification_updated',
  });

  return attachRequirementCapabilities(result.rows[0], user);
}

export async function generateRequirementAnalysis(id: string, user: JWTPayload, userStakeholderProjectIds: string[] = []) {
  const reqResult = await query('SELECT * FROM requirements WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (reqResult.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  const requirement = reqResult.rows[0];
  const oldStatus = requirement.status as RequirementStatus;
  throwWorkflowViolation(getRequirementAnalysisGenerationViolation(requirement, user, userStakeholderProjectIds));

  const reportMarkdown = await aiService.generateAnalysisReport(
    requirement.clarification_data || {},
    buildRequirementAIContext(requirement)
  );

  await query(
    `UPDATE requirements SET analysis_document = $1, status = 'pending_review', updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND deleted_at IS NULL`,
    [{ content: reportMarkdown, generatedAt: new Date().toISOString() }, id]
  );

  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, user.userId, 'generate_analysis', oldStatus, 'pending_review', {}]
  );

  await markRequirementProfilesDirtyBestEffort(id, {
    sourceType: 'requirement',
    sourceId: id,
    reason: 'analysis_generated',
  });

  await recordAnalysisReportSourcesBestEffort({
    requirementId: id,
    requirement,
    projectId: requirement.design_project_id || null,
    createdBy: user.userId,
  });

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

export async function generateRequirementFullCycleDocument(id: string, user: JWTPayload, userStakeholderProjectIds: string[] = []) {
  const reqResult = await query('SELECT * FROM requirements WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (reqResult.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  const requirement = reqResult.rows[0];
  const oldStatus = requirement.status as RequirementStatus;
  throwWorkflowViolation(getRequirementFullCycleGenerationViolation(requirement, user, userStakeholderProjectIds));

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
    `UPDATE requirements SET full_cycle_document = $1, status = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3 AND deleted_at IS NULL`,
    [fullCycleDoc, nextStatus, id]
  );

  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, user.userId, 'generate_full_cycle', oldStatus, nextStatus, {}]
  );

  await markRequirementProfilesDirtyBestEffort(id, {
    sourceType: 'requirement',
    sourceId: id,
    reason: 'full_cycle_generated',
  });

  await recordRecommendationSourcesBestEffort({
    requirementId: id,
    projectId: requirement.design_project_id || null,
    competitors,
    assets,
    createdBy: user.userId,
  });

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

  await markRequirementProfilesDirtyBestEffort(id, {
    sourceType: 'requirement_change',
    sourceId: result.rows[0].id,
    reason: 'requirement_change_added',
  });

  return attachRequirementCapabilities(result.rows[0], user);
}

export async function mergeRequirementChange(id: string, changeId: string, user: JWTPayload) {
  if (!canMergeRequirementChange(user)) {
    throw new HttpError(403, 'Not authorized');
  }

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

  await markRequirementProfilesDirtyBestEffort(id, {
    sourceType: 'requirement_change',
    sourceId: changeId,
    reason: 'requirement_change_merged',
  });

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

export async function assignRequirement(id: string, input: AssignRequirementInput, user: JWTPayload, userStakeholderProjectIds: string[] = []) {
  const reqResult = await query('SELECT status, requester_id, full_cycle_document, design_project_id FROM requirements WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (reqResult.rows.length === 0) {
    throw new HttpError(404, 'Requirement not found');
  }

  const requirement = reqResult.rows[0];

  const oldStatus = requirement.status as RequirementStatus;
  throwWorkflowViolation(getRequirementAssignmentViolation(requirement, user, userStakeholderProjectIds));
  const designLeaderId = await resolveDesignerLeaderId(input.designerId);

  const result = await query(
    `UPDATE requirements
     SET design_leader_id = COALESCE($1, design_leader_id),
         designer_id = COALESCE($2, designer_id),
         status = 'designing',
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $3 AND deleted_at IS NULL
     RETURNING *`,
    [designLeaderId, input.designerId, id]
  );

  await query(
    `INSERT INTO activity_logs (requirement_id, actor_id, action, old_status, new_status, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, user.userId, 'assign_designers', oldStatus, 'designing', { ...input, designLeaderId }]
  );

  await markRequirementProfilesDirtyBestEffort(id, {
    sourceType: 'requirement',
    sourceId: id,
    reason: 'requirement_assigned',
  });

  return result.rows[0];
}
