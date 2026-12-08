import { describe, expect, it } from 'vitest';
import { CHUNK_SAMPLES, decodeAudioFrame } from '@vaani/shared';
import { Outbox } from '../src/recording/outbox.ts';

function filled(count: number, capacity = 100) {
  const outbox = new Outbox(capacity);
  for (let i = 0; i < count; i++) outbox.append(new Int16Array(CHUNK_SAMPLES));
  return outbox;
}

function sendAll(outbox: Outbox) {
  const sent: number[] = [];
  for (let frame = outbox.takeUnsent(); frame; frame = outbox.takeUnsent()) {
    sent.push(decodeAudioFrame(new Uint8Array(frame))!.seq);
  }
  return sent;
}

describe('Outbox', () => {
  it('numbers and sends chunks in order', () => {
    const outbox = filled(3);
    expect(sendAll(outbox)).toEqual([0, 1, 2]);
    expect(outbox.unsent).toBe(0);
  });

  it('resends what the server is missing after a reconnect', () => {
    const outbox = filled(5);
    sendAll(outbox);
    outbox.forgetBefore(2);
    outbox.resendFrom(3);
    expect(sendAll(outbox)).toEqual([3, 4]);
    outbox.resendFrom(0);
    expect(sendAll(outbox)).toEqual([2, 3, 4]);
  });

  it('drops the oldest audio when an outage outlasts its capacity', () => {
    const outbox = filled(5, 3);
    expect(outbox.recorded).toBe(5);
    expect(sendAll(outbox)).toEqual([2, 3, 4]);
  });

  it('never forgets audio it has not sent', () => {
    const outbox = filled(3);
    outbox.forgetBefore(3);
    expect(sendAll(outbox)).toEqual([0, 1, 2]);
  });
});
