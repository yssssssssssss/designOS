import { randomUUID } from 'crypto';
import { JWTPayload } from '../../../types';
import { query, transaction } from '../../../utils/db';
import { config } from '../../../config';
import { aiService } from '../../../services/ai';
import { createMemoryEvent } from '../../../services/memoryEvents';
import { buildMemoryContextPrompt } from '../../../services/memoryRetriever';
import { memoryEngine } from '../../../services/memoryEngine';
import { markRequirementProfilesDirtyBestEffort } from '../../person-profiles/application/personProfileService';
import { recordMeetingSummarySourcesBestEffort } from '../../../services/sourceService';
import { extractSemanticEventsForMeeting } from './llmSemanticExtractor';
import { createEmptyMeetingState, reduceMeetingState } from '../domain/meetingState';
import { createSuggestionFromEvent } from '../domain/suggestionPolicy';
import { assembleManualTranscript } from '../domain/transcriptAssembler';
import { shouldSuppressRealtimeDuplicate } from '../domain/transcriptDedupe';
import { MEETING_GOAL_PRESETS, isMeetingGoalPresetKey } from '../domain/meetingGoalPresets';
import {
  ExecutionStatusPatch,
  OutcomeMetadata,
  outcomeMetadataSchema,
} from '../domain/outcomeMetadata';
import {
  MEETING_RELATION_KINDS,
  MeetingRelationKind,
  resolveMeetingRelation,
} from '../domain/meetingRelationMapping';
import {
  AudioSource,
  MeetingGoal,
  MeetingState,
  SemanticEvent,
  SpeakerSource,
  SuggestionCard,
  SuggestionStatus,
  TranscriptUtterance,
} from '../domain/types';

export class MeetingServiceError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

interface CreateMeetingGoalInput {
  projectId?: string;
  requirementId?: string;
  title: string;
  objective: string;
  expectedOutputs: string[];
  constraints: string[];
  openQuestions: string[];
  successCriteria: string[];
  presetKey?: string;
  scheduledAt?: string;
  durationMinutes?: number;
}

interface EditMemoryUpdateInput {
  title?: string;
  content?: string;
  outcomeMetadata?: OutcomeMetadata;
}

interface ConfirmMemoryUpdateInput {
  relation?: {
    kind: MeetingRelationKind;
    targetProjectMemoryId?: string;
  };
}

interface CreateMeetingInput {
  goalId: string;
  title?: string;
}

interface ListMeetingsInput {
  requirementId?: string;
  page: number;
  limit: number;
}

interface ListRequirementMemoriesInput {
  requirementId: string;
  limit: number;
}

interface OfflineTranscriptInput {
  speakerName?: string;
  text: string;
}

interface RealtimeFinalTranscriptInput {
  speakerName?: string;
  speakerSource?: SpeakerSource;
  speakerConfidence?: number;
  audioSource?: AudioSource;
  text: string;
  startedAtMs?: number;
  endedAtMs?: number;
  confidence?: number;
}

type MeetingContextPack = {
  projectId?: string | null;
  requirementId?: string | null;
  requirement?: {
    id: string;
    title: string;
    status: string;
    tags: string[];
  } | null;
  assets: Array<{
    id: string;
    name: string;
    type: string;
    tags: string[];
  }>;
  competitors: Array<{
    id: string;
    name: string;
    platform: string;
    category?: string | null;
    tags: string[];
  }>;
  memoryContext?: string;
};

function canAccessMeetingEntity(row: { created_by: string; designer_id?: string | null }, user: JWTPayload) {
  if (user.role === 'admin' || user.role === 'design_leader') return true;
  if (user.role !== 'designer') return false;
  return row.created_by === user.userId || row.designer_id === user.userId;
}

function ensureMeetingFeatureRole(user: JWTPayload) {
  if (!['admin', 'design_leader', 'designer'].includes(user.role)) {
    throw new MeetingServiceError(403, 'Not authorized');
  }
}

