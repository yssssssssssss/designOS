/**
 * T0 结构化输出地基:把"裸文本 LLM 调用"升级为"产出经 zod 校验的对象"。
 *
 * 现状(核验):services/ai.ts 的 chatCompletion 只返回 string,无 JSON mode / retry;
 * meetings 里靠 JSON.parse(extractJsonObject()) + zodSchema.parse() 手工兜。本函数把该范式
 * 抽成通用件,供用研段1(ResearchTask)/段2(decision_state/plan)/段4(report)复用。
 *
 * 契约:成功返回 T;LLM 输出不合规(解析失败或 schema 不过)自动重试 retries 次;
 * 仍失败抛 StructuredCompletionError,由上层降级 need_clarify。绝不返回半成品。
 */
import { z } from 'zod';
import { aiService } from '../../../services/ai';
import { extractJsonObject } from '../../../utils/extractJson';

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export type ChatCompletionFn = (
  messages: ChatMessage[],
  options?: { model?: string; temperature?: number; maxTokens?: number; provider?: string; timeoutMs?: number }
) => Promise<string>;

export interface StructuredCompletionOptions {
  /** 不合规时的额外重试次数,默认 1(总尝试 = retries + 1)。 */
  retries?: number;
  /** 注入 chatCompletion 以便测试;默认走 aiService.chatCompletion。 */
  chatCompletion?: ChatCompletionFn;
  model?: string;
  provider?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

/** 所有尝试都失败后抛出;携带最后一次原因,供上层判定降级。 */
export class StructuredCompletionError extends Error {
  readonly attempts: number;
  readonly lastCause: unknown;
  readonly category: 'provider' | 'schema';
  constructor(
    message: string,
    attempts: number,
    lastCause: unknown,
    category: 'provider' | 'schema'
  ) {
    super(message);
    this.name = 'StructuredCompletionError';
    this.attempts = attempts;
    this.lastCause = lastCause;
    this.category = category;
  }
}

function schemaErrorSummary(error: unknown) {
  if (error instanceof z.ZodError) {
    return error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('; ');
  }
  return 'response was not a valid JSON object';
}

export async function structuredCompletion<S extends z.ZodTypeAny>(
  messages: ChatMessage[],
  schema: S,
  options: StructuredCompletionOptions = {}
): Promise<z.output<S>> {
  const retries = options.retries ?? 1;
  const chat: ChatCompletionFn = options.chatCompletion || ((m, o) => aiService.chatCompletion(m, o));
  const callOptions = {
    model: options.model,
    provider: options.provider,
    temperature: options.temperature ?? 0,
    maxTokens: options.maxTokens,
    timeoutMs: options.timeoutMs,
  };

  let lastCause: unknown;
  let lastCategory: 'provider' | 'schema' = 'schema';
  let repairInstruction = '';
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const attemptMessages = repairInstruction
      ? [...messages, { role: 'system' as const, content: repairInstruction }]
      : messages;

    let content: string;
    try {
      content = await chat(attemptMessages, callOptions);
    } catch (err) {
      lastCause = err;
      lastCategory = 'provider';
      repairInstruction = '';
      continue;
    }

    try {
      const parsed = JSON.parse(extractJsonObject(content));
      return schema.parse(parsed);
    } catch (err) {
      lastCause = err;
      lastCategory = 'schema';
      repairInstruction = [
        '上一次输出未通过结构校验。请只返回修正后的 JSON 对象,不要添加 Markdown 或解释。',
        `校验问题:${schemaErrorSummary(err)}`,
      ].join('\n');
    }
  }
  const reason = lastCategory === 'provider'
    ? 'provider call failed'
    : schemaErrorSummary(lastCause);
  throw new StructuredCompletionError(
    `structuredCompletion failed after ${retries + 1} attempts: ${reason}`,
    retries + 1,
    lastCause,
    lastCategory
  );
}
