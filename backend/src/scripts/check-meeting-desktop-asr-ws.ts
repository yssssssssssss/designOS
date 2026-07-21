import assert from 'assert';
import http from 'http';
import request from 'supertest';
import WebSocket from 'ws';
import { app } from '../app';
import {
  attachMeetingDesktopAsrSocket,
  DesktopAudioSource,
  DesktopRealtimeAsrAdapter,
  DesktopRealtimeAsrAdapterOptions,
} from '../modules/meetings/transport/meetingDesktopAsrSocket';
import { pool, query } from '../utils/db';

process.env.AI_DISABLE_REMOTE = 'true';

class FakeDesktopAsrAdapter implements DesktopRealtimeAsrAdapter {
  private closed = false;
  private emitted = false;

  constructor(
    private readonly source: DesktopAudioSource,
    private readonly options: DesktopRealtimeAsrAdapterOptions
  ) {}

  connect() {
    setTimeout(() => {
      if (!this.closed) this.options.onReady?.();
    }, 10);
  }

  sendAudioFrame(frame: Buffer) {
    if (this.closed || this.emitted || frame.length === 0) return;
    this.emitted = true;
    const text = this.source === 'microphone'
      ? '我确认先推进桌面双路音频。'
      : '对方同意本周先完成后端双路验证。';
    void this.options.onFrame({
      type: 'final',
      text,
      confidence: this.source === 'microphone' ? 0.94 : 0.91,
      startedAtMs: this.source === 'microphone' ? 0 : 300,
      endedAtMs: this.source === 'microphone' ? 1800 : 2300,
    });
  }

  close() {
    this.closed = true;
  }
}

class FaultySystemDesktopAsrAdapter implements DesktopRealtimeAsrAdapter {
  private closed = false;
  private emitted = false;

  constructor(
    private readonly source: DesktopAudioSource,
    private readonly options: DesktopRealtimeAsrAdapterOptions
  ) {}

  connect() {
    setTimeout(() => {
      if (this.closed) return;
      if (this.source === 'system') {
        this.options.onError?.('system audio unavailable');
        return;
      }
      this.options.onReady?.();
    }, 10);
  }

  sendAudioFrame(frame: Buffer) {
    if (this.closed || this.source !== 'microphone' || this.emitted || frame.length === 0) return;
    this.emitted = true;
    void this.options.onFrame({
      type: 'final',
      text: '系统音频失败时麦克风仍然继续。',
      confidence: 0.93,
      startedAtMs: 0,
      endedAtMs: 1800,
    });
  }

  close() {
    this.closed = true;
  }
}

class DuplicateDesktopAsrAdapter implements DesktopRealtimeAsrAdapter {
  private closed = false;
  private emitted = false;

  constructor(
    private readonly source: DesktopAudioSource,
    private readonly options: DesktopRealtimeAsrAdapterOptions
  ) {}

  connect() {
    setTimeout(() => {
      if (!this.closed) this.options.onReady?.();
    }, 10);
  }

  sendAudioFrame(frame: Buffer) {
    if (this.closed || this.emitted || frame.length === 0) return;
    this.emitted = true;
    void this.options.onFrame({
      type: 'final',
      text: this.source === 'microphone'
        ? '我们确认先推进桌面双路音频。'
        : '我们确认，先推进桌面双路音频',
      confidence: this.source === 'microphone' ? 0.96 : 0.91,
      startedAtMs: this.source === 'microphone' ? 1000 : 1200,
      endedAtMs: this.source === 'microphone' ? 2600 : 2800,
    });
  }

  close() {
    this.closed = true;
  }
}

function listen(server: http.Server) {
  return new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Failed to allocate test server port'));
        return;
      }
      resolve(address.port);
    });
  });
}

