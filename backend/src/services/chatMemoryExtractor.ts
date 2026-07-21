import { aiService } from './ai';

export type ChatMemoryTargetScope = 'personal' | 'project' | 'candidate' | 'ignore';
export type ChatMemoryWritePolicy = 'auto' | 'confirm_required' | 'ignore';

export type ChatMemoryExtractionItem = {
  targetScope: ChatMemoryTargetScope;
  type: 'preference' | 'workflow' | 'decision' | 'risk' | 'insight';
  title: string;
  content: string;
  confidence: number;
  writePolicy: ChatMemoryWritePolicy;
};

export type ChatMemoryExtraction = {
  summary: string;
  entities: Record<string, unknown>;
  openThreads: string[];
  items: ChatMemoryExtractionItem[];
};

function clampConfidence(value: unknown) {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return 0.7;
  return Math.min(Math.max(parsed, 0), 1);
}

function extractJsonObject(content: string) {
  const trimmed = content.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) return trimmed;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) return trimmed.slice(start, end + 1);
  throw new Error('No JSON object found');
}

function normalizeItem(item: any): ChatMemoryExtractionItem | null {
  const targetScope = ['personal', 'project', 'candidate', 'ignore'].includes(item?.targetScope)
    ? item.targetScope
    : 'ignore';
  const type = ['preference', 'workflow', 'decision', 'risk', 'insight'].includes(item?.type)
    ? item.type
    : 'insight';
  const writePolicy = ['auto', 'confirm_required', 'ignore'].includes(item?.writePolicy)
    ? item.writePolicy
    : targetScope === 'candidate'
      ? 'confirm_required'
      : 'ignore';
  const title = String(item?.title || '').trim().slice(0, 255);
  const content = String(item?.content || '').trim();
  if (!title || !content) return null;
  return {
    targetScope,
    type,
    title,
    content,
    confidence: clampConfidence(item?.confidence),
    writePolicy,
  };
}

function fallbackExtraction(input: { userMessage: string; assistantMessage: string }): ChatMemoryExtraction {
  const text = input.userMessage.trim();
  const personalPatterns = [
    /我(?:更|比较)?(?:喜欢|倾向|习惯|希望|偏好)(.+)/,
    /以后(?:都|请)?(.+)/,
  ];
  const projectPatterns = [
    /(?:这个|当前)?项目(?:的)?(.+)/,
    /(?:我们|本项目)(?:决定|确认|目标是|需要)(.+)/,
  ];

  const items: ChatMemoryExtractionItem[] = [];
  for (const pattern of personalPatterns) {
    const match = text.match(pattern);
    if (match?.[0] && match[0].length >= 8) {
      items.push({
        targetScope: 'personal',
        type: 'preference',
        title: '用户偏好',
        content: match[0].slice(0, 500),
        confidence: 0.62,
        writePolicy: 'auto',
      });
      break;
    }
  }
  for (const pattern of projectPatterns) {
    const match = text.match(pattern);
    if (match?.[0] && match[0].length >= 10) {
      items.push({
        targetScope: 'project',
        type: /风险|担心|问题/.test(match[0]) ? 'risk' : 'insight',
        title: '项目事实',
        content: match[0].slice(0, 600),
        confidence: 0.62,
        writePolicy: 'auto',
      });
      break;
    }
  }

  return {
    summary: [text, input.assistantMessage.trim()].filter(Boolean).join('\n').slice(0, 1200),
    entities: {},
    openThreads: [],
    items,
  };
}

export async function extractChatMemory(input: {
  projectId?: string | null;
  userMessage: string;
  assistantMessage: string;
}): Promise<ChatMemoryExtraction> {
  const fallback = fallbackExtraction(input);
  if (process.env.AI_DISABLE_REMOTE === 'true') return fallback;

  try {
    const content = await aiService.chatCompletion([
      {
        role: 'system',
        content: [
          '你是 DesignOS 的记忆抽取器，只输出 JSON，不要输出解释。',
          '只抽取用户明确表达的信息。不要把 AI 推断当事实。',
          '完整工具报告、会议总结、Oxygen 查询结果不在这里处理，它们应该走候选记忆。',
          'targetScope 只能是 personal、project、candidate、ignore。',
          'writePolicy 只能是 auto、confirm_required、ignore。',
          'personal 只用于用户偏好、习惯、工作方式。',
          'project 只用于用户明确陈述的当前项目事实、决策、风险。',
          'candidate 只用于高影响但需要确认的 AI 推断。',
        ].join('\n'),
      },
      {
        role: 'user',
        content: JSON.stringify({
          projectId: input.projectId || null,
          userMessage: input.userMessage,
          assistantMessage: input.assistantMessage,
          outputSchema: {
            summary: 'string',
            entities: 'object',
            openThreads: ['string'],
            items: [{
              targetScope: 'personal|project|candidate|ignore',
              type: 'preference|workflow|decision|risk|insight',
              title: 'string',
              content: 'string',
              confidence: '0..1',
              writePolicy: 'auto|confirm_required|ignore',
            }],
          },
        }),
      },
    ], { temperature: 0, maxTokens: 900, timeoutMs: 12000 });

    const parsed = JSON.parse(extractJsonObject(content));
    const items = Array.isArray(parsed.items)
      ? parsed.items.map(normalizeItem).filter(Boolean) as ChatMemoryExtractionItem[]
      : [];
    return {
      summary: String(parsed.summary || fallback.summary).slice(0, 2000),
      entities: parsed.entities && typeof parsed.entities === 'object' ? parsed.entities : {},
      openThreads: Array.isArray(parsed.openThreads)
        ? parsed.openThreads.map((item: unknown) => String(item).trim()).filter(Boolean).slice(0, 10)
        : [],
      items,
    };
  } catch (err) {
    console.warn('[memory] chat extraction failed, using fallback:', err instanceof Error ? err.message : err);
    return fallback;
  }
}
