import { encodeAudioFrame } from '@vaani/shared';

/**
 * Recorded audio the server has not confirmed as transcribed and stored.
 *
 * Sent chunks are kept until then, so they can be sent again if the connection or the server goes
 * away. When an outage outlasts the capacity, the oldest audio is dropped; the server notices the
 * missing sequence numbers and marks that stretch in the transcript.
 */
export class Outbox {
  private frames: ArrayBuffer[] = [];
  private firstSeq = 0;
  private sendSeq = 0;
  private readonly capacity: number;

  constructor(capacity: number) {
    this.capacity = capacity;
  }

  /** Number of chunks recorded so far, which is also the next sequence number. */
  get recorded() {
    return this.firstSeq + this.frames.length;
  }

  get unsent() {
    return this.recorded - this.sendSeq;
  }

  append(pcm: Int16Array) {
    this.frames.push(encodeAudioFrame(this.recorded, pcm));
    if (this.frames.length > this.capacity) {
      this.frames.shift();
      this.firstSeq++;
      this.sendSeq = Math.max(this.sendSeq, this.firstSeq);
    }
  }

  takeUnsent(): ArrayBuffer | null {
    const frame = this.frames[this.sendSeq - this.firstSeq];
    if (!frame) return null;
    this.sendSeq++;
    return frame;
  }

  /** Starts sending again from `seq`, or from the oldest chunk still held. */
  resendFrom(seq: number) {
    this.sendSeq = Math.min(Math.max(seq, this.firstSeq), this.recorded);
  }

  /** The server has stored everything before `seq`. */
  forgetBefore(seq: number) {
    const count = Math.min(seq, this.sendSeq) - this.firstSeq;
    if (count <= 0) return;
    this.frames.splice(0, count);
    this.firstSeq += count;
  }
}