function closeServer(server: http.Server) {
  return new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

function buildAudioFrame(source: DesktopAudioSource, timestampMs: number, payload: Buffer) {
  const frame = Buffer.alloc(9 + payload.length);
  frame.writeUInt8(source === 'microphone' ? 1 : 2, 0);
  frame.writeBigUInt64BE(BigInt(timestampMs), 1);
  payload.copy(frame, 9);
  return frame;
}

async function collectDesktopMessages(url: string, expectedAnalysisCount = 2, expectedFinalCount = 2) {
  const ws = new WebSocket(url);
  const messages: any[] = [];

  return new Promise<any[]>((resolve, reject) => {
    const timeout = setTimeout(() => {
      ws.close();
      reject(new Error(`Timed out waiting for desktop websocket messages: ${messages.map((item) => item.type).join(', ')}`));
    }, 8000);

    ws.on('open', () => {
      ws.send(JSON.stringify({
        type: 'start',
        sources: ['microphone', 'system'],
        sampleRate: 16000,
        format: 'pcm16',
      }));
    });

    ws.on('message', (payload) => {
      const message = JSON.parse(payload.toString());
      messages.push(message);

      if (message.type === 'asr.upstream.ready') {
        ws.send(buildAudioFrame('microphone', 0, Buffer.from([1, 2, 3, 4])));
        ws.send(buildAudioFrame('system', 300, Buffer.from([5, 6, 7, 8])));
      }

      const analysisCount = messages.filter((item) => item.type === 'ai.analysis.completed').length;
      const finalCount = messages.filter((item) => item.type === 'asr.final').length;
      if (analysisCount === expectedAnalysisCount && finalCount === expectedFinalCount) {
        clearTimeout(timeout);
        ws.send(JSON.stringify({ type: 'stop' }));
        ws.close(1000, 'done');
        resolve(messages);
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

async function createMeeting(api: ReturnType<typeof request.agent>, token: string, suffix: string) {
  const goal = await api
    .post('/api/meetings/goals')
    .set('Authorization', `Bearer ${token}`)
    .send({
      projectId: 'designos',
      title: `Desktop ASR ${suffix}`,
      objective: '确认桌面端音频分路入库',
      expectedOutputs: ['microphone 入库', 'system 入库'],
      constraints: ['使用 fake desktop ASR adapter'],
      successCriteria: ['transcript 能区分 audio_source'],
    });

  assert.equal(goal.status, 201);

  const meeting = await api
    .post('/api/meetings')
    .set('Authorization', `Bearer ${token}`)
    .send({
      goalId: goal.body.data.id,
      title: `Desktop ASR ${suffix} 会议`,
    });

  assert.equal(meeting.status, 201);

  return { goalId: goal.body.data.id, meetingId: meeting.body.data.id };
}

async function assertSessionEnded(meetingId: string) {
  const deadline = Date.now() + 3000;
  let status: string | undefined;

  while (Date.now() < deadline) {
    const result = await query(
      `SELECT status FROM meeting_asr_sessions WHERE meeting_id = $1 ORDER BY started_at DESC LIMIT 1`,
      [meetingId]
    );
    status = result.rows[0]?.status;
    if (status === 'ended') return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  assert.equal(status, 'ended');
}

async function collectFaultTolerantDesktopMessages(url: string) {
  const ws = new WebSocket(url);
  const messages: any[] = [];

  return new Promise<any[]>((resolve, reject) => {
    const timeout = setTimeout(() => {
      ws.close();
      reject(new Error(`Timed out waiting for fault tolerant desktop messages: ${messages.map((item) => item.type).join(', ')}`));
    }, 8000);

    ws.on('open', () => {
      ws.send(JSON.stringify({
        type: 'start',
        sources: ['microphone', 'system'],
        sampleRate: 16000,
        format: 'pcm16',
      }));
    });

    ws.on('message', (payload) => {
      const message = JSON.parse(payload.toString());
      messages.push(message);

      if (message.type === 'asr.upstream.ready') {
        ws.send(buildAudioFrame('microphone', 0, Buffer.from([1, 2, 3, 4])));
      }

      if (message.type === 'ai.analysis.completed') {
        clearTimeout(timeout);
        ws.send(JSON.stringify({ type: 'stop' }));
        ws.close(1000, 'done');
        resolve(messages);
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

async function login(api: ReturnType<typeof request.agent>) {
  const loginResponse = await api
    .post('/api/auth/login')
    .send({ username: 'admin', password: '1111' });

  assert.equal(loginResponse.status, 200);
  return loginResponse.body.data.token as string;
}

async function runDualSourceCase() {
  const api = request.agent(app);
  const server = http.createServer(app);
  attachMeetingDesktopAsrSocket(server, {
    requireApiKey: false,
    createAdapter: (source, options) => new FakeDesktopAsrAdapter(source, options),
  });

  let createdMeetingId: string | undefined;
  let createdGoalId: string | undefined;

  try {
    const port = await listen(server);

    const token = await login(api);
    const created = await createMeeting(api, token, '双路协议测试');
    createdMeetingId = created.meetingId;
    createdGoalId = created.goalId;

    const messages = await collectDesktopMessages(
      `ws://127.0.0.1:${port}/api/meetings/${createdMeetingId}/asr/desktop-realtime?token=${encodeURIComponent(token)}`
    );
    const types = messages.map((message) => message.type);

    assert.equal(types.includes('asr.session.started'), true);
    assert.equal(types.includes('asr.upstream.ready'), true);
    assert.equal(types.filter((type) => type === 'asr.final').length, 2);
    assert.equal(types.filter((type) => type === 'ai.analysis.completed').length, 2);

    const transcript = await api
      .get(`/api/meetings/${createdMeetingId}/transcript`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(transcript.status, 200);
    assert.equal(transcript.body.data.length, 2);

    const byAudioSource = Object.fromEntries(
      transcript.body.data.map((item: any) => [item.audio_source, item])
    );
    assert.equal(byAudioSource.microphone.text, '我确认先推进桌面双路音频。');
    assert.equal(byAudioSource.microphone.speaker_name, 'admin');
    assert.equal(byAudioSource.system.text, '对方同意本周先完成后端双路验证。');
    assert.equal(byAudioSource.system.speaker_name, '电脑音频');

    const finalEvents = await api
      .get(`/api/meetings/${createdMeetingId}/events?type=asr.final`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(finalEvents.status, 200);
    assert.equal(finalEvents.body.data.length, 2);
    assert.deepEqual(
      finalEvents.body.data.map((event: any) => event.payload.audioSource).sort(),
      ['microphone', 'system']
    );
    assert.ok(createdMeetingId);
    await assertSessionEnded(createdMeetingId);
  } finally {
    await closeServer(server);
    if (createdMeetingId) {
      await query('DELETE FROM meetings WHERE id = $1', [createdMeetingId]);
    }
    if (createdGoalId) {
      await query('DELETE FROM meeting_goals WHERE id = $1', [createdGoalId]);
    }
  }
}

async function runSingleSourceFailureCase() {
  const api = request.agent(app);
  const server = http.createServer(app);
  attachMeetingDesktopAsrSocket(server, {
    requireApiKey: false,
    createAdapter: (source, options) => new FaultySystemDesktopAsrAdapter(source, options),
  });

  let createdMeetingId: string | undefined;
  let createdGoalId: string | undefined;

  try {
    const port = await listen(server);
    const token = await login(api);
    const created = await createMeeting(api, token, '单路失败测试');
    createdMeetingId = created.meetingId;
    createdGoalId = created.goalId;

    const messages = await collectFaultTolerantDesktopMessages(
      `ws://127.0.0.1:${port}/api/meetings/${createdMeetingId}/asr/desktop-realtime?token=${encodeURIComponent(token)}`
    );

    assert.equal(messages.some((message) => message.type === 'error' && message.data?.audioSource === 'system'), true);
    assert.equal(messages.some((message) => message.type === 'asr.upstream.ready'), true);
    assert.equal(messages.filter((message) => message.type === 'asr.final').length, 1);
    assert.equal(messages.filter((message) => message.type === 'ai.analysis.completed').length, 1);

    const transcript = await api
      .get(`/api/meetings/${createdMeetingId}/transcript`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(transcript.status, 200);
    assert.equal(transcript.body.data.length, 1);
    assert.equal(transcript.body.data[0].audio_source, 'microphone');
    assert.equal(transcript.body.data[0].text, '系统音频失败时麦克风仍然继续。');
    assert.ok(createdMeetingId);
    await assertSessionEnded(createdMeetingId);
  } finally {
    await closeServer(server);
    if (createdMeetingId) {
      await query('DELETE FROM meetings WHERE id = $1', [createdMeetingId]);
    }
    if (createdGoalId) {
      await query('DELETE FROM meeting_goals WHERE id = $1', [createdGoalId]);
    }
  }
}

async function runDuplicateSuppressionCase() {
  const api = request.agent(app);
  const server = http.createServer(app);
  attachMeetingDesktopAsrSocket(server, {
    requireApiKey: false,
    createAdapter: (source, options) => new DuplicateDesktopAsrAdapter(source, options),
  });

  let createdMeetingId: string | undefined;
  let createdGoalId: string | undefined;

  try {
    const port = await listen(server);
    const token = await login(api);
    const created = await createMeeting(api, token, '重复抑制测试');
    createdMeetingId = created.meetingId;
    createdGoalId = created.goalId;

    const messages = await collectDesktopMessages(
      `ws://127.0.0.1:${port}/api/meetings/${createdMeetingId}/asr/desktop-realtime?token=${encodeURIComponent(token)}`,
      1,
      2
    );

    assert.equal(messages.filter((message) => message.type === 'asr.final').length, 2);
    assert.equal(messages.filter((message) => message.type === 'ai.analysis.completed').length, 1);

    const transcript = await api
      .get(`/api/meetings/${createdMeetingId}/transcript`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(transcript.status, 200);
    assert.equal(transcript.body.data.length, 1);
    assert.equal(transcript.body.data[0].audio_source, 'microphone');
    assert.equal(transcript.body.data[0].text, '我们确认先推进桌面双路音频。');

    const finalEvents = await api
      .get(`/api/meetings/${createdMeetingId}/events?type=asr.final`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(finalEvents.status, 200);
    assert.equal(finalEvents.body.data.length, 2);
  } finally {
    await closeServer(server);
    if (createdMeetingId) {
      await query('DELETE FROM meetings WHERE id = $1', [createdMeetingId]);
    }
    if (createdGoalId) {
      await query('DELETE FROM meeting_goals WHERE id = $1', [createdGoalId]);
    }
  }
}

async function main() {
  await runDualSourceCase();
  await runSingleSourceFailureCase();
  await runDuplicateSuppressionCase();
  console.log('meeting desktop asr websocket checks passed');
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
