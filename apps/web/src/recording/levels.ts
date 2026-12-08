/** Enough for the widest screen at one bar per level. */
const CAPACITY = 1024;
/** Quieter than the noise floor of any connected microphone. */
const DEAD_SILENCE = 0.0003;

/** Recent microphone loudness. Read directly by the waveform each frame, outside React. */
export class LevelHistory {
  private readonly values = new Float32Array(CAPACITY);
  count = 0;
  private lastSoundAt = 0;

  push(levels: Float32Array) {
    for (const level of levels) {
      if (level > DEAD_SILENCE) this.lastSoundAt = this.count;
      this.values[this.count++ % CAPACITY] = level;
    }
  }

  /** Loudness `age` levels ago; 0 is the most recent. */
  at(age: number) {
    const index = this.count - 1 - age;
    return index < 0 || age >= CAPACITY ? 0 : this.values[index % CAPACITY]!;
  }

  /** Number of levels (20 ms each) since the microphone delivered anything but digital silence. */
  get sinceSound() {
    return this.count - this.lastSoundAt;
  }

  clear() {
    this.count = 0;
    this.lastSoundAt = 0;
  }
}
