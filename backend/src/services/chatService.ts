import { query } from '../utils/db';
import { aiService } from './ai';

export type ChatCompletionMessage = {
  role: string;
  content: string;
};

function buildChecklistContext(clarificationData: Record<string, unknown>) {
  let checklistContext = '';
  const evalResult = aiService.evaluateChecklist(clarificationData);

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

export async function buildInitialClarificationMessage(requirementId: string | null) {
  if (!requirementId) return '请先描述你的设计需求，我会逐步帮你澄清目标、用户、场景和约束。';

  const reqResult = await query('SELECT title, description, clarification_data FROM requirements WHERE id = $1', [requirementId]);
  const requirement = reqResult.rows[0];
  if (!requirement) return '请先描述你的设计需求，我会逐步帮你澄清目标、用户、场景和约束。';

  const analysis = await aiService.analyzeRequirement(
    requirement.title,
    requirement.description,
    requirement.clarification_data || {}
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

  const reqResult = await query('SELECT clarification_data FROM requirements WHERE id = $1', [requirementId]);
  const requirement = reqResult.rows[0];
  const clarificationData = requirement?.clarification_data || {};
  const checklistContext = buildChecklistContext(clarificationData);
  const contextPrompt = `已收集信息：${JSON.stringify(clarificationData, null, 2)}\n\n检查清单定义：\n${aiService.formatChecklistPrompt()}${checklistContext}`;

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

  const reqResult = await query('SELECT clarification_data FROM requirements WHERE id = $1', [requirementId]);
  if (reqResult.rows.length === 0) return;

  const currentData = reqResult.rows[0].clarification_data || {};
  const updatedData = {
    ...currentData,
    lastInteraction: {
      user: userContent,
      ai: aiContent,
      at: new Date().toISOString(),
    },
  };

  await query(
    'UPDATE requirements SET clarification_data = $1 WHERE id = $2',
    [updatedData, requirementId]
  );
}
