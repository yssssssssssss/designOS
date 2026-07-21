export type DesktopAudioSource = 'microphone' | 'system';

export type AgentAudioFrame = {
  source: DesktopAudioSource;
  timestampMs: bigint;
  payload: Buffer;
};

const SOURCE_TO_ID: Record<DesktopAudioSource, number> = {
  microphone: 1,
  system: 2,
};

const ID_TO_SOURCE: Record<number, DesktopAudioSource | undefined> = {
  1: 'microphone',
  2: 'system',
};

export function buildAgentFrame(source: DesktopAudioSource, timestampMs: bigint, payload: Buffer) {
  const body = Buffer.alloc(9 + payload.length);
  body.writeUInt8(SOURCE_TO_ID[source], 0);
  body.writeBigUInt64BE(timestampMs, 1);
  payload.copy(body, 9);

  const header = Buffer.alloc(4);
  header.writeUInt32BE(body.length, 0);
  return Buffer.concat([header, body]);
}

export function encodeBackendAudioFrame(frame: AgentAudioFrame) {
  const output = Buffer.alloc(9 + frame.payload.length);
  output.writeUInt8(SOURCE_TO_ID[frame.source], 0);
  output.writeBigUInt64BE(frame.timestampMs, 1);
  frame.payload.copy(output, 9);
  return output;
}

export class AgentFrameParser {
  private pending = Buffer.alloc(0);

  parse(chunk: Buffer): AgentAudioFrame[] {
    this.pending = Buffer.concat([this.pending, chunk]);
    const frames: AgentAudioFrame[] = [];

    while (this.pending.length >= 4) {
      const bodyLength = this.pending.readUInt32BE(0);
      const frameLength = 4 + bodyLength;
      if (this.pending.length < frameLength) break;

      const body = this.pending.subarray(4, frameLength);
      this.pending = this.pending.subarray(frameLength);

      if (body.length < 9) continue;
      const source = ID_TO_SOURCE[body.readUInt8(0)];
      if (!source) continue;

      frames.push({
        source,
        timestampMs: body.readBigUInt64BE(1),
        payload: Buffer.from(body.subarray(9)),
      });
    }

    return frames;
  }
}
