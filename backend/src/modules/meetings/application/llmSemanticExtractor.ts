import { z } from 'zod';
import { config } from '../../../config';
import { aiService } from '../../../services/ai';
import {
  MeetingGoal,
  MeetingState,
  ProgressChangeType,
  SemanticEvent,
  SemanticEventType,
  TranscriptUtterance,
} from '../domain/types';
import { extractSemanticEventsFromUtterances } from './semanticExtractor';

type ChatRole = 'system' | 'user';

interface ChatMessage {
  role: ChatRole;
  content: string;
}

interface ChatOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  provider?: string;
  timeoutMs?: number;
}

type ChatCompletion = (messages: ChatMessage[], options?: ChatOptions) => Promise<string>;

interface ExtractSemanticEventsForMeetingInput {
  meetingId: string;
  goal: MeetingGoal;
  state: MeetingState;
  utterances: TranscriptUtterance[];
  recentUtterances?: TranscriptUtterance[];
  createdAt: string;
  idFactory?: (index: number) => string;
  chatCompletion?: ChatCompletion;
  llmEnabled?: boolean;
}

const progressChangeTypeSchema = z.enum([
  'continuation',
  'supplement',
  'revision',
  'replacement',
  'withdrawal',
  'unresolved',
  'needs_confirm',
]);

const semanticEventTypeSchema = z.enum([
  'question',
  'decision_candidate',
  'confirmed_decision',
  'action_item',
  'risk',
  'evidence_needed',
]);

const llmMetadataSchema = z.object({
  owner: z.string().trim().min(1).max(120).optional(),
  deadline: z.string().trim().min(1).max(120).optional(),
  progressType: progressChangeTypeSchema.optional(),
}).strict();

const llmEventSchema = z.object({
  type: semanticEventTypeSchema,
  summary: z.string().trim().min(1).max(1000),
  confidence: z.coerce.number().min(0).max(1),
  utteranceIds: z.array(z.string().trim().min(1)).max(20).default([]),
  metadata: llmMetadataSchema.optional(),
}).strict();

const llmOutputSchema = z.object({
  events: z.array(llmEventSchema).max(20).default([]),
}).strict();

function fallbackToRuleExtractor(input: ExtractSemanticEventsForMeetingInput): SemanticEvent[] {
  return extractSemanticEventsFromUtterances({
    meetingId: input.meetingId,
    utterances: input.utterances,
    createdAt: input.createdAt,
    idFactory: input.idFactory,
  });
}

function shouldUseLlm(input: ExtractSemanticEventsForMeetingInput) {
  if (input.llmEnabled !== undefined) return input.llmEnabled;
  if (process.env.AI_DISABLE_REMOTE === 'true') return false;
  return config.meetingLlm.enabled;
}

function toPromptUtterance(utterance: TranscriptUtterance) {
  return {
    id: utterance.id,
    speakerName: utterance.speakerName || 'unknown',
    speakerSource: utterance.speakerSource,
    text: utterance.text,
  };
}

