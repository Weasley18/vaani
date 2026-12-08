import type { Segment } from '@vaani/shared';
import { Pause, Play } from 'lucide-react';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { toast } from 'sonner';
import { Dock } from '@/components/dock';
import { Button } from '@/components/ui/button';
import { t } from '@/i18n';
import { audioUrl } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatClock } from '@/lib/format';

export interface PlayerHandle {
  playFrom(ms: number): void;
}

interface AudioPlayerProps {
  ref: Ref<PlayerHandle>;
  sessionId: string;
  durationMs: number;
  segments: Segment[];
  onProgress(ms: number | null): void;
}

export function AudioPlayer({ ref, sessionId, durationMs, segments, onProgress }: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [positionMs, setPositionMs] = useState(0);

  const play = () => audioRef.current!.play().catch(() => toast.error(t('editor.audioFailed')));
  const seek = (ms: number) => {
    audioRef.current!.currentTime = ms / 1000;
    setPositionMs(ms);
  };
  useImperativeHandle(ref, () => ({
    playFrom(ms) {
      seek(ms);
      void play();
    },
  }));

  // The timeupdate event fires only about four times a second, which makes the highlight lag behind.
  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function update() {
      const ms = audioRef.current!.currentTime * 1000;
      setPositionMs(ms);
      onProgress(ms);
      frame = requestAnimationFrame(update);
    });
    return () => {
      cancelAnimationFrame(frame);
      onProgress(null);
    };
  }, [playing, onProgress]);

  return (
    <Dock>
      <audio
        ref={audioRef}
        src={audioUrl(sessionId)}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      <div className="flex items-center gap-4">
        <Button
          variant="primary"
          size="icon"
          aria-label={t(playing ? 'live.pause' : 'editor.play')}
          onClick={() => (playing ? audioRef.current!.pause() : void play())}
          className="size-11"
        >
          {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
        </Button>
        <Timeline segments={segments} durationMs={durationMs} positionMs={positionMs} onSeek={seek} />
        <span className="shrink-0 text-end tabular-nums">
          {formatClock(positionMs)}
          <span className="block text-sm text-muted">{formatClock(durationMs)}</span>
        </span>
      </div>
    </Dock>
  );
}

interface TimelineProps {
  segments: Segment[];
  durationMs: number;
  positionMs: number;
  onSeek(ms: number): void;
}

/**
 * Every sentence hangs from the line where it was spoken, so pauses and missing audio can be seen.
 * Time runs from left to right in every language, as it does in other players.
 */
function Timeline({ segments, durationMs, positionMs, onSeek }: TimelineProps) {
  const percent = (ms: number) => `${Math.min(100, (ms / durationMs) * 100)}%`;
  return (
    <div
      dir="ltr"
      className="relative h-11 min-w-0 flex-1 rounded-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-action"
    >
      {segments.map(({ id, kind, startMs, endMs }) => {
        if (startMs === null || endMs === null) return null;
        const reached = positionMs >= startMs;
        const current = reached && positionMs < endMs;
        return (
          <div
            key={id}
            className={cn(
              'absolute top-1.5 h-6 rounded-b-md border-r-2 border-frame transition-colors duration-150',
              kind === 'gap' && 'border border-t-0 border-dashed border-muted',
              kind === 'speech' && (current ? 'bg-voice' : reached ? 'bg-voice/55' : 'bg-raised'),
            )}
            style={{ left: percent(startMs), width: percent(endMs - startMs) }}
          />
        );
      })}
      <div className="absolute inset-x-0 top-1.5 h-0.5 rounded-full bg-muted" />
      <div className="absolute top-0 h-10 w-0.5 -translate-x-1/2 rounded-full bg-ink" style={{ left: percent(positionMs) }} />
      <input
        type="range"
        aria-label={t('editor.position')}
        aria-valuetext={formatClock(positionMs)}
        min={0}
        max={durationMs}
        step={100}
        value={positionMs}
        onChange={(event) => onSeek(Number(event.target.value))}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </div>
  );
}
