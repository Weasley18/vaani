import { CHUNK_SAMPLES, SAMPLE_RATE } from '@vaani/shared';
import { Resampler } from './resampler.ts';

// TypeScript's DOM library does not describe the scope worklets run in.
declare const sampleRate: number;
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

export interface CapturedChunk {
  type: 'chunk';
  pcm: Int16Array;
  /** Loudness (RMS, 0 to 1) of each fifth of the chunk, for the waveform. */
  levels: Float32Array;
}
export type CaptureMessage = CapturedChunk | { type: 'flushed' };
export type CaptureCommand = 'start' | 'flush';

const LEVELS_PER_CHUNK = 5;
const SAMPLES_PER_LEVEL = CHUNK_SAMPLES / LEVELS_PER_CHUNK;

/** Runs on the audio thread: converts the microphone to 16 kHz PCM16 and hands over 100 ms at a time. */
class CaptureProcessor extends AudioWorkletProcessor {
  private readonly resampler = new Resampler(sampleRate, SAMPLE_RATE);
  private pcm = new Int16Array(CHUNK_SAMPLES);
  private levels = new Float32Array(LEVELS_PER_CHUNK);
  private length = 0;
  private active = false;

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<CaptureCommand>) => {
      if (data === 'start') {
        this.active = true;
        return;
      }
      // Every chunk is exactly 100 ms, so the last one is topped up with silence.
      this.active = false;
      if (this.length > 0) this.post();
      this.port.postMessage({ type: 'flushed' } satisfies CaptureMessage);
    };
  }

  process(inputs: Float32Array[][]) {
    const channels = inputs[0];
    const frames = channels?.[0]?.length ?? 0;
    if (!this.active || !channels) return true;
    for (let i = 0; i < frames; i++) {
      let mixed = 0;
      for (const channel of channels) mixed += channel[i]!;
      this.resampler.push(mixed / channels.length, this.write);
    }
    return true;
  }

  private readonly write = (sample: number) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    this.pcm[this.length] = Math.round(clamped * 32767);
    this.levels[Math.floor(this.length / SAMPLES_PER_LEVEL)]! += clamped * clamped;
    if (++this.length === CHUNK_SAMPLES) this.post();
  };

  private post() {
    const { pcm, levels } = this;
    for (let i = 0; i < levels.length; i++) levels[i] = Math.sqrt(levels[i]! / SAMPLES_PER_LEVEL);
    this.port.postMessage({ type: 'chunk', pcm, levels } satisfies CaptureMessage, [pcm.buffer, levels.buffer]);
    this.pcm = new Int16Array(CHUNK_SAMPLES);
    this.levels = new Float32Array(LEVELS_PER_CHUNK);
    this.length = 0;
  }
}

registerProcessor('vaani-capture', CaptureProcessor);
