import assert from 'assert';
import request from 'supertest';
import { app } from '../app';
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

    const goal = await api
      .post('/api/meetings/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId: 'designos',
        title: 'API smoke ASR 会议工具',
        objective: '验证 ASR partial/final 边界',
        expectedOutputs: ['partial 不入状态', 'final 进入稳定转写'],
        constraints: ['使用 mock ASR'],
        successCriteria: ['final 触发建议'],
      });

    assert.equal(goal.status, 201);
    createdGoalId = goal.body.data.id;

    const meeting = await api
      .post('/api/meetings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        goalId: goal.body.data.id,
        title: 'API smoke ASR 会议',
      });

    assert.equal(meeting.status, 201);
    createdMeetingId = meeting.body.data.id;

    const session = await api
      .post(`/api/meetings/${meeting.body.data.id}/asr/start`)
      .set('Authorization', `Bearer ${token}`)
      .send({ provider: 'mock' });

    assert.equal(session.status, 201);
    assert.equal(session.body.success, true);
    assert.equal(session.body.data.provider, 'mock');
    assert.equal(session.body.data.status, 'running');

    const partial = await api
      .post(`/api/meetings/${meeting.body.data.id}/asr/mock-frame`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'partial',
        text: '这个方向就这么',
        sequence: 1,
      });

    assert.equal(partial.status, 200);
    assert.equal(partial.body.success, true);
    assert.equal(partial.body.data.event.type, 'asr.partial');
    assert.equal(partial.body.data.result, null);

    const transcriptAfterPartial = await api
      .get(`/api/meetings/${meeting.body.data.id}/transcript`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(transcriptAfterPartial.status, 200);
    assert.equal(transcriptAfterPartial.body.data.length, 0);

    const stateAfterPartial = await api
      .get(`/api/meetings/${meeting.body.data.id}/state`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(stateAfterPartial.status, 200);
    assert.equal(stateAfterPartial.body.data.decisionCandidates.length, 0);

    const partialEvents = await api
      .get(`/api/meetings/${meeting.body.data.id}/events?type=asr.partial`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(partialEvents.status, 200);
    assert.equal(partialEvents.body.data.length, 1);
    assert.equal(partialEvents.body.data[0].payload.text, '这个方向就这么');

    const final = await api
      .post(`/api/meetings/${meeting.body.data.id}/asr/mock-frame`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'final',
        speakerName: '产品',
        text: '这个方向就这么定，先做实时 ASR 底座。',
        sequence: 2,
      });

    assert.equal(final.status, 201);
    assert.equal(final.body.success, true);
    assert.equal(final.body.data.event.type, 'asr.final');
    assert.equal(final.body.data.result.utterances.length, 1);
    assert.equal(final.body.data.result.utterances[0].source, 'asr_final');
    assert.equal(final.body.data.result.state.decisionCandidates.length, 1);
    assert.equal(final.body.data.result.suggestions.length >= 1, true);

    const transcriptAfterFinal = await api
      .get(`/api/meetings/${meeting.body.data.id}/transcript`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(transcriptAfterFinal.status, 200);
    assert.equal(transcriptAfterFinal.body.data.length, 1);
    assert.equal(transcriptAfterFinal.body.data[0].source, 'asr_final');

    const stopped = await api
      .post(`/api/meetings/${meeting.body.data.id}/asr/stop`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(stopped.status, 200);
    assert.equal(stopped.body.success, true);
    assert.equal(stopped.body.data.status, 'ended');
  } finally {
    if (createdMeetingId) {
      await query('DELETE FROM meetings WHERE id = $1', [createdMeetingId]);
    }
    if (createdGoalId) {
      await query('DELETE FROM meeting_goals WHERE id = $1', [createdGoalId]);
    }
  }

  console.log('meeting asr api checks passed');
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

