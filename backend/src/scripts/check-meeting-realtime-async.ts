import assert from 'assert';
import request from 'supertest';
import { app } from '../app';
import { realtimeMeetingService } from '../modules/meetings/application/realtimeMeetingService';
import { JWTPayload } from '../types';
import { pool, query } from '../utils/db';

process.env.AI_DISABLE_REMOTE = 'true';

async function main() {
  const api = request.agent(app);
  let createdMeetingId: string | undefined;
  let createdGoalId: string | undefined;

  try {
    const login = await api
      .post('/api/auth/login')
      .send({ username: 'admin', password: '1111' });

    assert.equal(login.status, 200);
    const token = login.body.data.token;
    const user: JWTPayload = {
      userId: login.body.data.user.id,
      username: login.body.data.user.username,
      role: login.body.data.user.role,
    };

    const goal = await api
      .post('/api/meetings/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId: 'designos',
        title: 'Realtime async ASR 会议工具',
        objective: '验证 ASR final 不被 AI 分析阻塞',
        expectedOutputs: ['final 立即进入会议记录', 'AI 分析异步返回'],
        constraints: ['partial 不入库'],
        successCriteria: ['会议记录先出现', '四象限随后更新'],
      });

    assert.equal(goal.status, 201);
    createdGoalId = goal.body.data.id;

    const meeting = await api
      .post('/api/meetings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        goalId: goal.body.data.id,
        title: 'Realtime async ASR 会议',
      });

    assert.equal(meeting.status, 201);
    createdMeetingId = meeting.body.data.id;

    const session = await api
      .post(`/api/meetings/${meeting.body.data.id}/asr/start`)
      .set('Authorization', `Bearer ${token}`)
      .send({ provider: 'qwen' });

    assert.equal(session.status, 201);
    assert.equal(session.body.data.provider, 'qwen');

    const final = await realtimeMeetingService.handleProviderAsrFrame(meeting.body.data.id, {
      provider: 'qwen',
      type: 'final',
      text: '这个方向就这么定，先把会议记录和 AI 分析拆成异步。',
      sequence: 1,
    }, user) as any;

    assert.equal(final.event.type, 'asr.final');
    assert.equal(final.analysisStatus, 'pending');
    assert.equal(final.utterances.length, 1);
    assert.equal(final.utterances[0].source, 'asr_final');
    assert.equal(final.result, undefined);

    const transcriptAfterFinal = await api
      .get(`/api/meetings/${meeting.body.data.id}/transcript`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(transcriptAfterFinal.status, 200);
    assert.equal(transcriptAfterFinal.body.data.length, 1);
    assert.equal(transcriptAfterFinal.body.data[0].source, 'asr_final');

    const stateBeforeAnalysis = await api
      .get(`/api/meetings/${meeting.body.data.id}/state`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(stateBeforeAnalysis.status, 200);
    assert.equal(stateBeforeAnalysis.body.data.decisionCandidates.length, 0);

    const analysis = await (realtimeMeetingService as any).analyzeRealtimeFinalTranscript(
      meeting.body.data.id,
      final.utterances,
      user
    );

    assert.equal(analysis.events.some((event: any) => event.type === 'decision_candidate'), true);
    assert.equal(analysis.state.decisionCandidates.length, 1);
    assert.equal(analysis.suggestions.length >= 1, true);

    await realtimeMeetingService.logRealtimeAnalysisError(
      meeting.body.data.id,
      'simulated analysis timeout',
      user
    );

    const sessionAfterAnalysisError = await query(
      `SELECT status FROM meeting_asr_sessions WHERE meeting_id = $1 ORDER BY started_at DESC LIMIT 1`,
      [meeting.body.data.id]
    );
    assert.equal(sessionAfterAnalysisError.rows[0].status, 'running');

    const secondFinal = await realtimeMeetingService.handleProviderAsrFrame(meeting.body.data.id, {
      provider: 'qwen',
      type: 'final',
      text: '补充一下，风险是模型超时不能阻塞后续转写。',
      sequence: 2,
    }, user) as any;

    assert.equal(secondFinal.event.type, 'asr.final');
    assert.equal(secondFinal.analysisStatus, 'pending');

    const fallbackSuggestions = await (realtimeMeetingService as any).createAnalysisFallbackSuggestions(
      meeting.body.data.id,
      secondFinal.utterances,
      'simulated analysis timeout',
      user
    );

    assert.equal(fallbackSuggestions.length >= 1, true);

    await realtimeMeetingService.markAsrSessionError(
      meeting.body.data.id,
      'simulated upstream close',
      user
    );

    const sessionAfterAsrError = await query(
      `SELECT status FROM meeting_asr_sessions WHERE meeting_id = $1 ORDER BY started_at DESC LIMIT 1`,
      [meeting.body.data.id]
    );
    assert.equal(sessionAfterAsrError.rows[0].status, 'error');

    const failedEvents = await realtimeMeetingService.listEvents(
      meeting.body.data.id,
      user,
      'ai.analysis.failed'
    );
    assert.equal(failedEvents.length >= 1, true);

    const asrErrorEvents = await realtimeMeetingService.listEvents(
      meeting.body.data.id,
      user,
      'asr.session.error'
    );
    assert.equal(asrErrorEvents.length, 1);
  } finally {
    if (createdMeetingId) {
      await query('DELETE FROM meetings WHERE id = $1', [createdMeetingId]);
    }
    if (createdGoalId) {
      await query('DELETE FROM meeting_goals WHERE id = $1', [createdGoalId]);
    }
  }

  console.log('meeting realtime async checks passed');
}

main()
  .then(async () => {
    await pool.end();
  })
  .catch(async (err) => {
    console.error(err);
    await pool.end();
    process.exit(1);
  });
