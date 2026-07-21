import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { AgentAudioFrame, AgentFrameParser } from './audioFrameProtocol';

type SpawnedProcess = {
  stdout: Readable;
  stderr: Readable;
  kill: () => boolean;
  on(event: 'exit', listener: (code: number | null) => void): unknown;
  on(event: 'error', listener: (err: Error) => void): unknown;
};

type AudioCaptureProcessOptions = {
  command: string;
  args?: string[];
  spawnProcess?: () => SpawnedProcess;
  onFrame: (frame: AgentAudioFrame) => void;
  onError: (message: string) => void;
  onExit?: (code: number | null) => void;
};

export class AudioCaptureProcess {
  private readonly options: AudioCaptureProcessOptions;
  private child: SpawnedProcess | null = null;
  private parser = new AgentFrameParser();

  constructor(options: AudioCaptureProcessOptions) {
    this.options = options;
  }

  start() {
    if (this.child) return;
    this.parser = new AgentFrameParser();
    const child = this.options.spawnProcess
      ? this.options.spawnProcess()
      : spawn(this.options.command, this.options.args || [], { stdio: ['ignore', 'pipe', 'pipe'] });
    this.child = child;

    child.stdout.on('data', (chunk: Buffer) => {
      for (const frame of this.parser.parse(chunk)) {
        this.options.onFrame(frame);
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').trim();
      if (text) this.options.onError(text);
    });

    child.on('exit', (code) => {
      this.child = null;
      this.options.onExit?.(code);
    });
    child.on('error', (err) => {
      this.child = null;
      this.options.onError(err.message);
    });
  }

  async stop() {
    const child = this.child;
    this.child = null;
    if (!child) return;
    child.kill();
  }
}
