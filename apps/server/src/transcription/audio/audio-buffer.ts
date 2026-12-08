/**
 * Audio received from the browser but not yet safely transcribed.
 *
 * The buffer is always contiguous: chunk `seq` sits at index `seq - firstSeq`. Chunks stay here after
 * being sent, until they are committed, so a replacement provider stream can start from the last
 * committed position instead of losing the sentence that was in flight.
 *
 *   committed        firstSeq              sendSeq            nextSeq
 *   ────┴── evicted ────┴── sent, replayable ──┴── not yet sent ──┘
 */
export class AudioBuffer {
  private chunks: Uint8Array[] = [];
  private firstSeq: number;
  private sendSeq: number;
  private committedSeq: number;
  private readonly capacity: number;

  constructor(startSeq: number, capacity: number) {
    this.firstSeq = startSeq;
    this.sendSeq = startSeq;
    this.committedSeq = startSeq;
    this.capacity = capacity;
  }

  /** Sequence number the next appended chunk will get. */
  get nextSeq() {
    return this.firstSeq + this.chunks.length;
  }

  get sentThrough() {
    return this.sendSeq;
  }

  get committed() {
    return this.committedSeq;
  }

  get unsentCount() {
    return this.nextSeq - this.sendSeq;
  }

  /** Returns false if making room meant dropping a chunk that was never sent to the provider. */
  append(pcm: Uint8Array): boolean {
    this.chunks.push(pcm);
    if (this.chunks.length <= this.capacity) return true;
    this.chunks.shift();
    this.firstSeq++;
    if (this.sendSeq >= this.firstSeq) return true;
    this.sendSeq = this.firstSeq;
    return false;
  }

  takeUnsent(): Uint8Array | null {
    const chunk = this.chunks[this.sendSeq - this.firstSeq];
    if (!chunk) return null;
    this.sendSeq++;
    return chunk;
  }

  /** Everything before `seq` has been dealt with. Never moves backwards or past what was sent. */
  commitThrough(seq: number) {
    const target = Math.min(seq, this.sendSeq);
    if (target <= this.committedSeq) return;
    this.committedSeq = target;
    if (target > this.firstSeq) {
      this.chunks.splice(0, target - this.firstSeq);
      this.firstSeq = target;
    }
  }

  /**
   * Prepares for a new provider stream by marking everything uncommitted as unsent again.
   * If some of it was evicted in the meantime, returns that range: it can no longer be transcribed.
   */
  rewind(): { from: number; to: number } | null {
    this.sendSeq = this.firstSeq;
    if (this.committedSeq >= this.firstSeq) return null;
    const lost = { from: this.committedSeq, to: this.firstSeq };
    this.committedSeq = this.firstSeq;
    return lost;
  }
}
