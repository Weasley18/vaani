import type { CaptureCommand, CaptureMessage, CapturedChunk } from './capture.worklet.ts';
import workletUrl from './capture.worklet.ts?worker&url';

export type MicrophoneProblem = 'denied' | 'missing' | 'busy' | 'insecure' | 'failed';

export class MicrophoneError extends Error {
  readonly problem: MicrophoneProblem;

  constructor(problem: MicrophoneProblem, cause?: unknown) {
    super(`Microphone unavailable: ${problem}`, { cause });
    this.problem = problem;
  }
}

interface MicrophoneEvents {
  chunk(chunk: CapturedChunk): void;
  /** The device was unplugged or access was revoked. */
  lost(): void;
}

export class Microphone {
  private readonly stream: MediaStream;
  private readonly context: AudioContext;
  private readonly node: AudioWorkletNode;
  private onFlushed: (() => void) | null = null;

  static async open(events: MicrophoneEvents): Promise<Microphone> {
    // Browsers hide mediaDevices entirely on pages that are not served over HTTPS.
    if (!navigator.mediaDevices) throw new MicrophoneError('insecure');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (error) {
      throw new MicrophoneError(problemFrom(error), error);
    }
    const context = new AudioContext({ latencyHint: 'interactive' });
    try {
      await context.audioWorklet.addModule(workletUrl);
      await context.resume();
      return new Microphone(stream, context, events);
    } catch (error) {
      for (const track of stream.getTracks()) track.stop();
      await context.close();
      throw new MicrophoneError('failed', error);
    }
  }

  private constructor(stream: MediaStream, context: AudioContext, events: MicrophoneEvents) {
    this.stream = stream;
    this.context = context;
    this.node = new AudioWorkletNode(context, 'vaani-capture', { numberOfInputs: 1, numberOfOutputs: 0 });
    this.node.port.onmessage = ({ data }: MessageEvent<CaptureMessage>) => {
      if (data.type === 'chunk') events.chunk(data);
      else this.onFlushed?.();
    };
    context.createMediaStreamSource(stream).connect(this.node);
    for (const track of stream.getAudioTracks()) track.addEventListener('ended', () => events.lost());
    this.command('start');
  }

  /** Delivers what has been captured so far and releases the device, so the browser's indicator goes off. */
  async close() {
    const flushed = new Promise<void>((resolve) => {
      this.onFlushed = resolve;
      // A context suspended by the system never answers; there is nothing to flush in that case.
      setTimeout(resolve, 250);
    });
    this.command('flush');
    await flushed;
    for (const track of this.stream.getTracks()) track.stop();
    this.node.port.onmessage = null;
    await this.context.close();
  }

  private command(command: CaptureCommand) {
    this.node.port.postMessage(command);
  }
}

function problemFrom(error: unknown): MicrophoneProblem {
  switch (error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'denied';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'missing';
    case 'NotReadableError':
    case 'AbortError':
      return 'busy';
    default:
      return 'failed';
  }
}