function buildMessages(input: ExtractSemanticEventsForMeetingInput): ChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        '你是会议语义结构化识别器。',
        '你的任务是从新增会议文本中抽取结构化语义事件。',
        '只输出 JSON，不要输出解释性文字，不要使用 Markdown。',
        '不要编造文本中没有出现的事实。',
        '不要生成建议卡片，不要总结整场会议。',
        '四象限输出由下游状态机完成：建议不是语义事件；你只识别能进入决策、行动、风险、待确认问题的数据。',
        '决策、行动、风险边界必须清晰：决策表示方向或结论，行动表示任务/负责人/截止时间，风险表示阻塞或不确定性。',
        '只处理 new_utterances 中的新信息，recent_window 和 meeting_state 只用于消歧。',
        '不确定时降低 confidence；低于 0.55 的事件可以不输出。',
        '事件类型只能是 question、decision_candidate、confirmed_decision、action_item、risk、evidence_needed。',
        'action_item 的 owner 和 deadline 只能在文本明确出现时写入 metadata。',
      ].join('\n'),
    },
    {
      role: 'user',
      content: JSON.stringify({
        output_schema: {
          events: [{
            type: 'decision_candidate | confirmed_decision | action_item | risk | question | evidence_needed',
            summary: '短句，保留关键业务语义',
            confidence: '0 到 1 的数字',
            utteranceIds: ['只能引用 new_utterances 中的 id'],
            metadata: {
              owner: '可选，仅 action_item 明确出现负责人时填写',
              deadline: '可选，仅 action_item 明确出现截止时间时填写',
            },
          }],
        },
        event_definitions: {
          question: '明确待确认问题或需要会议参与者回答的问题',
          decision_candidate: '出现倾向、方向、初步决定，但仍可能需要确认',
          confirmed_decision: '明确表达已经决定、确认、定下来',
          action_item: '出现任务、负责人、截止时间或交付物',
          risk: '出现依赖、排期、权限、数据、安全、预算、资源、阻塞等风险',
          evidence_needed: '提到数据、竞品、政策、技术限制等需要查证内容',
        },
        meeting_goal: {
          objective: input.goal.objective,
          expectedOutputs: input.goal.expectedOutputs,
          constraints: input.goal.constraints,
          openQuestions: input.goal.openQuestions,
          successCriteria: input.goal.successCriteria,
        },
        meeting_state: {
          currentTopic: input.state.currentTopic,
          openQuestions: input.state.openQuestions.map((item) => item.summary),
          decisionCandidates: input.state.decisionCandidates.map((item) => item.summary),
          confirmedDecisions: input.state.confirmedDecisions.map((item) => item.summary),
          actionItems: input.state.actionItems.map((item) => item.summary),
          risks: input.state.risks.map((item) => item.summary),
        },
        recent_window: (input.recentUtterances || []).slice(-8).map(toPromptUtterance),
        new_utterances: input.utterances.map(toPromptUtterance),
      }),
    },
  ];
}

function extractJsonObject(content: string) {
  const trimmed = content.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();

  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) return trimmed.slice(start, end + 1);

  return trimmed;
}

function toProgressChangeType(value: z.infer<typeof progressChangeTypeSchema> | undefined): ProgressChangeType | undefined {
  return value;
}

function toSemanticEventType(value: z.infer<typeof semanticEventTypeSchema>): SemanticEventType {
  return value;
}

function normalizeLlmEvents(
  input: ExtractSemanticEventsForMeetingInput,
  output: z.infer<typeof llmOutputSchema>
): SemanticEvent[] {
  const utteranceIds = new Set(input.utterances.map((utterance) => utterance.id));
  const fallbackUtteranceId = input.utterances[0]?.id;

  return output.events
    .filter((event) => event.confidence >= 0.55)
    .map((event, index) => {
      const relatedUtteranceIds = event.utteranceIds.filter((id) => utteranceIds.has(id));
      return {
        id: input.idFactory ? input.idFactory(index + 1) : `event_${Date.now()}_${index + 1}`,
        meetingId: input.meetingId,
        utteranceIds: relatedUtteranceIds.length > 0 ? relatedUtteranceIds : fallbackUtteranceId ? [fallbackUtteranceId] : [],
        type: toSemanticEventType(event.type),
        summary: event.summary,
        confidence: event.confidence,
        metadata: event.metadata ? {
          owner: event.metadata.owner,
          deadline: event.metadata.deadline,
          progressType: toProgressChangeType(event.metadata.progressType),
        } : undefined,
        createdAt: input.createdAt,
      };
    });
}

export async function extractSemanticEventsForMeeting(input: ExtractSemanticEventsForMeetingInput): Promise<SemanticEvent[]> {
  if (!shouldUseLlm(input)) return fallbackToRuleExtractor(input);

  try {
    const chatCompletion = input.chatCompletion || ((messages: ChatMessage[], options?: ChatOptions) => (
      aiService.chatCompletion(messages, options)
    ));
    const content = await chatCompletion(buildMessages(input), {
      provider: config.meetingLlm.provider,
      model: config.meetingLlm.model,
      temperature: 0,
      maxTokens: config.meetingLlm.maxTokens,
      timeoutMs: config.meetingLlm.timeoutMs,
    });
    const parsed = JSON.parse(extractJsonObject(content));
    const output = llmOutputSchema.parse(parsed);
    return normalizeLlmEvents(input, output);
  } catch (err) {
    if (!config.meetingLlm.fallbackRules) throw err;
    console.warn('[Meeting LLM] semantic extraction failed, falling back to rules:', err instanceof Error ? err.message : err);
    return fallbackToRuleExtractor(input);
  }
}
