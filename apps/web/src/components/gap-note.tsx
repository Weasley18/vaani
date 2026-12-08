import type { Segment } from '@vaani/shared';
import { t } from '@/i18n';
import { formatClock } from '@/lib/format';

/** Speech may be missing here, and the reader needs to know that. */
export function GapNote({ segment }: { segment: Segment }) {
  const seconds = ((segment.endMs ?? 0) - (segment.startMs ?? 0)) / 1000;
  return (
    <div className="grid grid-cols-[3rem_1fr] items-baseline">
      <span className="text-sm text-muted tabular-nums">{segment.startMs !== null && formatClock(segment.startMs)}</span>
      <p className="w-fit rounded-md bg-warn-wash px-2.5 py-1 text-sm text-warn">
        {t('live.gap', { seconds: seconds.toFixed(1) })}
      </p>
    </div>
  );
}
