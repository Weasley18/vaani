/** Zero crossings of the sinc kept on each side. Higher is sharper, and costs more per sample. */
const HALF_WIDTH = 16;
/** Fraction of the new Nyquist frequency to keep; the rest is the filter's roll-off. */
const PASSBAND = 0.92;

/**
 * Streaming sample-rate converter for microphone audio, typically 48 or 44.1 kHz down to 16 kHz.
 *
 * Simply picking every third sample would fold everything above 8 kHz back into the speech band as
 * noise, so each output sample is a windowed-sinc average that removes those frequencies first.
 * State carries over between calls, and nothing is allocated after construction.
 */
export class Resampler {
  private readonly inputRate: number;
  private readonly outputRate: number;
  private readonly taps: number;
  private readonly phases: number;
  private readonly kernels: Float32Array;
  /** Every sample is written twice, `taps` apart, so the latest window is always contiguous. */
  private readonly history: Float32Array;
  private writeIndex = 0;
  private samplesIn = 0;
  private samplesOut = 0;

  constructor(inputRate: number, outputRate: number) {
    const divisor = gcd(inputRate, outputRate);
    this.inputRate = inputRate / divisor;
    this.outputRate = outputRate / divisor;
    const scale = Math.max(1, inputRate / outputRate);
    this.taps = inputRate === outputRate ? 1 : 2 * Math.ceil(HALF_WIDTH * scale);
    this.phases = this.outputRate;
    this.kernels = this.buildKernels(PASSBAND / scale);
    this.history = new Float32Array(this.taps * 2);
  }

  /** Feeds one input sample and calls `emit` for each output sample that is now complete. */
  push(sample: number, emit: (sample: number) => void) {
    const { taps, history } = this;
    history[this.writeIndex] = sample;
    history[this.writeIndex + taps] = sample;
    this.writeIndex = (this.writeIndex + 1) % taps;
    this.samplesIn++;

    while (Math.floor((this.samplesOut * this.inputRate) / this.outputRate) < this.samplesIn) {
      const phase = (this.samplesOut * this.inputRate) % this.outputRate;
      const kernel = phase * taps;
      let sum = 0;
      for (let i = 0; i < taps; i++) sum += history[this.writeIndex + i]! * this.kernels[kernel + i]!;
      emit(sum);
      this.samplesOut++;
    }
  }

  /** One filter per fractional offset between input and output samples: 1 for 48 kHz, 160 for 44.1 kHz. */
  private buildKernels(cutoff: number) {
    const { taps, phases } = this;
    const kernels = new Float32Array(taps * phases);
    if (taps === 1) return kernels.fill(1);
    for (let phase = 0; phase < phases; phase++) {
      const center = taps / 2 - 1 + phase / phases;
      let sum = 0;
      for (let i = 0; i < taps; i++) {
        const x = i - center;
        const sinc = x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x);
        const window = 0.42 + 0.5 * Math.cos((2 * Math.PI * x) / taps) + 0.08 * Math.cos((4 * Math.PI * x) / taps);
        kernels[phase * taps + i] = sinc * window;
        sum += sinc * window;
      }
      for (let i = 0; i < taps; i++) kernels[phase * taps + i]! /= sum;
    }
    return kernels;
  }
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
