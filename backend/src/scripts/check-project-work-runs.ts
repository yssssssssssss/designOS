import assert from 'assert';
import {
  mapMeetingCandidateToWorkRun,
  mapResearchRunToWorkRun,
  mapToolRunToWorkRun,
} from '../services/projectWorkRunService';

const projectId = '11111111-1111-1111-1111-111111111111';

function main() {
  const toolRun = mapToolRunToWorkRun({
    id: 'tool-run-1',
    project_id: projectId,
    requirement_id: '22222222-2222-2222-2222-222222222222',
    command: '$research.persona',
    title: '用户画像研究',
    status: 'requires_confirmation',
    input: { text: '年轻家庭用户' },
    result: { summary: '已提取用户洞察。' },
    error: null,
    created_by: '33333333-3333-3333-3333-333333333333',
    created_at: '2026-07-21T08:00:00.000Z',
    updated_at: '2026-07-21T08:01:00.000Z',
    memory_candidate_count: 2,
    pending_memory_candidate_count: 1,
    confirmed_memory_candidate_count: 1,
    rejected_memory_candidate_count: 0,
  });

  assert.deepEqual(toolRun, {
    id: 'tool_run:tool-run-1',
    sourceId: 'tool-run-1',
    kind: 'tool_run',
    title: '用户画像研究',
    status: 'waiting_confirmation',
    projectId,
    requirementId: '22222222-2222-2222-2222-222222222222',
    triggeredBy: '33333333-3333-3333-3333-333333333333',
    createdAt: '2026-07-21T08:00:00.000Z',
    startedAt: '2026-07-21T08:00:00.000Z',
    completedAt: undefined,
    capabilityKey: '$research.persona',
    input: { text: '年轻家庭用户' },
    output: { summary: '已提取用户洞察。' },
    error: undefined,
    sourceLinks: [],
    memoryCandidateSummary: { total: 2, pending: 1, confirmed: 1, rejected: 0 },
    actions: {
      detail: `/projects/${projectId}/tools/runs/tool-run-1`,
      confirm: `/api/tools/runs/tool-run-1/confirm`,
    },
  });

  const researchRun = mapResearchRunToWorkRun({
    id: 'research-run-1',
    project_id: projectId,
    original_input: '调研目标用户的购买决策',
    task_type: 'user_research',
    status: 'plan_pending_confirmation',
    created_by: '33333333-3333-3333-3333-333333333333',
    created_at: '2026-07-21T08:00:00.000Z',
    updated_at: '2026-07-21T08:01:00.000Z',
    report_snapshot: null,
    orchestration_error: null,
  });

  assert.equal(researchRun.kind, 'research_run');
  assert.equal(researchRun.status, 'waiting_confirmation');
  assert.equal(researchRun.actions.detail, `/projects/${projectId}/research?runId=research-run-1`);
  assert.equal(researchRun.actions.confirm, undefined);

  const candidate = mapMeetingCandidateToWorkRun({
    id: 'meeting-candidate-1',
    project_id: projectId,
    requirement_id: null,
    meeting_id: 'meeting-1',
    type: 'action_item',
    title: '补充竞品验证',
    content: '下周前完成两家竞品的流程验证。',
    status: 'pending',
    created_by: '33333333-3333-3333-3333-333333333333',
    created_at: '2026-07-21T08:00:00.000Z',
    updated_at: '2026-07-21T08:01:00.000Z',
    confidence: 0.9,
  });

  assert.equal(candidate.kind, 'meeting_candidate');
  assert.equal(candidate.status, 'waiting_confirmation');
  assert.equal(candidate.actions.detail, '/meetings/meeting-1');
  assert.equal(candidate.actions.confirm, '/api/meetings/meeting-1/memory-updates/meeting-candidate-1/confirm');
  assert.equal(candidate.memoryCandidateSummary.pending, 1);

  const confirmedResearchRun = mapResearchRunToWorkRun({
    id: 'research-run-confirmed',
    project_id: projectId,
    original_input: '已确认计划',
    task_type: 'competitive_research',
    status: 'confirmed',
    created_by: '33333333-3333-3333-3333-333333333333',
    created_at: '2026-07-21T08:00:00.000Z',
    updated_at: '2026-07-21T08:01:00.000Z',
  });
  assert.equal(confirmedResearchRun.status, 'queued');
  assert.equal(confirmedResearchRun.startedAt, undefined);

  const supersededCandidate = mapMeetingCandidateToWorkRun({
    id: 'meeting-candidate-2',
    project_id: projectId,
    meeting_id: 'meeting-1',
    type: 'decision',
    title: '旧决策',
    content: '已被更新。',
    status: 'superseded',
    created_at: '2026-07-21T08:00:00.000Z',
    updated_at: '2026-07-21T08:01:00.000Z',
  });
  assert.equal(supersededCandidate.status, 'superseded');
  assert.equal(supersededCandidate.error, undefined);

  console.log('Project work run mapping passed');
}

main();
