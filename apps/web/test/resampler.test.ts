import { describe, expect, it } from 'vitest';
import { Resampler } from '../src/recording/resampler.ts';

function resampleTone(inputRate: number, frequency: number, seconds = 0.5) {
  const resampler = new Resampler(inputRate, 16_000);
  const output: number[] = [];
  for (let i = 0; i < inputRate * seconds; i++) {
    resampler.push(Math.sin((2 * Math.PI * frequency * i) / inputRate), (sample) => output.push(sample));
  }
  return output;
}

/** RMS relative to a full-scale sine, ignoring the filter's start-up. */
function gain(samples: number[]) {
  const steady = samples.slice(200);
  return Math.sqrt((2 * steady.reduce((sum, value) => sum + value * value, 0)) / steady.length);
}

describe('Resampler', () => {
  it.each([48_000, 44_100, 32_000, 16_000])('produces 16 kHz from %i Hz', (rate) => {
    expect(Math.abs(resampleTone(rate, 440, 1).length - 16_000)).toBeLessThanOrEqual(1);
  });

  it.each([48_000, 44_100])('leaves speech frequencies untouched at %i Hz', (rate) => {
    for (const frequency of [100, 1000, 3000, 6000]) expect(gain(resampleTone(rate, frequency))).toBeCloseTo(1, 2);
  });

  it.each([48_000, 44_100])('removes what would alias into speech at %i Hz', (rate) => {
    // Picking every third sample would turn 10 kHz into a full-strength 6 kHz tone.
    for (const frequency of [9000, 10_000, 15_000]) expect(gain(resampleTone(rate, frequency))).toBeLessThan(0.002);
  });

  it('keeps the pitch at a non-integer ratio', () => {
    const output = resampleTone(44_100, 1000, 1).slice(200);
    let crossings = 0;
    for (let i = 1; i < output.length; i++) if (output[i - 1]! < 0 && output[i]! >= 0) crossings++;
    expect(crossings / (output.length / 16_000)).toBeCloseTo(1000, -1);
  });
});
