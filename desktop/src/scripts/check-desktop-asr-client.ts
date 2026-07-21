import assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { WebSocketServer } from 'ws';
import { DesktopAsrClient } from '../electron/desktopAsrClient';
import { AudioCaptureProcess } from '../electron/audioCaptureProcess';
import { AgentFrameParser, buildAgentFrame } from '../electron/audioFrameProtocol';

async function waitFor<T>(read: () => T | undefined, label: string): Promise<T> {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const value = read();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function createWsServer() {
  const server = new WebSocketServer({ port: 0 });
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  assert.equal(typeof address, 'object');
  assert.ok(address);
  const tcpAddress = address as AddressInfo;
  return {
    server,
    url: `ws://127.0.0.1:${tcpAddress.port}/desktop-asr`,
  };
}

async function testFrameParserHandlesChunkedStdout() {
  const firstPayload = Buffer.from([1, 0, 1, 2, 3]);
  const secondPayload = Buffer.from([2, 9, 8, 7]);
  const combined = Buffer.concat([
    buildAgentFrame('microphone', 123n, firstPayload),
    buildAgentFrame('system', 456n, secondPayload),
  ]);
  const parser = new AgentFrameParser();

  const frames = [
    ...parser.parse(combined.subarray(0, 4)),
    ...parser.parse(combined.subarray(4, 15)),
    ...parser.parse(combined.subarray(15)),
  ];

  assert.equal(frames.length, 2);
  assert.equal(frames[0].source, 'microphone');
  assert.equal(frames[0].timestampMs, 123n);
  assert.deepEqual(frames[0].payload, firstPayload);
  assert.equal(frames[1].source, 'system');
  assert.equal(frames[1].timestampMs, 456n);
  assert.deepEqual(frames[1].payload, secondPayload);
}

async function testClientSendsStartAndForwardsAgentFrames() {
  const { server, url } = await createWsServer();
  const received: Array<string | Buffer> = [];

  server.on('connection', (socket) => {
    socket.on('message', (data, isBinary) => {
      received.push(isBinary ? Buffer.from(data as Buffer) : data.toString());
    });
  });

  const client = new DesktopAsrClient({
    meetingId: 'meeting-1',
    token: 'token-1',
    wsUrl: url,
    sources: ['microphone', 'system'],
  });
  await client.connect();

  const startMessage = await waitFor(() => {
    const message = received.find((item): item is string => typeof item === 'string');
    return message ? JSON.parse(message) : undefined;
  }, 'start message');

  assert.deepEqual(startMessage, {
    type: 'start',
    sources: ['microphone', 'system'],
    sampleRate: 16000,
    format: 'pcm16',
  });

  client.sendAudioFrame({ source: 'system', timestampMs: 88n, payload: Buffer.from([4, 5, 6]) });
  const binaryFrame = await waitFor(() => received.find(Buffer.isBuffer), 'binary audio frame');

  assert.equal(binaryFrame[0], 2);
  assert.equal(binaryFrame.readBigUInt64BE(1), 88n);
  assert.deepEqual(binaryFrame.subarray(9), Buffer.from([4, 5, 6]));

  await client.stop();
  server.close();
}

async function testCaptureProcessForwardsParsedFramesAndErrors() {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const child = new EventEmitter() as EventEmitter & {
    stdout: PassThrough;
    stderr: PassThrough;
    kill: () => boolean;
  };
  child.stdout = stdout;
  child.stderr = stderr;
  child.kill = () => true;

  const frames: Array<{ source: string; timestampMs: bigint; payload: Buffer }> = [];
  const errors: string[] = [];
  const capture = new AudioCaptureProcess({
    command: '/mock/agent',
    spawnProcess: () => child,
    onFrame: (frame: { source: string; timestampMs: bigint; payload: Buffer }) => frames.push(frame),
    onError: (errorMessage: string) => errors.push(errorMessage),
  });

  capture.start();
  const rawFrame = buildAgentFrame('microphone', 42n, Buffer.from([1, 2, 3, 4]));
  stdout.write(rawFrame.subarray(0, 6));
  stdout.write(rawFrame.subarray(6));
  stderr.write('microphone_permission_denied\n');

  assert.equal(frames.length, 1);
  assert.equal(frames[0].source, 'microphone');
  assert.equal(frames[0].timestampMs, 42n);
  assert.deepEqual(frames[0].payload, Buffer.from([1, 2, 3, 4]));
  assert.deepEqual(errors, ['microphone_permission_denied']);
  await capture.stop();
}

async function main() {
  await testFrameParserHandlesChunkedStdout();
  await testClientSendsStartAndForwardsAgentFrames();
  await testCaptureProcessForwardsParsedFramesAndErrors();
  console.log('desktop asr client checks passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
