import { query } from '../utils/db';
import { aiService, ChecklistItem } from './ai';
import { buildRequirementAIContext } from './requirementService';

export type ChatCompletionMessage = {
  role: string;
  content: string;
};

export type ProjectChatContextSource = {
  id: string;
  kind: string;
  title: string;
  summary?: string | null;
  url?: string | null;
};

function compactContext(value?: string | null) {
  const text = String(value || '').trim();
  return text.length > 12000 ? `${text.slice(0, 12000)}\n\n[内容过长，已截断]` : text;
}

function buildChecklistContext(clarificationData: Record<string, unknown>, checklistItems?: ChecklistItem[]) {
  let checklistContext = '';
  const evalResult = aiService.evaluateChecklist(clarificationData, checklistItems);

  if (evalResult.missing.length > 0 || evalResult.partial.length > 0) {
    checklistContext = '\n【检查清单评估结果】\n';

    if (evalResult.missing.length > 0) {
      checklistContext += '以下【必需】项尚未确认，请优先追问：\n';
      for (const item of evalResult.missing.filter((entry) => entry.required)) {
        checklistContext += `  - ${item.name}(${item.id})：${item.description}\n    示例：${item.example}\n`;
      }
    }

    if (evalResult.partial.length > 0) {
      checklistContext += '以下项信息不完整，需要补充：\n';
      for (const item of evalResult.partial) {
        checklistContext += `  - ${item.name}(${item.id})\n`;
      }
    }
  }

  return checklistContext;
}

export async function buildProjectChatMessages(
  designProjectId: string | null,
  messages: ChatCompletionMessage[]
) {
  if (!designProjectId) return messages;

  const projectResult = await query(
    `
    SELECT p.name, p.description, p.stage, p.status,
      owner.display_name AS owner_name,
      t.name AS team_name
    FROM design_projects p
    LEFT JOIN users owner ON p.owner_id = owner.id
    LEFT JOIN teams t ON p.team_id = t.id
    WHERE p.id = $1
    `,
    [designProjectId]
  );
  const project = projectResult.rows[0];
  if (!project) return messages;

  return [
    {
      role: 'system',
      content: [
        '你是 DesignOS 的项目 AI 助手。普通对话只使用轻量项目信息和当前对话，不主动总结项目资料、记忆、工具结果或会议记录。',
        '如果用户需要读取完整项目上下文，请提示其显式调用 $project.context、$project.sources、$project.gaps 或 $project.next。',
        '不要声称已经读取、写入或确认项目记忆；不要把候选资料当作正式结论。',
        '',
        `当前项目：${project.name}`,
        `阶段：${project.stage}；状态：${project.status}`,
        project.owner_name ? `负责人：${project.owner_name}` : '',
        project.team_name ? `团队：${project.team_name}` : '',
        project.description ? `项目描述：${compactContext(project.description)}` : '',
      ].filter(Boolean).join('\n'),
    },
    ...messages,
  ];
}

export async function listRecentProjectChatSources(
  designProjectId: string | null,
  limit = 5
): Promise<ProjectChatContextSource[]> {
  if (!designProjectId) return [];

  const result = await query(
    `
    SELECT id, source_kind, source_title, summary, source_url
    FROM project_sources
    WHERE project_id = $1
      AND status = 'active'
    ORDER BY created_at DESC
    LIMIT $2
    `,
    [designProjectId, limit]
  );

  return result.rows.map((row: any) => ({
    id: row.id,
    kind: row.source_kind,
    title: row.source_title,
    summary: row.summary || null,
    url: row.source_url || null,
  }));
}

export async function buildInitialClarificationMessage(requirementId: string | null) {
  if (!requirementId) return '请先描述你的设计需求，我会逐步帮你澄清目标、用户、场景和约束。';

  const reqResult = await query(
    'SELECT title, description, clarification_data, definition_snapshot, prd_content FROM requirements WHERE id = $1 AND deleted_at IS NULL',
    [requirementId]
  );
  const requirement = reqResult.rows[0];
  if (!requirement) return '请先描述你的设计需求，我会逐步帮你澄清目标、用户、场景和约束。';

  const analysis = await aiService.analyzeRequirement(
    requirement.title,
    requirement.description,
    requirement.clarification_data || {},
    buildRequirementAIContext(requirement)
  );
  const question = analysis.questions?.[0];
  if (!question) return '当前信息已经比较完整。还有哪些业务目标、用户场景或设计约束需要补充？';

  const options = question.options?.length
    ? `\n\n参考选项：\n${question.options.map((option: string) => `- ${option}`).join('\n')}`
    : '';
  return `${question.question}${options}`;
}

export async function buildClarificationMessages(
  requirementId: string | null,
  messages: ChatCompletionMessage[]
) {
  if (!requirementId) return messages;

  const reqResult = await query(
    'SELECT clarification_data, definition_snapshot, prd_content FROM requirements WHERE id = $1 AND deleted_at IS NULL',
    [requirementId]
  );
  const requirement = reqResult.rows[0];
  const clarificationData = requirement?.clarification_data || {};
  const aiContext = buildRequirementAIContext(requirement || {});
  const checklistContext = buildChecklistContext(clarificationData, aiContext.checklistItems || undefined);
  const definitionContext = [
    aiContext.definitionName ? `需求定义名称：${aiContext.definitionName}` : '',
    aiContext.definitionContent ? `设计侧需求定义：\n${compactContext(aiContext.definitionContent)}` : '',
    aiContext.prdContent ? `产品 PRD / 补充材料：\n${compactContext(aiContext.prdContent)}` : '',
  ].filter(Boolean).join('\n\n');
  const contextPrompt = `已收集信息：${JSON.stringify(clarificationData, null, 2)}\n\n检查清单定义：\n${aiService.formatChecklistPrompt(aiContext.checklistItems)}${definitionContext ? `\n\n${definitionContext}` : ''}${checklistContext}`;

  const nextMessages = [...messages];
  nextMessages.unshift({ role: 'system', content: aiService.getClarificationSystemPrompt() });
  if (Object.keys(clarificationData).length > 0 || checklistContext) {
    nextMessages.unshift({ role: 'system', content: contextPrompt });
  }

  return nextMessages;
}

export async function saveClarificationInteraction(
  requirementId: string | null,
  userContent: string,
  aiContent: string
) {
  if (!requirementId) return;

  const reqResult = await query(
    'SELECT clarification_data FROM requirements WHERE id = $1 AND deleted_at IS NULL',
    [requirementId]
  );
  if (reqResult.rows.length === 0) return;

  const currentData = reqResult.rows[0].clarification_data || {};
  const interaction = {
    user: userContent,
    ai: aiContent,
    at: new Date().toISOString(),
  };
  const previousInteractions = Array.isArray(currentData.chatInteractions)
    ? currentData.chatInteractions
    : [];
  const updatedData = {
    ...currentData,
    lastInteraction: interaction,
    chatInteractions: [...previousInteractions, interaction].slice(-50),
  };

  await query(
    'UPDATE requirements SET clarification_data = $1 WHERE id = $2 AND deleted_at IS NULL',
    [updatedData, requirementId]
  );
}
