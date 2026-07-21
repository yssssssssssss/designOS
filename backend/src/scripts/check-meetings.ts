import assert from 'assert';
import { assembleManualTranscript } from '../modules/meetings/domain/transcriptAssembler';
import { extractSemanticEventsFromUtterances } from '../modules/meetings/application/semanticExtractor';
import {
  createEmptyMeetingState,
  reduceMeetingState,
} from '../modules/meetings/domain/meetingState';
import { createSuggestionFromEvent } from '../modules/meetings/domain/suggestionPolicy';
import { MeetingGoal } from '../modules/meetings/domain/types';
import {
  MEETING_GOAL_PRESETS,
  getMeetingGoalPreset,
  isMeetingGoalPresetKey,
} from '../modules/meetings/domain/meetingGoalPresets';
import {
  MEETING_RELATION_KINDS,
  resolveMeetingRelation,
} from '../modules/meetings/domain/meetingRelationMapping';

const createdAt = '2026-06-02T00:00:00.000Z';
const goal: MeetingGoal = {
  id: 'goal-1',
  projectId: 'designos',
  title: 'AI 会议工具 V0 评审',
  objective: '确认第一版离线文本 Lab 的交付范围',
  expectedOutputs: ['明确 V0 是否只做离线文本', '确认负责人和截止时间'],
  constraints: ['不接实时 ASR', '不写长期项目记忆'],
  openQuestions: [],
  successCriteria: ['能输出决策、行动项和待确认问题'],
  createdBy: 'user-1',
  createdAt,
};

const utterances = assembleManualTranscript({
  meetingId: 'meeting-1',
  speakerName: '产品',
  text: `
    我们先确认第一版只做离线文本 Lab。

    这个方向就这么定，先不接 Qwen ASR。

    张三负责下周五前完成离线 transcript 输入。

    风险是建议太多会打断会议。
  `,
  createdAt,
  idFactory: (index) => `utt-${index}`,
});

assert.equal(utterances.length, 4);
assert.equal(utterances[0].text, '我们先确认第一版只做离线文本 Lab。');
assert.equal(utterances[0].source, 'manual');
assert.equal(utterances[0].speakerSource, 'manual');
assert.equal(utterances[0].speakerConfidence, 1);
assert.equal(utterances[1].startedAtMs, 1000);

const unknownSpeakerUtterances = assembleManualTranscript({
  meetingId: 'meeting-1',
  text: '我负责下周五前完成接口。',
  createdAt,
  idFactory: (index) => `unknown-utt-${index}`,
});

assert.equal(unknownSpeakerUtterances[0].speakerSource, 'unknown');
assert.equal(unknownSpeakerUtterances[0].speakerConfidence, 0);

const unknownSpeakerEvents = extractSemanticEventsFromUtterances({
  meetingId: 'meeting-1',
  utterances: unknownSpeakerUtterances,
  createdAt,
  idFactory: (index) => `unknown-event-${index}`,
});
const unknownSpeakerAction = unknownSpeakerEvents.find((event) => event.type === 'action_item');
assert.ok(unknownSpeakerAction);
assert.equal(unknownSpeakerAction.metadata?.owner, undefined);
assert.equal(unknownSpeakerAction.metadata?.deadline, '下周五前');

const knownSpeakerEvents = extractSemanticEventsFromUtterances({
  meetingId: 'meeting-1',
  utterances: assembleManualTranscript({
    meetingId: 'meeting-1',
    speakerName: '张三',
    text: '我负责下周五前完成接口。',
    createdAt,
    idFactory: (index) => `known-utt-${index}`,
  }),
  createdAt,
  idFactory: (index) => `known-event-${index}`,
});
const knownSpeakerAction = knownSpeakerEvents.find((event) => event.type === 'action_item');
assert.ok(knownSpeakerAction);
assert.equal(knownSpeakerAction.metadata?.owner, '张三');
assert.equal(knownSpeakerAction.metadata?.deadline, '下周五前');

const events = extractSemanticEventsFromUtterances({
  meetingId: 'meeting-1',
  utterances,
  createdAt,
  idFactory: (index) => `event-${index}`,
});

assert.equal(events.some((event) => event.type === 'decision_candidate'), true);
assert.equal(events.some((event) => event.type === 'action_item'), true);
assert.equal(events.some((event) => event.type === 'risk'), true);

const state = reduceMeetingState(
  createEmptyMeetingState({
    meetingId: 'meeting-1',
    goalId: goal.id,
    updatedAt: createdAt,
  }),
  events,
  '2026-06-02T00:05:00.000Z'
);

assert.equal(state.decisionCandidates.length, 1);
assert.equal(state.actionItems.length, 1);
assert.equal(state.risks.length, 1);
assert.equal(state.actionItems[0].owner, '张三');
assert.equal(state.actionItems[0].deadline, '下周五前');

