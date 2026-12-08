import type { Segment } from '@vaani/shared';
import { formatClock } from '@/lib/format';

/** Speech may be missing here, and the reader needs to know that. */
export function GapNote({ segment }: { segment: Segment }) {
  const seconds = ((segment.endMs ?? 0) - (segment.startMs ?? 0)) / 1000;
  return (
    <div className="grid grid-cols-[3rem_1fr] items-baseline">
      <span className="text-sm text-pencil tabular-nums">{segment.startMs !== null && formatClock(segment.startMs)}</span>
      <p className="w-fit rounded-md bg-warn-wash px-2.5 py-1 text-sm text-warn">
        {seconds.toFixed(1)} seconds could not be transcribed because of a connection problem
      </p>
    </div>
  );
}
