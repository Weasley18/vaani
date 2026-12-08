import type { Segment } from '@vaani/shared';
import { useEffect, useRef } from 'react';
import { GapNote } from '@/components/gap-note';
import { cn } from '@/lib/cn';
import { formatClock } from '@/lib/format';
import type { LiveTranscript as Transcript } from '@/recording/transcript';

/** Scrolling further up than this means the user is reading and should be left alone. */
const FOLLOW_DISTANCE_PX = 140;

export function LiveTranscript({ transcript }: { transcript: Transcript }) {
  const endRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  useEffect(() => {
    const scroller = endRef.current!.closest('[data-scroller]')!;
    const onScroll = () => {
      following.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < FOLLOW_DISTANCE_PX;
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (following.current) endRef.current?.scrollIntoView({ block: 'end' });
  }, [transcript]);

  // Interim and final text share a key, so a sentence turns to ink in place instead of jumping.
  const lines: Array<{ id: string; text: string; segment: Segment | null }> = [
    ...transcript.segments.map((segment) => ({ id: segment.id, text: segment.originalText, segment })),
    ...transcript.interim.map(({ id, text }) => ({ id, text, segment: null })),
  ];
  return (
    <>
      <div className="space-y-3">
        {lines.map(({ id, text, segment }) =>
          segment?.kind === 'gap' ? (
            <GapNote key={id} segment={segment} />
          ) : (
            <div key={id} className="grid grid-cols-[3rem_1fr] items-baseline">
              <span className="text-sm text-muted tabular-nums">
                {segment?.startMs != null && formatClock(segment.startMs)}
              </span>
              <p
                dir="auto"
                className={cn('transcript', segment ? 'animate-settle' : 'voice-caret text-muted')}
                data-final={segment !== null}
              >
                {text}
              </p>
            </div>
          ),
        )}
      </div>
      {/* Only finished sentences are announced; interim text changes far too often to be read out. */}
      <p className="sr-only" aria-live="polite">
        {transcript.segments.at(-1)?.originalText}
      </p>
      <div ref={endRef} className="h-6" />
    </>
  );
}