const evidenceState = reduceMeetingState(
  createEmptyMeetingState({
    meetingId: 'meeting-1',
    goalId: goal.id,
    updatedAt: createdAt,
  }),
  [{
    id: 'event-evidence-1',
    meetingId: 'meeting-1',
    utteranceIds: ['utt-1'],
    type: 'evidence_needed',
    summary: '需要查证竞品是否支持实时转写',
    confidence: 0.81,
    createdAt,
  }],
  '2026-06-02T00:06:00.000Z'
);

assert.equal(evidenceState.openQuestions.length, 1);
assert.equal(evidenceState.openQuestions[0].summary, '需要查证竞品是否支持实时转写');

const decisionEvent = events.find((event) => event.type === 'decision_candidate');
assert.ok(decisionEvent);

const suggestion = createSuggestionFromEvent({
  meetingId: 'meeting-1',
  goal,
  event: decisionEvent,
  state,
  createdAt,
  idFactory: () => 'sug-1',
});

assert.ok(suggestion);
assert.equal(suggestion.type, 'decision');
assert.equal(suggestion.status, 'pending');
assert.equal(suggestion.score >= 8, true);
assert.equal(suggestion.body.includes('owner'), true);
assert.equal(suggestion.body.includes('截止时间'), true);
assert.deepEqual(suggestion.relatedEvidenceIds, [decisionEvent.id]);

const riskEvent = events.find((event) => event.type === 'risk');
assert.ok(riskEvent);

const riskSuggestion = createSuggestionFromEvent({
  meetingId: 'meeting-1',
  goal,
  event: riskEvent,
  state,
  createdAt,
  idFactory: () => 'sug-risk-1',
});

assert.ok(riskSuggestion);
assert.equal(riskSuggestion.type, 'risk');
assert.deepEqual(riskSuggestion.relatedEvidenceIds, [riskEvent.id]);

const duplicateState = reduceMeetingState(state, events, '2026-06-02T00:06:00.000Z');
assert.equal(duplicateState.decisionCandidates.length, 1);
assert.equal(duplicateState.actionItems.length, 1);
assert.equal(duplicateState.risks.length, 1);

// Meeting goal presets: frozen, well-formed, uniquely keyed (ADR-MEETING-02).
assert.equal(MEETING_GOAL_PRESETS.length, 5);
const presetKeys = MEETING_GOAL_PRESETS.map((preset) => preset.key);
assert.equal(new Set(presetKeys).size, 5);
for (const preset of MEETING_GOAL_PRESETS) {
  assert.equal(preset.title.length > 0, true);
  assert.equal(preset.objective.length > 0, true);
  assert.equal(preset.expectedOutputs.length > 0, true);
  assert.equal(preset.successCriteria.length > 0, true);
}
assert.equal(isMeetingGoalPresetKey('design_review'), true);
assert.equal(isMeetingGoalPresetKey('not_a_preset'), false);
assert.equal(getMeetingGoalPreset('design_review')?.title, '方案评审');
assert.equal(getMeetingGoalPreset('nope'), undefined);
assert.throws(() => {
  (MEETING_GOAL_PRESETS as any).push({ key: 'x' });
});

// Meeting relation mapping (ADR-MEETING-03): the 7 UI semantics map deterministically
// to (memory_relations.relation_type, project_memories.status) — this contract is what
// the confirm route relies on.
assert.equal(MEETING_RELATION_KINDS.length, 7);
assert.throws(() => {
  (MEETING_RELATION_KINDS as any).push('bogus');
});
const relationExpectations = [
  { kind: 'continuation', relationType: 'supports', targetStatus: null, requiresTarget: true, writeRelation: true, audit: undefined },
  { kind: 'supplement', relationType: 'supports', targetStatus: null, requiresTarget: true, writeRelation: true, audit: undefined },
  { kind: 'revision', relationType: 'updates', targetStatus: null, requiresTarget: true, writeRelation: true, audit: undefined },
  { kind: 'replacement', relationType: 'replaces', targetStatus: 'superseded', requiresTarget: true, writeRelation: true, audit: 'memory_superseded' },
  { kind: 'withdrawal', relationType: 'contradicts', targetStatus: 'archived', requiresTarget: true, writeRelation: true, audit: 'memory_archived' },
  { kind: 'unresolved', relationType: undefined, targetStatus: null, requiresTarget: false, writeRelation: false, audit: undefined },
  { kind: 'needs_confirm', relationType: undefined, targetStatus: null, requiresTarget: false, writeRelation: false, audit: undefined },
] as const;
for (const expectation of relationExpectations) {
  const decision = resolveMeetingRelation(expectation.kind);
  assert.equal(decision.writeRelation, expectation.writeRelation, `${expectation.kind} writeRelation`);
  assert.equal(decision.relationType, expectation.relationType, `${expectation.kind} relationType`);
  assert.equal(decision.targetStatus, expectation.targetStatus, `${expectation.kind} targetStatus`);
  assert.equal(decision.requiresTarget, expectation.requiresTarget, `${expectation.kind} requiresTarget`);
  assert.equal(decision.auditEvent, expectation.audit, `${expectation.kind} auditEvent`);
}

console.log('meeting checks passed');
