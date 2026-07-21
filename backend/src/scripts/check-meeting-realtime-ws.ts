import assert from 'assert';
import http from 'http';
import request from 'supertest';
import WebSocket from 'ws';
import { app } from '../app';
import {
  attachMeetingAsrRealtimeSocket,
  RealtimeAsrAdapter,
  RealtimeAsrAdapterOptions,
} from '../modules/meetings/transport/meetingAsrRealtimeSocket';
import { pool, query } from '../utils/db';

process.env.AI_DISABLE_REMOTE = 'true';

class FakeRealtimeAsrAdapter implements RealtimeAsrAdapter {
  private closed = false;

  constructor(private readonly options: RealtimeAsrAdapterOptions) {}

  connect() {
    setTimeout(() => {
      if (this.closed) return;
      this.options.onReady?.();
      void this.options.onFrame({
        type: 'partial',
        text: '这个方向就这么',
        confidence: 0.72,
      });
      void this.options.onFrame({
        type: 'final',
        text: '这个方向就这么定，先把会议记录和 AI 分析拆成异步。',
        confidence: 0.91,
        startedAtMs: 0,
        endedAtMs: 3200,
      });
    }, 10);
  }

  sendAudioFrame() {}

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

async function collectWsMessages(url: string) {
  const ws = new WebSocket(url);
  const messages: any[] = [];

  return new Promise<any[]>((resolve, reject) => {
    const timeout = setTimeout(() => {
      ws.close();
      reject(new Error(`Timed out waiting for websocket messages: ${messages.map((item) => item.type).join(', ')}`));
    }, 8000);

    ws.on('message', (payload) => {
      const message = JSON.parse(payload.toString());
      messages.push(message);
      if (message.type === 'ai.analysis.completed') {
        clearTimeout(timeout);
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

async function main() {
  const api = request.agent(app);
  const server = http.createServer(app);
  attachMeetingAsrRealtimeSocket(server, {
    requireApiKey: false,
    createAdapter: (options) => new FakeRealtimeAsrAdapter(options),
  });

  let createdMeetingId: string | undefined;
  let createdGoalId: string | undefined;

  try {
    const port = await listen(server);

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
        title: 'Realtime WebSocket 协议测试',
        objective: '确认客户端事件顺序',
        expectedOutputs: ['partial 先到', 'final 先于 AI 分析完成'],
        constraints: ['使用 fake ASR adapter'],
        successCriteria: ['会议记录不等待 AI 分析'],
      });

    assert.equal(goal.status, 201);
    createdGoalId = goal.body.data.id;

    const meeting = await api
      .post('/api/meetings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        goalId: goal.body.data.id,
        title: 'Realtime WebSocket 协议会议',
      });

    assert.equal(meeting.status, 201);
    createdMeetingId = meeting.body.data.id;

    const messages = await collectWsMessages(
      `ws://127.0.0.1:${port}/api/meetings/${meeting.body.data.id}/asr/realtime?token=${encodeURIComponent(token)}`
    );
    const types = messages.map((message) => message.type);

    assert.deepEqual(types.slice(0, 6), [
      'asr.session.started',
      'asr.upstream.ready',
      'asr.partial',
      'asr.final',
      'ai.analysis.started',
      'ai.analysis.completed',
    ]);

    const finalIndex = types.indexOf('asr.final');
    const analysisCompletedIndex = types.indexOf('ai.analysis.completed');
    assert.equal(finalIndex > -1, true);
    assert.equal(analysisCompletedIndex > finalIndex, true);

    const finalMessage = messages[finalIndex];
    assert.equal(finalMessage.data.analysisStatus, 'pending');
    assert.equal(finalMessage.data.utterances.length, 1);

    const transcript = await api
      .get(`/api/meetings/${meeting.body.data.id}/transcript`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(transcript.status, 200);
    assert.equal(transcript.body.data.length, 1);
    assert.equal(transcript.body.data[0].source, 'asr_final');
  } finally {
    await closeServer(server);
    if (createdMeetingId) {
      await query('DELETE FROM meetings WHERE id = $1', [createdMeetingId]);
    }
    if (createdGoalId) {
      await query('DELETE FROM meeting_goals WHERE id = $1', [createdGoalId]);
    }
  }

  console.log('meeting realtime websocket checks passed');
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
