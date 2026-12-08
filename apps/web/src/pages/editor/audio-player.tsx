import { Pause, Play } from 'lucide-react';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { audioUrl } from '@/lib/api';
import { formatClock } from '@/lib/format';

export interface PlayerHandle {
  playFrom(ms: number): void;
}

interface AudioPlayerProps {
  ref: Ref<PlayerHandle>;
  sessionId: string;
  durationMs: number;
  onProgress(ms: number | null): void;
}

export function AudioPlayer({ ref, sessionId, durationMs, onProgress }: AudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [positionMs, setPositionMs] = useState(0);

  const play = () => audioRef.current!.play().catch(() => toast.error('The audio could not be played.'));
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
    <div className="border-t border-line bg-sheet">
      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-5 py-3">
        <audio
          ref={audioRef}
          src={audioUrl(sessionId)}
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
        <Button
          variant="primary"
          size="icon"
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={() => (playing ? audioRef.current!.pause() : void play())}
        >
          {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
        </Button>
        <input
          type="range"
          aria-label="Position"
          aria-valuetext={formatClock(positionMs)}
          min={0}
          max={durationMs}
          step={100}
          value={positionMs}
          onChange={(event) => seek(Number(event.target.value))}
          className="min-w-0 flex-1 accent-blue"
        />
        <span className="text-sm text-pencil tabular-nums">
          {formatClock(positionMs)} / {formatClock(durationMs)}
        </span>
      </div>
    </div>
  );
}
