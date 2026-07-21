import assert from 'assert';
import { extractSemanticEventsForMeeting } from '../modules/meetings/application/llmSemanticExtractor';
import { createEmptyMeetingState } from '../modules/meetings/domain/meetingState';
import { assembleManualTranscript } from '../modules/meetings/domain/transcriptAssembler';
import { MeetingGoal } from '../modules/meetings/domain/types';

const createdAt = '2026-06-03T00:00:00.000Z';
const meetingId = 'meeting-llm-1';
const goal: MeetingGoal = {
  id: 'goal-llm-1',
  projectId: 'designos',
  requirementId: null,
  title: 'AI 会议工具评审',
  objective: '确认实时语音会议工具的下一步开发范围',
  expectedOutputs: ['决策', '行动项', '风险'],
  constraints: ['不要让 AI 直接改写会议状态'],
  openQuestions: [],
  successCriteria: ['四象限能稳定显示结构化内容'],
  createdBy: 'user-1',
  createdAt,
};

const state = createEmptyMeetingState({ meetingId, goalId: goal.id, updatedAt: createdAt });

async function checkValidLlmJson() {
  const utterances = assembleManualTranscript({
    meetingId,
    speakerName: '产品',
    text: '这个方向先这么定，张三下周五前完成真机验证。',
    createdAt,
    idFactory: (index) => `utt-valid-${index}`,
  });

  const events = await extractSemanticEventsForMeeting({
    meetingId,
    goal,
    state,
    utterances,
    createdAt,
    llmEnabled: true,
    idFactory: (index: number) => `event-valid-${index}`,
    chatCompletion: async () => JSON.stringify({
      events: [
        {
          type: 'confirmed_decision',
          summary: '第一版先按当前方向推进',
          confidence: 0.91,
          utteranceIds: ['utt-valid-1'],
        },
        {
          type: 'action_item',
          summary: '张三下周五前完成真机验证',
          confidence: 0.88,
          utteranceIds: ['utt-valid-1'],
          metadata: {
            owner: '张三',
            deadline: '下周五前',
          },
        },
      ],
    }),
  });

  assert.equal(events.length, 2);
  assert.equal(events[0].id, 'event-valid-1');
  assert.equal(events[0].type, 'confirmed_decision');
  assert.equal(events[0].meetingId, meetingId);
  assert.deepEqual(events[0].utteranceIds, ['utt-valid-1']);
  assert.equal(events[1].type, 'action_item');
  assert.equal(events[1].metadata?.owner, '张三');
  assert.equal(events[1].metadata?.deadline, '下周五前');
}

async function checkInvalidJsonFallsBackToRules() {
  let calls = 0;
  const utterances = assembleManualTranscript({
    meetingId,
    text: '风险是权限申请可能卡住。',
    createdAt,
    idFactory: (index) => `utt-invalid-${index}`,
  });

  const events = await extractSemanticEventsForMeeting({
    meetingId,
    goal,
    state,
    utterances,
    createdAt,
    llmEnabled: true,
    idFactory: (index: number) => `event-invalid-${index}`,
    chatCompletion: async () => {
      calls += 1;
      return 'not json';
    },
  });

  assert.equal(calls, 1);
  assert.equal(events.some((event: { type: string }) => event.type === 'risk'), true);
}

async function checkDisabledLlmFallsBackWithoutCallingRemote() {
  const utterances = assembleManualTranscript({
    meetingId,
    text: '这个方向就这么定，先做实时转写。',
    createdAt,
    idFactory: (index) => `utt-disabled-${index}`,
  });

  const events = await extractSemanticEventsForMeeting({
    meetingId,
    goal,
    state,
    utterances,
    createdAt,
    llmEnabled: false,
    idFactory: (index: number) => `event-disabled-${index}`,
    chatCompletion: async () => {
      throw new Error('chatCompletion should not be called when LLM is disabled');
    },
  });

  assert.equal(events.some((event: { type: string }) => event.type === 'decision_candidate'), true);
}

async function checkPromptDefinesRealtimeQuadrantBoundaries() {
  const utterances = assembleManualTranscript({
    meetingId,
    text: '这个风险先记录，建议会后再确认降级方案。',
    createdAt,
    idFactory: (index) => `utt-prompt-${index}`,
  });
  let prompt = '';

  await extractSemanticEventsForMeeting({
    meetingId,
    goal,
    state,
    utterances,
    createdAt,
    llmEnabled: true,
    chatCompletion: async (messages) => {
      prompt = messages.map((message) => message.content).join('\n');
      return JSON.stringify({ events: [] });
    },
  });

  assert.equal(prompt.includes('四象限'), true);
  assert.equal(prompt.includes('建议不是语义事件'), true);
  assert.equal(prompt.includes('决策、行动、风险'), true);
}

async function main() {
  await checkValidLlmJson();
  await checkInvalidJsonFallsBackToRules();
  await checkDisabledLlmFallsBackWithoutCallingRemote();
  await checkPromptDefinesRealtimeQuadrantBoundaries();
  console.log('meeting llm semantic extractor checks passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