function toGoal(row: any): MeetingGoal {
  return {
    id: row.id,
    projectId: row.project_id,
    requirementId: row.requirement_id,
    title: row.title,
    objective: row.objective,
    expectedOutputs: row.expected_outputs || [],
    constraints: row.constraints || [],
    openQuestions: row.open_questions || [],
    successCriteria: row.success_criteria || [],
    presetKey: row.preset_key ?? null,
    scheduledAt: row.scheduled_at instanceof Date ? row.scheduled_at.toISOString() : row.scheduled_at ?? null,
    durationMinutes: row.duration_minutes ?? null,
    createdBy: row.created_by,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

async function getGoalRowForUser(goalId: string, user: JWTPayload) {
  const result = await query(
    `SELECT g.*, r.designer_id
     FROM meeting_goals g
     LEFT JOIN requirements r ON g.requirement_id = r.id AND r.deleted_at IS NULL
     WHERE g.id = $1`,
    [goalId]
  );
  const goal = result.rows[0];
  if (!goal) throw new MeetingServiceError(404, 'Meeting goal not found');
  if (!canAccessMeetingEntity(goal, user)) throw new MeetingServiceError(403, 'Not authorized');
  return goal;
}

async function getMeetingRowForUser(meetingId: string, user: JWTPayload) {
  const result = await query(
    `SELECT m.*, r.designer_id
     FROM meetings m
     LEFT JOIN requirements r ON m.requirement_id = r.id AND r.deleted_at IS NULL
     WHERE m.id = $1`,
    [meetingId]
  );
  const meeting = result.rows[0];
  if (!meeting) throw new MeetingServiceError(404, 'Meeting not found');
  if (!canAccessMeetingEntity(meeting, user)) throw new MeetingServiceError(403, 'Not authorized');
  return meeting;
}

async function ensureRequirementCanBeLinked(requirementId: string, user: JWTPayload) {
  const result = await query(
    `SELECT id, designer_id
     FROM requirements
     WHERE id = $1 AND deleted_at IS NULL`,
    [requirementId]
  );
  const requirement = result.rows[0];
  if (!requirement) throw new MeetingServiceError(404, 'Requirement not found');
  if (user.role === 'designer' && requirement.designer_id !== user.userId) {
    throw new MeetingServiceError(403, 'Not authorized');
  }
}

async function getMeetingState(meetingId: string, goalId: string, updatedAt: string): Promise<MeetingState> {
  const result = await query('SELECT state FROM meeting_states WHERE meeting_id = $1', [meetingId]);
  if (result.rows[0]?.state) return result.rows[0].state as MeetingState;
  return createEmptyMeetingState({ meetingId, goalId, updatedAt });
}

async function saveMeetingState(state: MeetingState) {
  await query(
    `INSERT INTO meeting_states (meeting_id, goal_id, state, updated_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (meeting_id)
     DO UPDATE SET state = EXCLUDED.state, updated_at = EXCLUDED.updated_at`,
    [state.meetingId, state.goalId, JSON.stringify(state), state.updatedAt]
  );
}

async function insertUtterances(utterances: TranscriptUtterance[]) {
  for (const utterance of utterances) {
    await query(
      `INSERT INTO transcript_utterances
        (id, meeting_id, speaker_name, speaker_source, speaker_confidence, audio_source, text, started_at_ms, ended_at_ms, confidence, source, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        utterance.id,
        utterance.meetingId,
        utterance.speakerName || null,
        utterance.speakerSource,
        utterance.speakerConfidence,
        utterance.audioSource,
        utterance.text,
        utterance.startedAtMs,
        utterance.endedAtMs,
        utterance.confidence || null,
        utterance.source,
        utterance.createdAt,
      ]
    );
  }
}

async function insertEvents(events: SemanticEvent[]) {
  for (const event of events) {
    await query(
      `INSERT INTO semantic_events
        (id, meeting_id, utterance_ids, type, summary, confidence, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        event.id,
        event.meetingId,
        event.utteranceIds,
        event.type,
        event.summary,
        event.confidence,
        JSON.stringify(event.metadata || {}),
        event.createdAt,
      ]
    );
  }
}

async function insertSuggestions(suggestions: SuggestionCard[]) {
  const inserted: SuggestionCard[] = [];

  for (const suggestion of suggestions) {
    const existing = await query(
      `SELECT id FROM suggestion_cards
       WHERE meeting_id = $1 AND type = $2 AND title = $3 AND body = $4
       LIMIT 1`,
      [suggestion.meetingId, suggestion.type, suggestion.title, suggestion.body]
    );
    if (existing.rows[0]) continue;

    await query(
      `INSERT INTO suggestion_cards
        (id, meeting_id, type, title, body, suggested_question, related_evidence_ids, score, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        suggestion.id,
        suggestion.meetingId,
        suggestion.type,
        suggestion.title,
        suggestion.body,
        suggestion.suggestedQuestion || null,
        suggestion.relatedEvidenceIds,
        suggestion.score,
        suggestion.status,
        suggestion.createdAt,
      ]
    );
    inserted.push(suggestion);
  }

  return inserted;
}

function extractKeywords(...values: Array<unknown>) {
  const keywords = new Set<string>();
  const collect = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(collect);
      return;
    }
    if (typeof value !== 'string') return;
    value
      .toLowerCase()
      .split(/[\s,，.。;；!！?？、]+/)
      .map((item) => item.trim())
      .filter((item) => item.length >= 2)
      .forEach((item) => keywords.add(item));
  };

  values.forEach(collect);
  return Array.from(keywords).slice(0, 20);
}

async function buildMeetingContextPack(meeting: any, goal: MeetingGoal): Promise<MeetingContextPack> {
  let requirement: MeetingContextPack['requirement'] = null;

  if (meeting.requirement_id) {
    const requirementResult = await query(
      `SELECT id, title, status, tags
       FROM requirements
       WHERE id = $1 AND deleted_at IS NULL`,
      [meeting.requirement_id]
    );
    const row = requirementResult.rows[0];
    if (row) {
      requirement = {
        id: row.id,
        title: row.title,
        status: row.status,
        tags: row.tags || [],
      };
    }
  }

  const keywords = extractKeywords(
    meeting.project_id,
    goal.title,
    goal.objective,
    goal.expectedOutputs,
    goal.constraints,
    requirement?.title,
    requirement?.tags
  );
  const likePatterns = keywords.map((keyword) => `%${keyword}%`);

  const assetResult = keywords.length > 0
    ? await query(
      `SELECT id, name, type, tags
       FROM design_assets
       WHERE status = 'active'
       ORDER BY (
         (SELECT COUNT(*) FROM unnest(tags) AS t WHERE LOWER(t) = ANY($1::text[])) * 3 +
         CASE WHEN LOWER(name) = ANY($1::text[]) THEN 2 ELSE 0 END +
         CASE WHEN LOWER(metadata->>'description') LIKE ANY($2::text[]) THEN 1 ELSE 0 END
       ) DESC, created_at DESC
       LIMIT 5`,
      [keywords, likePatterns]
    )
    : await query(
      `SELECT id, name, type, tags
       FROM design_assets
       WHERE status = 'active'
       ORDER BY created_at DESC
       LIMIT 5`
    );

  const competitorResult = keywords.length > 0
    ? await query(
      `SELECT id, name, platform, category, tags
       FROM competitor_references
       WHERE status = 'active'
       ORDER BY (
         (SELECT COUNT(*) FROM unnest(tags) AS t WHERE LOWER(t) = ANY($1::text[])) * 3 +
         CASE WHEN LOWER(name) = ANY($1::text[]) THEN 2 ELSE 0 END +
         CASE WHEN LOWER(platform) = ANY($1::text[]) THEN 2 ELSE 0 END +
         CASE WHEN LOWER(description) LIKE ANY($2::text[]) THEN 1 ELSE 0 END
       ) DESC, created_at DESC
       LIMIT 5`,
      [keywords, likePatterns]
    )
    : await query(
      `SELECT id, name, platform, category, tags
       FROM competitor_references
       WHERE status = 'active'
       ORDER BY created_at DESC
       LIMIT 5`
    );

  return {
    projectId: meeting.project_id,
    requirementId: meeting.requirement_id,
    requirement,
    assets: assetResult.rows.map((row: any) => ({
      id: row.id,
      name: row.name,
      type: row.type,
      tags: row.tags || [],
    })),
    competitors: competitorResult.rows.map((row: any) => ({
      id: row.id,
      name: row.name,
      platform: row.platform,
      category: row.category,
      tags: row.tags || [],
    })),
  };
}

function buildFallbackSummaryText(state: MeetingState, context: MeetingContextPack) {
  const lines = [
    `本次会议形成 ${state.decisionCandidates.length + state.confirmedDecisions.length} 条决策线索、${state.actionItems.length} 个行动项、${state.risks.length} 个风险。`,
  ];

  if (context.requirement) {
    lines.push(`关联需求：${context.requirement.title}。`);
  }
  if (state.openQuestions.length > 0) {
    lines.push(`仍有 ${state.openQuestions.length} 个待确认问题需要后续跟进。`);
  }
  if (context.assets.length > 0 || context.competitors.length > 0) {
    lines.push(`已参考 DesignOS 上下文：${context.assets.length} 个设计资产、${context.competitors.length} 个竞品参考。`);
  }

  return lines.join('');
}

async function generateSummaryText(state: MeetingState, context: MeetingContextPack) {
  const fallback = buildFallbackSummaryText(state, context);
  if (process.env.AI_DISABLE_REMOTE === 'true' || !config.meetingLlm.enabled) return fallback;

  try {
    const content = await aiService.chatCompletion([
      {
        role: 'system',
        content: [
          '你是 DesignOS 会议总结助手。',
          '根据结构化会议状态生成一段简洁中文总结。',
          '不要编造未出现的事实，不要把待确认内容写成已确认事实。',
          '只输出总结正文，不要 Markdown。',
        ].join('\n'),
      },
      {
        role: 'user',
        content: JSON.stringify({
          state,
          context,
          memoryContext: context.memoryContext || null,
        }),
      },
    ], {
      provider: config.meetingLlm.provider,
      model: config.meetingLlm.model,
      temperature: 0,
      maxTokens: 600,
      timeoutMs: config.meetingLlm.timeoutMs,
    });
    return content.trim() || fallback;
  } catch (err) {
    console.warn('[Meeting Summary] LLM summary failed, falling back:', err instanceof Error ? err.message : err);
    return fallback;
  }
}

function buildMemoryCandidates(input: {
  meeting: any;
  state: MeetingState;
  user: JWTPayload;
}) {
  const candidates = [
    ...input.state.confirmedDecisions.map((item) => ({
      type: 'decision',
      title: '会议决策',
      content: item.summary,
      sourceIds: item.sourceEventIds,
      confidence: 0.9,
    })),
    ...input.state.decisionCandidates.map((item) => ({
      type: 'decision',
      title: '待确认决策',
      content: item.summary,
      sourceIds: item.sourceEventIds,
      confidence: 0.78,
    })),
    ...input.state.actionItems.map((item) => ({
      type: 'action_item',
      title: item.owner ? `行动项：${item.owner}` : '行动项',
      content: [item.summary, item.owner ? `负责人：${item.owner}` : '', item.deadline ? `截止：${item.deadline}` : '']
        .filter(Boolean)
        .join('；'),
      sourceIds: item.sourceEventIds,
      confidence: 0.84,
    })),
    ...input.state.risks.map((item) => ({
      type: 'risk',
      title: '会议风险',
      content: item.summary,
      sourceIds: item.sourceEventIds,
      confidence: 0.82,
    })),
  ];

  return candidates.map((candidate) => ({
    ...candidate,
    projectId: input.meeting.project_id,
    requirementId: input.meeting.requirement_id,
    meetingId: input.meeting.id,
    createdBy: input.user.userId,
  }));
}

async function insertMemoryCandidates(candidates: ReturnType<typeof buildMemoryCandidates>) {
  const inserted: any[] = [];

  for (const candidate of candidates) {
    const result = await query(
      `INSERT INTO meeting_memory_update_candidates
        (project_id, requirement_id, meeting_id, type, title, content, source_ids, confidence, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (meeting_id, type, title, content) DO NOTHING
       RETURNING *`,
      [
        candidate.projectId || null,
        candidate.requirementId || null,
        candidate.meetingId,
        candidate.type,
        candidate.title,
        candidate.content,
        candidate.sourceIds,
        candidate.confidence,
        candidate.createdBy,
      ]
    );
    if (result.rows[0]) {
      const row = result.rows[0];
      await createMemoryEvent({
        sourceType: 'meeting_candidate',
        sourceId: row.id,
        projectId: row.project_id,
        requirementId: row.requirement_id,
        meetingId: row.meeting_id,
        eventType: 'candidate_created',
        actorId: candidate.createdBy,
        payload: {
          type: row.type,
          title: row.title,
        },
      });
      inserted.push(row);
    }
  }

  return inserted;
}

async function getMemoryCandidateRowForUser(meetingId: string, updateId: string, user: JWTPayload) {
  await getMeetingRowForUser(meetingId, user);
  const result = await query(
    `SELECT *
     FROM meeting_memory_update_candidates
     WHERE id = $1 AND meeting_id = $2`,
    [updateId, meetingId]
  );
  if (!result.rows[0]) throw new MeetingServiceError(404, 'Memory update candidate not found');
  return result.rows[0];
}

function buildRealtimeFinalUtterance(
  meetingId: string,
  input: RealtimeFinalTranscriptInput,
  createdAt: string
): TranscriptUtterance {
  const textLengthMs = Math.max(800, input.text.trim().length * 120);
  const startedAtMs = input.startedAtMs ?? 0;
  const speakerName = input.speakerName?.trim() || undefined;
  const speakerSource = input.speakerSource || (speakerName ? 'manual' : 'unknown');

  return {
    id: randomUUID(),
    meetingId,
    speakerName,
    speakerSource,
    speakerConfidence: input.speakerConfidence ?? (speakerSource === 'unknown' ? 0 : 1),
    audioSource: input.audioSource || 'unknown',
    text: input.text.trim(),
    startedAtMs,
    endedAtMs: input.endedAtMs ?? startedAtMs + textLengthMs,
    confidence: input.confidence,
    source: 'asr_final',
    createdAt,
  };
}

async function analyzeStableUtterances(
  meetingId: string,
  utterances: TranscriptUtterance[],
  user: JWTPayload,
  createdAt: string
) {
  const meeting = await getMeetingRowForUser(meetingId, user);
  const goalRow = await getGoalRowForUser(meeting.goal_id, user);
  const goal = toGoal(goalRow);

  const currentState = await getMeetingState(meetingId, meeting.goal_id, createdAt);
  const events = await extractSemanticEventsForMeeting({
    meetingId,
    goal,
    state: currentState,
    utterances,
    createdAt,
    idFactory: () => randomUUID(),
  });
  await insertEvents(events);

  const state = reduceMeetingState(currentState, events, createdAt);
  await saveMeetingState(state);

  const suggestions = events
    .map((event) => createSuggestionFromEvent({
      meetingId,
      goal,
      event,
      state,
      createdAt,
      idFactory: () => randomUUID(),
    }))
    .filter((suggestion): suggestion is SuggestionCard => Boolean(suggestion));
  const insertedSuggestions = await insertSuggestions(suggestions);

  return { utterances, events, state, suggestions: insertedSuggestions };
}

async function processStableUtterances(meetingId: string, utterances: TranscriptUtterance[], user: JWTPayload, createdAt: string) {
  await insertUtterances(utterances);
  return analyzeStableUtterances(meetingId, utterances, user, createdAt);
}

async function shouldSuppressDuplicateFinalUtterance(utterance: TranscriptUtterance) {
  if (utterance.audioSource === 'unknown') return false;

  const result = await query(
    `SELECT text, audio_source, started_at_ms, ended_at_ms, confidence
     FROM transcript_utterances
     WHERE meeting_id = $1
       AND source = 'asr_final'
       AND audio_source <> $2
       AND audio_source <> 'unknown'
       AND (ABS(started_at_ms - $3) <= 2000 OR ABS(ended_at_ms - $4) <= 2000)
     ORDER BY created_at DESC
     LIMIT 5`,
    [utterance.meetingId, utterance.audioSource, utterance.startedAtMs, utterance.endedAtMs]
  );

  return result.rows.some((row) => shouldSuppressRealtimeDuplicate(utterance, {
    text: row.text,
    audioSource: row.audio_source,
    startedAtMs: row.started_at_ms,
    endedAtMs: row.ended_at_ms,
    confidence: row.confidence,
  }));
}

function buildAnalysisFallbackSuggestions(
  meetingId: string,
  utterances: TranscriptUtterance[],
  message: string,
  createdAt: string
): SuggestionCard[] {
  const text = utterances.map((utterance) => utterance.text).join(' ').trim();
  if (!text) return [];

  const snippet = text.length > 90 ? `${text.slice(0, 90)}...` : text;
  const hasRiskSignal = /风险|阻塞|延期|超时|失败|权限|依赖|不确定|卡住/.test(text);
  const hasDecisionSignal = /定|确认|决定|同意|就这么|方向/.test(text);

  if (hasRiskSignal) {
    return [{
      id: randomUUID(),
      meetingId,
      type: 'risk',
      title: '规则兜底：疑似风险',
      body: `AI 分析失败，但本段出现风险信号，建议人工确认影响范围和处理方式。原文：${snippet}`,
      suggestedQuestion: '刚才这段是否需要作为风险记录？如果是，负责人和降级方案是什么？',
      relatedEvidenceIds: [],
      score: 6,
      status: 'pending',
      createdAt,
    }];
  }

  return [{
    id: randomUUID(),
    meetingId,
    type: hasDecisionSignal ? 'decision' : 'clarification',
    title: hasDecisionSignal ? '规则兜底：疑似决策' : '规则兜底：人工确认',
    body: `本段已进入会议记录，但 AI 分析未完成，建议人工确认是否包含决策、行动项或风险。原文：${snippet}`,
    suggestedQuestion: `刚才这段是否包含需要记录的决策、行动或风险？失败原因：${message}`,
    relatedEvidenceIds: [],
    score: hasDecisionSignal ? 6 : 5,
    status: 'pending',
    createdAt,
  }];
}

const WORKSPACE_TRANSCRIPT_MAX = 300;
const WORKSPACE_SEMANTIC_EVENTS_LIMIT = 200;
const WORKSPACE_SUGGESTIONS_LIMIT = 200;
const WORKSPACE_MEMORY_UPDATES_LIMIT = 200;

interface WorkspaceSnapshotInput {
  transcriptLimit: number;
  before?: string;
}

function toSemanticEvent(row: any): SemanticEvent {
  return {
    id: row.id,
    meetingId: row.meeting_id,
    utteranceIds: row.utterance_ids || [],
    type: row.type,
    summary: row.summary,
    confidence: Number(row.confidence),
    metadata: row.metadata || {},
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

// Keyset pagination over transcript. Returns items oldest-first (display order);
// `nextBefore` is the id of the oldest returned utterance, used to load earlier pages.
async function loadTranscriptPage(meetingId: string, limit: number, before?: string) {
  const boundedLimit = Math.min(Math.max(limit, 1), WORKSPACE_TRANSCRIPT_MAX);
  const params: any[] = [meetingId];
  let cursorSql = '';
  if (before) {
    params.push(before);
    cursorSql = `AND (started_at_ms, created_at, id) < (
      SELECT started_at_ms, created_at, id
      FROM transcript_utterances
      WHERE id = $2 AND meeting_id = $1
    )`;
  }
  params.push(boundedLimit + 1);
  const result = await query(
    `SELECT * FROM transcript_utterances
     WHERE meeting_id = $1 ${cursorSql}
     ORDER BY started_at_ms DESC, created_at DESC, id DESC
     LIMIT $${params.length}`,
    params
  );

  const hasMore = result.rows.length > boundedLimit;
  const page = hasMore ? result.rows.slice(0, boundedLimit) : result.rows;
  const items = page.slice().reverse();
  const nextBefore = hasMore && items.length > 0 ? items[0].id : null;
  return { items, nextBefore };
}

export const meetingService = {
  async getWorkspaceSnapshot(meetingId: string, input: WorkspaceSnapshotInput, user: JWTPayload) {
    ensureMeetingFeatureRole(user);
    const meeting = await getMeetingRowForUser(meetingId, user);

    const [goalResult, transcript, eventsResult, state, suggestionsResult, summaryResult, memoryResult] =
      await Promise.all([
        query('SELECT * FROM meeting_goals WHERE id = $1', [meeting.goal_id]),
        loadTranscriptPage(meetingId, input.transcriptLimit, input.before),
        query(
          `SELECT * FROM semantic_events
           WHERE meeting_id = $1
           ORDER BY created_at DESC
           LIMIT $2`,
          [meetingId, WORKSPACE_SEMANTIC_EVENTS_LIMIT]
        ),
        getMeetingState(meetingId, meeting.goal_id, new Date().toISOString()),
        query(
          `SELECT * FROM suggestion_cards
           WHERE meeting_id = $1
           ORDER BY score DESC, created_at ASC
           LIMIT $2`,
          [meetingId, WORKSPACE_SUGGESTIONS_LIMIT]
        ),
        query(
          `SELECT * FROM meeting_summaries
           WHERE meeting_id = $1
           ORDER BY created_at DESC
           LIMIT 1`,
          [meetingId]
        ),
        query(
          `SELECT * FROM meeting_memory_update_candidates
           WHERE meeting_id = $1
           ORDER BY created_at DESC
           LIMIT $2`,
          [meetingId, WORKSPACE_MEMORY_UPDATES_LIMIT]
        ),
      ]);

    return {
      meeting,
      goal: goalResult.rows[0] ? toGoal(goalResult.rows[0]) : null,
      transcript,
      semanticEvents: eventsResult.rows.map(toSemanticEvent),
      state,
      suggestions: suggestionsResult.rows,
      summary: summaryResult.rows[0] || null,
      memoryUpdates: memoryResult.rows,
    };
  },

  async listMeetings(input: ListMeetingsInput, user: JWTPayload) {
    ensureMeetingFeatureRole(user);

    const params: any[] = [];
    let paramIdx = 1;
    const fromSql = `
      FROM meetings m
      LEFT JOIN meeting_goals g ON m.goal_id = g.id
      LEFT JOIN requirements r ON m.requirement_id = r.id AND r.deleted_at IS NULL
      LEFT JOIN users creator ON m.created_by = creator.id
    `;
    const whereSql: string[] = ['1 = 1'];

    if (user.role === 'designer') {
      whereSql.push(`(m.created_by = $${paramIdx} OR r.designer_id = $${paramIdx})`);
      params.push(user.userId);
      paramIdx++;
    }

    if (input.requirementId) {
      whereSql.push(`m.requirement_id = $${paramIdx++}`);
      params.push(input.requirementId);
    }

    const whereClause = `WHERE ${whereSql.join(' AND ')}`;

    const countResult = await query(`SELECT COUNT(*)::int AS total ${fromSql} ${whereClause}`, params);
    const total = countResult.rows[0]?.total || 0;
    const listParams = [...params, input.limit, (input.page - 1) * input.limit];

    const result = await query(
      `SELECT
          m.*,
          g.title AS goal_title,
          g.objective AS goal_objective,
          r.title AS requirement_title,
          r.status AS requirement_status,
          creator.display_name AS created_by_name,
          COALESCE(tu.utterance_count, 0)::int AS utterance_count,
          COALESCE(sc.suggestion_count, 0)::int AS suggestion_count,
          (
            COALESCE(jsonb_array_length(COALESCE(ms.state->'decisionCandidates', '[]'::jsonb)), 0)
            + COALESCE(jsonb_array_length(COALESCE(ms.state->'confirmedDecisions', '[]'::jsonb)), 0)
          )::int AS decision_count,
          COALESCE(jsonb_array_length(COALESCE(ms.state->'actionItems', '[]'::jsonb)), 0)::int AS action_count,
          COALESCE(jsonb_array_length(COALESCE(ms.state->'risks', '[]'::jsonb)), 0)::int AS risk_count,
          latest_summary.id AS summary_id,
          latest_summary.created_at AS summary_created_at
       ${fromSql}
       LEFT JOIN meeting_states ms ON ms.meeting_id = m.id
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS utterance_count
         FROM transcript_utterances tu
         WHERE tu.meeting_id = m.id
       ) tu ON true
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS suggestion_count
         FROM suggestion_cards sc
         WHERE sc.meeting_id = m.id
       ) sc ON true
       LEFT JOIN LATERAL (
         SELECT id, created_at
         FROM meeting_summaries summary
         WHERE summary.meeting_id = m.id
         ORDER BY summary.created_at DESC
         LIMIT 1
       ) latest_summary ON true
       ${whereClause}
       ORDER BY m.updated_at DESC, m.created_at DESC
       LIMIT $${paramIdx++} OFFSET $${paramIdx++}`,
      listParams
    );

    return {
      data: result.rows,
      meta: {
        total,
        page: input.page,
        limit: input.limit,
        totalPages: Math.ceil(total / input.limit),
      },
    };
  },

  async getGoalPresets(user: JWTPayload) {
    ensureMeetingFeatureRole(user);
    return MEETING_GOAL_PRESETS;
  },

  async createGoal(input: CreateMeetingGoalInput, user: JWTPayload) {
    ensureMeetingFeatureRole(user);
    if (input.presetKey && !isMeetingGoalPresetKey(input.presetKey)) {
      throw new MeetingServiceError(400, 'Unknown meeting goal preset');
    }
    if (input.requirementId) {
      await ensureRequirementCanBeLinked(input.requirementId, user);
    }

    const result = await query(
      `INSERT INTO meeting_goals
        (project_id, requirement_id, title, objective, expected_outputs, constraints, open_questions, success_criteria, preset_key, scheduled_at, duration_minutes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        input.projectId || null,
        input.requirementId || null,
        input.title,
        input.objective,
        input.expectedOutputs,
        input.constraints,
        input.openQuestions,
        input.successCriteria,
        input.presetKey || null,
        input.scheduledAt || null,
        input.durationMinutes ?? null,
        user.userId,
      ]
    );
    return result.rows[0];
  },

  async getGoal(goalId: string, user: JWTPayload) {
    ensureMeetingFeatureRole(user);
    return getGoalRowForUser(goalId, user);
  },

  async listRequirementMemories(input: ListRequirementMemoriesInput, user: JWTPayload) {
    ensureMeetingFeatureRole(user);
    await ensureRequirementCanBeLinked(input.requirementId, user);

    const result = await query(
      `SELECT
          pm.*,
          creator.display_name AS created_by_name,
          m.title AS meeting_title
       FROM project_memories pm
       LEFT JOIN users creator ON pm.created_by = creator.id
       LEFT JOIN meetings m ON pm.meeting_id = m.id
       WHERE pm.requirement_id = $1
       ORDER BY pm.created_at DESC
       LIMIT $2`,
      [input.requirementId, input.limit]
    );
    return result.rows;
  },

  async createMeeting(input: CreateMeetingInput, user: JWTPayload) {
    ensureMeetingFeatureRole(user);

    return transaction(async () => {
      const goal = await getGoalRowForUser(input.goalId, user);
      const result = await query(
        `INSERT INTO meetings (project_id, requirement_id, goal_id, title, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          goal.project_id || null,
          goal.requirement_id || null,
          goal.id,
          input.title || goal.title,
          user.userId,
        ]
      );
      const meeting = result.rows[0];
      const now = new Date().toISOString();
      const state = createEmptyMeetingState({ meetingId: meeting.id, goalId: goal.id, updatedAt: now });
      await saveMeetingState(state);
      return meeting;
    });
  },

  async getMeeting(meetingId: string, user: JWTPayload) {
    ensureMeetingFeatureRole(user);
    return getMeetingRowForUser(meetingId, user);
  },

  async getLatestSummary(meetingId: string, user: JWTPayload) {
    ensureMeetingFeatureRole(user);
    await getMeetingRowForUser(meetingId, user);

    const result = await query(
      `SELECT *
       FROM meeting_summaries
       WHERE meeting_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [meetingId]
    );
    return result.rows[0] || null;
  },

  async deleteMeeting(meetingId: string, user: JWTPayload) {
    ensureMeetingFeatureRole(user);
    await getMeetingRowForUser(meetingId, user);

    const result = await query(
      `DELETE FROM meetings
       WHERE id = $1
       RETURNING id`,
      [meetingId]
    );
    if (!result.rows[0]) throw new MeetingServiceError(404, 'Meeting not found');
    return { id: result.rows[0].id };
  },

  async processOfflineTranscript(meetingId: string, input: OfflineTranscriptInput, user: JWTPayload) {
    return transaction(async () => {
      const now = new Date().toISOString();
      const utterances = assembleManualTranscript({
        meetingId,
        speakerName: input.speakerName,
        text: input.text,
        createdAt: now,
        idFactory: () => randomUUID(),
      });
      return processStableUtterances(meetingId, utterances, user, now);
    });
  },

  async processRealtimeFinalTranscript(meetingId: string, input: RealtimeFinalTranscriptInput, user: JWTPayload) {
    return transaction(async () => {
      const now = new Date().toISOString();
      const utterances: TranscriptUtterance[] = [buildRealtimeFinalUtterance(meetingId, input, now)];
      return processStableUtterances(meetingId, utterances, user, now);
    });
  },

  async insertRealtimeFinalTranscript(meetingId: string, input: RealtimeFinalTranscriptInput, user: JWTPayload) {
    return transaction(async () => {
      await getMeetingRowForUser(meetingId, user);
      const now = new Date().toISOString();
      const utterance = buildRealtimeFinalUtterance(meetingId, input, now);
      const utterances: TranscriptUtterance[] = await shouldSuppressDuplicateFinalUtterance(utterance) ? [] : [utterance];
      await insertUtterances(utterances);
      return { utterances, createdAt: now };
    });
  },

  async analyzeRealtimeFinalUtterances(meetingId: string, utterances: TranscriptUtterance[], user: JWTPayload) {
    const now = new Date().toISOString();
    const meeting = await getMeetingRowForUser(meetingId, user);
    const goalRow = await getGoalRowForUser(meeting.goal_id, user);
    const goal = toGoal(goalRow);
    const currentState = await getMeetingState(meetingId, meeting.goal_id, now);

    const events = await extractSemanticEventsForMeeting({
      meetingId,
      goal,
      state: currentState,
      utterances,
      createdAt: now,
      idFactory: () => randomUUID(),
    });

    return transaction(async () => {
      await insertEvents(events);

      const state = reduceMeetingState(currentState, events, now);
      await saveMeetingState(state);

      const suggestions = events
        .map((event) => createSuggestionFromEvent({
          meetingId,
          goal,
          event,
          state,
          createdAt: now,
          idFactory: () => randomUUID(),
        }))
        .filter((suggestion): suggestion is SuggestionCard => Boolean(suggestion));
      const insertedSuggestions = await insertSuggestions(suggestions);

      return { utterances, events, state, suggestions: insertedSuggestions };
    });
  },

  async createAnalysisFallbackSuggestions(
    meetingId: string,
    utterances: TranscriptUtterance[],
    message: string,
    user: JWTPayload
  ) {
    await getMeetingRowForUser(meetingId, user);
    const createdAt = new Date().toISOString();
    const suggestions = buildAnalysisFallbackSuggestions(meetingId, utterances, message, createdAt);
    return insertSuggestions(suggestions);
  },

  async listTranscript(meetingId: string, user: JWTPayload) {
    await getMeetingRowForUser(meetingId, user);
    const result = await query(
      `SELECT * FROM transcript_utterances
       WHERE meeting_id = $1
       ORDER BY started_at_ms ASC, created_at ASC`,
      [meetingId]
    );
    return result.rows;
  },

  async getState(meetingId: string, user: JWTPayload) {
    const meeting = await getMeetingRowForUser(meetingId, user);
    return getMeetingState(meetingId, meeting.goal_id, new Date().toISOString());
  },

  async listSuggestions(meetingId: string, user: JWTPayload) {
    await getMeetingRowForUser(meetingId, user);
    const result = await query(
      `SELECT * FROM suggestion_cards
       WHERE meeting_id = $1
       ORDER BY score DESC, created_at ASC`,
      [meetingId]
    );
    return result.rows;
  },

  async updateSuggestion(meetingId: string, suggestionId: string, status: SuggestionStatus, user: JWTPayload) {
    await getMeetingRowForUser(meetingId, user);
    const result = await query(
      `UPDATE suggestion_cards
       SET status = $1
       WHERE id = $2 AND meeting_id = $3
       RETURNING *`,
      [status, suggestionId, meetingId]
    );
    if (!result.rows[0]) throw new MeetingServiceError(404, 'Suggestion not found');
    return result.rows[0];
  },

  async createSummary(meetingId: string, user: JWTPayload) {
    const meeting = await getMeetingRowForUser(meetingId, user);
    const goalRow = await getGoalRowForUser(meeting.goal_id, user);
    const goal = toGoal(goalRow);
    const state = await getMeetingState(meetingId, meeting.goal_id, new Date().toISOString());
    const context = await buildMeetingContextPack(meeting, goal);
    const memories = await memoryEngine.searchAndLog({
      projectId: meeting.project_id,
      text: [
        goal.title,
        goal.objective,
        ...state.decisionCandidates.map((item) => item.summary),
        ...state.confirmedDecisions.map((item) => item.summary),
        ...state.actionItems.map((item) => item.summary),
        ...state.risks.map((item) => item.summary),
        ...state.openQuestions,
      ].join('\n'),
      limit: 6,
      contextType: 'meeting',
      contextId: meetingId,
      user,
      reason: 'meeting_summary_context',
    });
    context.memoryContext = buildMemoryContextPrompt(memories);
    const summaryText = await generateSummaryText(state, context);
    const content = {
      summaryText,
      decisions: state.decisionCandidates,
      confirmedDecisions: state.confirmedDecisions,
      actionItems: state.actionItems,
      risks: state.risks,
      openQuestions: state.openQuestions,
      milestones: state.milestones,
      context,
      generatedAt: new Date().toISOString(),
    };

    const result = await transaction(async () => {
      const summary = await query(
        `INSERT INTO meeting_summaries (meeting_id, content, created_by)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [meetingId, JSON.stringify(content), user.userId]
      );
      await insertMemoryCandidates(buildMemoryCandidates({ meeting, state, user }));
      await query(`UPDATE meetings SET status = 'summarized' WHERE id = $1`, [meetingId]);
      return summary;
    });

    if (meeting.requirement_id) {
      await markRequirementProfilesDirtyBestEffort(meeting.requirement_id, {
        sourceType: 'meeting_summary',
        sourceId: result.rows[0].id,
        reason: 'meeting_summary_created',
      });
    }

    await recordMeetingSummarySourcesBestEffort({
      meetingId,
      projectId: meeting.project_id,
      state,
      createdBy: user.userId,
    });

    return result.rows[0];
  },

  async listMemoryUpdates(meetingId: string, user: JWTPayload) {
    await getMeetingRowForUser(meetingId, user);
    const result = await query(
      `SELECT *
       FROM meeting_memory_update_candidates
       WHERE meeting_id = $1
       ORDER BY created_at DESC`,
      [meetingId]
    );
    return result.rows;
  },

  async getBriefing(meetingId: string, user: JWTPayload) {
    ensureMeetingFeatureRole(user);
    const meeting = await getMeetingRowForUser(meetingId, user);
    const goalRow = await getGoalRowForUser(meeting.goal_id, user);
    const goal = toGoal(goalRow);

    const projectId = meeting.project_id;

    const [confirmedMemories, incompleteActions, unresolvedRisks, pendingCandidates, requirementChanges] =
      await Promise.all([
        projectId
          ? query(
            `SELECT id, type, title, content, metadata, created_at
             FROM project_memories
             WHERE project_id = $1 AND status = 'active'
             ORDER BY created_at DESC
             LIMIT 30`,
            [projectId]
          )
          : Promise.resolve({ rows: [] as any[] }),
        projectId
          ? query(
            `SELECT id, meeting_id, title, content, metadata, created_at
             FROM project_memories
             WHERE project_id = $1
               AND type = 'action_item'
               AND status = 'active'
               AND COALESCE(metadata->>'executionStatus', 'open') = 'open'
             ORDER BY metadata->>'dueAt' ASC NULLS LAST, created_at DESC
             LIMIT 20`,
            [projectId]
          )
          : Promise.resolve({ rows: [] as any[] }),
        projectId
          ? query(
            `SELECT id, meeting_id, title, content, created_at
             FROM project_memories
             WHERE project_id = $1 AND type = 'risk' AND status = 'active'
             ORDER BY created_at DESC
             LIMIT 20`,
            [projectId]
          )
          : Promise.resolve({ rows: [] as any[] }),
        projectId
          ? query(
            `SELECT id, meeting_id, type, title, created_at
             FROM meeting_memory_update_candidates
             WHERE project_id = $1 AND status = 'pending'
             ORDER BY created_at DESC
             LIMIT 20`,
            [projectId]
          )
          : Promise.resolve({ rows: [] as any[] }),
        meeting.requirement_id
          ? query(
            `SELECT id, title, status, priority, updated_at
             FROM requirements
             WHERE id = $1 AND deleted_at IS NULL`,
            [meeting.requirement_id]
          ).catch(() => ({ rows: [] as any[] }))
          : Promise.resolve({ rows: [] as any[] }),
      ]);

    return {
      generatedAt: new Date().toISOString(),
      meeting: {
        id: meeting.id,
        title: meeting.title,
        status: meeting.status,
        projectId: meeting.project_id,
        requirementId: meeting.requirement_id,
      },
      goal,
      confirmedMemories: confirmedMemories.rows,
      incompleteActions: incompleteActions.rows,
      unresolvedRisks: unresolvedRisks.rows,
      pendingCandidates: pendingCandidates.rows,
      requirementChanges: requirementChanges.rows,
    };
  },

  async getRelationCandidates(meetingId: string, user: JWTPayload) {
    ensureMeetingFeatureRole(user);
    const meeting = await getMeetingRowForUser(meetingId, user);
    if (!meeting.project_id) return { kinds: MEETING_RELATION_KINDS, candidates: [] };

    // Return all active project memories in the same project — the UI uses this as the
    // target picker. AI-only suggestions are not source of truth; the user picks.
    const result = await query(
      `SELECT id, type, title, content, status, created_at, metadata
       FROM project_memories
       WHERE project_id = $1 AND status = 'active'
       ORDER BY created_at DESC
       LIMIT 50`,
      [meeting.project_id]
    );
    return { kinds: MEETING_RELATION_KINDS, candidates: result.rows };
  },

  async confirmMemoryUpdate(
    meetingId: string,
    updateId: string,
    user: JWTPayload,
    input: ConfirmMemoryUpdateInput = {}
  ) {
    const candidate = await getMemoryCandidateRowForUser(meetingId, updateId, user);

    // Validate the relation choice before opening the transaction so bad input never
    // partially applies. The mapping table is the single source of truth for whether
    // a target is required and how the old memory transitions.
    let relationDecision = null as ReturnType<typeof resolveMeetingRelation> | null;
    let targetMemoryRow: any = null;
    if (input.relation) {
      relationDecision = resolveMeetingRelation(input.relation.kind);
      if (relationDecision.requiresTarget && !input.relation.targetProjectMemoryId) {
        throw new MeetingServiceError(400, 'targetProjectMemoryId is required for this relation');
      }
      if (input.relation.targetProjectMemoryId) {
        const targetResult = await query(
          `SELECT id, project_id FROM project_memories WHERE id = $1 LIMIT 1`,
          [input.relation.targetProjectMemoryId]
        );
        targetMemoryRow = targetResult.rows[0];
        if (!targetMemoryRow) {
          throw new MeetingServiceError(404, 'Target project memory not found');
        }
        // Cross-project relations are forbidden — an AI suggestion can never rope in
        // another project's memory into this project's timeline.
        if (candidate.project_id && targetMemoryRow.project_id !== candidate.project_id) {
          throw new MeetingServiceError(403, 'Target memory belongs to another project');
        }
      }
    }

    return transaction(async () => {
      const result = await query(
        `UPDATE meeting_memory_update_candidates
         SET status = 'confirmed',
             confirmed_by = $1,
             confirmed_at = CURRENT_TIMESTAMP,
             rejected_by = NULL,
             rejected_at = NULL
         WHERE id = $2 AND meeting_id = $3
         RETURNING *`,
        [user.userId, updateId, meetingId]
      );

      const existingMemory = await query(
        `SELECT id FROM project_memories WHERE source_candidate_id = $1 LIMIT 1`,
        [updateId]
      );

      // Copy the candidate's frozen outcome_metadata into the formal memory. After this
      // point project_memories.metadata is the single source of truth for execution
      // status / dueAt; the candidate outcome_metadata is a historical snapshot.
      const memoryMetadata = candidate.outcome_metadata || {};

      let memoryId = existingMemory.rows[0]?.id || null;
      if (!memoryId) {
        const insertedMemory = await query(
          `INSERT INTO project_memories
            (project_id, requirement_id, meeting_id, type, title, content, source_candidate_id, metadata, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id`,
          [
            candidate.project_id || null,
            candidate.requirement_id || null,
            meetingId,
            candidate.type,
            candidate.title,
            candidate.content,
            candidate.id,
            JSON.stringify(memoryMetadata),
            user.userId,
          ]
        );
        memoryId = insertedMemory.rows[0]?.id || null;
      } else {
        await query(
          `UPDATE project_memories SET metadata = $1 WHERE id = $2`,
          [JSON.stringify(memoryMetadata), memoryId]
        );
      }

      await createMemoryEvent({
        sourceType: 'meeting_candidate',
        sourceId: updateId,
        projectId: candidate.project_id,
        requirementId: candidate.requirement_id,
        meetingId,
        eventType: 'candidate_confirmed',
        actorId: user.userId,
        payload: {
          memoryId,
          memoryType: 'project_memory',
          type: candidate.type,
          title: candidate.title,
          metadata: memoryMetadata,
          relation: input.relation || null,
        },
      });

      if (memoryId) {
        await query(
          `
          INSERT INTO memory_relations
            (source_memory_type, source_memory_id, target_memory_type, target_memory_id, relation_type, project_id, created_by)
          VALUES ('project', $1, 'meeting_candidate', $2, 'derived_from', $3, $4)
          ON CONFLICT (source_memory_type, source_memory_id, target_memory_type, target_memory_id, relation_type)
          DO UPDATE SET project_id = EXCLUDED.project_id
          `,
          [memoryId, updateId, candidate.project_id || null, user.userId]
        );
      }

      // Apply the user-selected cross-meeting relation, if any.
      if (memoryId && relationDecision && input.relation) {
        if (relationDecision.writeRelation && targetMemoryRow) {
          await query(
            `
            INSERT INTO memory_relations
              (source_memory_type, source_memory_id, target_memory_type, target_memory_id, relation_type, project_id, created_by)
            VALUES ('project', $1, 'project', $2, $3, $4, $5)
            ON CONFLICT (source_memory_type, source_memory_id, target_memory_type, target_memory_id, relation_type)
            DO UPDATE SET project_id = EXCLUDED.project_id
            `,
            [memoryId, targetMemoryRow.id, relationDecision.relationType, candidate.project_id || null, user.userId]
          );
        }

        if (relationDecision.targetStatus && targetMemoryRow) {
          const nextStatus = relationDecision.targetStatus;
          if (nextStatus === 'superseded') {
            await query(
              `UPDATE project_memories SET status = $1, superseded_by = $2 WHERE id = $3`,
              [nextStatus, memoryId, targetMemoryRow.id]
            );
          } else {
            await query(
              `UPDATE project_memories SET status = $1 WHERE id = $2`,
              [nextStatus, targetMemoryRow.id]
            );
          }

          if (relationDecision.auditEvent) {
            await createMemoryEvent({
              sourceType: 'project_memory',
              sourceId: targetMemoryRow.id,
              projectId: candidate.project_id,
              meetingId,
              eventType: relationDecision.auditEvent,
              actorId: user.userId,
              payload: {
                relationKind: input.relation.kind,
                sourceCandidateId: updateId,
                nextMemoryId: memoryId,
              },
            });
          }
        }
      }

      return result.rows[0];
    });
  },

  async editMemoryUpdate(
    meetingId: string,
    updateId: string,
    input: EditMemoryUpdateInput,
    user: JWTPayload
  ) {
    const candidate = await getMemoryCandidateRowForUser(meetingId, updateId, user);
    if (candidate.status !== 'pending') {
      throw new MeetingServiceError(409, 'Only pending candidates can be edited');
    }

    // Validate outcome_metadata shape at the domain boundary; unknown keys are rejected.
    const nextMetadata = input.outcomeMetadata
      ? outcomeMetadataSchema.parse(input.outcomeMetadata)
      : candidate.outcome_metadata || {};

    const nextTitle = input.title?.trim() || candidate.title;
    const nextContent = input.content?.trim() || candidate.content;
    if (nextTitle.length > 255) {
      throw new MeetingServiceError(400, 'Title too long');
    }

    return transaction(async () => {
      const result = await query(
        `UPDATE meeting_memory_update_candidates
         SET title = $1,
             content = $2,
             outcome_metadata = $3,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $4 AND meeting_id = $5
         RETURNING *`,
        [nextTitle, nextContent, JSON.stringify(nextMetadata), updateId, meetingId]
      );

      await createMemoryEvent({
        sourceType: 'meeting_candidate',
        sourceId: updateId,
        projectId: candidate.project_id,
        requirementId: candidate.requirement_id,
        meetingId,
        eventType: 'candidate_edited',
        actorId: user.userId,
        payload: {
          type: candidate.type,
          previousTitle: candidate.title,
          nextTitle,
          metadata: nextMetadata,
        },
      });

      return result.rows[0];
    });
  },

  async updateExecutionStatus(
    meetingId: string,
    updateId: string,
    input: ExecutionStatusPatch,
    user: JWTPayload
  ) {
    const candidate = await getMemoryCandidateRowForUser(meetingId, updateId, user);
    if (candidate.type !== 'action_item') {
      throw new MeetingServiceError(400, 'Only action items support execution status');
    }
    if (candidate.status !== 'confirmed') {
      throw new MeetingServiceError(409, 'Candidate must be confirmed before updating execution status');
    }

    return transaction(async () => {
      // Merge into the formal memory's metadata (single source of truth). The candidate
      // outcome_metadata was frozen at confirmation and must not change here.
      const memory = await query(
        `SELECT id, metadata FROM project_memories
         WHERE source_candidate_id = $1
         LIMIT 1`,
        [updateId]
      );
      if (!memory.rows[0]) {
        throw new MeetingServiceError(404, 'Confirmed memory not found');
      }

      const currentMetadata = memory.rows[0].metadata || {};
      const nextMetadata = {
        ...currentMetadata,
        executionStatus: input.executionStatus,
        ...(input.resolution !== undefined ? { resolution: input.resolution } : {}),
        reviewedAt: input.reviewedAt || new Date().toISOString(),
      };

      const updated = await query(
        `UPDATE project_memories
         SET metadata = $1
         WHERE id = $2
         RETURNING *`,
        [JSON.stringify(nextMetadata), memory.rows[0].id]
      );

      await createMemoryEvent({
        sourceType: 'meeting_candidate',
        sourceId: updateId,
        projectId: candidate.project_id,
        requirementId: candidate.requirement_id,
        meetingId,
        eventType: 'candidate_edited',
        actorId: user.userId,
        payload: {
          type: 'execution_status_update',
          memoryId: memory.rows[0].id,
          from: currentMetadata.executionStatus || 'open',
          to: input.executionStatus,
          resolution: input.resolution,
        },
      });

      return updated.rows[0];
    });
  },

  async rejectMemoryUpdate(meetingId: string, updateId: string, user: JWTPayload) {
    const candidate = await getMemoryCandidateRowForUser(meetingId, updateId, user);
    return transaction(async () => {
      const result = await query(
        `UPDATE meeting_memory_update_candidates
         SET status = 'rejected',
             rejected_by = $1,
             rejected_at = CURRENT_TIMESTAMP
         WHERE id = $2 AND meeting_id = $3
         RETURNING *`,
        [user.userId, updateId, meetingId]
      );
      await createMemoryEvent({
        sourceType: 'meeting_candidate',
        sourceId: updateId,
        projectId: candidate.project_id,
        requirementId: candidate.requirement_id,
        meetingId,
        eventType: 'candidate_rejected',
        actorId: user.userId,
        payload: {
          type: candidate.type,
          title: candidate.title,
        },
      });
      return result.rows[0];
    });
  },
};
