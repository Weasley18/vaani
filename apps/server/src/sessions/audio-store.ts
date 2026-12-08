import { and, asc, between, eq, lt, max, sql } from 'drizzle-orm';
import { CHUNK_BYTES, SAMPLE_RATE } from '@vaani/shared';
import type { Database } from '../db/client.ts';
import { sessionAudio } from '../db/schema.ts';

const CHUNKS_PER_BLOCK = 100;
const BLOCK_BYTES = CHUNKS_PER_BLOCK * CHUNK_BYTES;
const WAV_HEADER_BYTES = 44;

export type AudioStore = ReturnType<typeof createAudioStore>;

export function createAudioStore(db: Database) {
  return {
    async readBlock(sessionId: string, block: number) {
      const row = await db.query.sessionAudio.findFirst({
        where: and(eq(sessionAudio.sessionId, sessionId), eq(sessionAudio.block, block)),
      });
      return row?.pcm ?? null;
    },

    async writeBlock(sessionId: string, block: number, pcm: Buffer) {
      await db
        .insert(sessionAudio)
        .values({ sessionId, block, pcm })
        .onConflictDoUpdate({ target: [sessionAudio.sessionId, sessionAudio.block], set: { pcm } });
    },

    /** Length of the recording as a WAV file, or null if no audio was kept. */
    async wavSize(sessionId: string) {
      const [last] = await db
        .select({ block: max(sessionAudio.block) })
        .from(sessionAudio)
        .where(eq(sessionAudio.sessionId, sessionId));
      if (last?.block == null) return null;
      const [size] = await db
        .select({ bytes: sql<number>`octet_length(${sessionAudio.pcm})` })
        .from(sessionAudio)
        .where(and(eq(sessionAudio.sessionId, sessionId), eq(sessionAudio.block, last.block)));
      return WAV_HEADER_BYTES + last.block * BLOCK_BYTES + (size?.bytes ?? 0);
    },

    /** Reads bytes [start, end] of the WAV file, touching only the blocks that contain them. */
    async readWav(sessionId: string, start: number, end: number, size: number) {
      const parts: Buffer[] = [];
      if (start < WAV_HEADER_BYTES) parts.push(wavHeader(size - WAV_HEADER_BYTES).subarray(start, end + 1));
      if (end >= WAV_HEADER_BYTES) {
        const from = Math.max(0, start - WAV_HEADER_BYTES);
        const to = end - WAV_HEADER_BYTES;
        const firstBlock = Math.floor(from / BLOCK_BYTES);
        const lastBlock = Math.floor(to / BLOCK_BYTES);
        const rows = await db
          .select({ block: sessionAudio.block, pcm: sessionAudio.pcm })
          .from(sessionAudio)
          .where(and(eq(sessionAudio.sessionId, sessionId), between(sessionAudio.block, firstBlock, lastBlock)))
          .orderBy(asc(sessionAudio.block));
        const pcm = Buffer.alloc((lastBlock - firstBlock + 1) * BLOCK_BYTES);
        for (const row of rows) row.pcm.copy(pcm, (row.block - firstBlock) * BLOCK_BYTES);
        parts.push(pcm.subarray(from - firstBlock * BLOCK_BYTES, to - firstBlock * BLOCK_BYTES + 1));
      }
      return Buffer.concat(parts);
    },

    async deleteExpired(retentionDays: number) {
      const deleted = await db
        .delete(sessionAudio)
        .where(lt(sessionAudio.createdAt, sql`now() - make_interval(days => ${retentionDays})`));
      return deleted.rowCount ?? 0;
    },
  };
}

function wavHeader(dataBytes: number) {
  const header = Buffer.alloc(WAV_HEADER_BYTES);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataBytes, 40);
  return header;
}

/** Collects a live recording into blocks, writing each one as it fills. */
export class AudioArchive {
  private block = -1;
  private pcm = Buffer.alloc(0);
  private length = 0;
  private readonly store: AudioStore;
  private readonly sessionId: string;

  constructor(store: AudioStore, sessionId: string) {
    this.store = store;
    this.sessionId = sessionId;
  }

  async write(seq: number, chunk: Uint8Array) {
    const block = Math.floor(seq / CHUNKS_PER_BLOCK);
    if (block !== this.block) {
      await this.flush();
      // A block can already be stored in part if the recording was paused or the server restarted.
      const stored = await this.store.readBlock(this.sessionId, block);
      this.pcm = Buffer.alloc(BLOCK_BYTES);
      stored?.copy(this.pcm);
      this.length = stored?.length ?? 0;
      this.block = block;
    }
    const offset = (seq % CHUNKS_PER_BLOCK) * CHUNK_BYTES;
    this.pcm.set(chunk, offset);
    this.length = Math.max(this.length, offset + CHUNK_BYTES);
  }

  async flush() {
    if (this.block >= 0 && this.length > 0) {
      await this.store.writeBlock(this.sessionId, this.block, this.pcm.subarray(0, this.length));
    }
  }
}
