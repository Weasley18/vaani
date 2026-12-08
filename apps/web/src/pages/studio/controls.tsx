import { MODE_INFO, isLive, type TranscriptionMode } from '@vaani/shared';
import { Pause, Play, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Elapsed } from '@/components/elapsed';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Waveform } from '@/components/waveform';
import { cn } from '@/lib/cn';
import { useConfig } from '@/lib/config';
import { formatClock } from '@/lib/format';
import type { RecorderSnapshot } from '@/recording/recorder';
import { recorder } from '@/recording/use-recorder';

/** Four seconds without any signal at all; a quiet room still produces noise. */
const DEAD_MICROPHONE_LEVELS = 200;
const ENDING_SOON_MS = 60_000;

export function Controls({ snapshot }: { snapshot: RecorderSnapshot }) {
  const { state, intent, speaking, mode, pendingMode, session } = snapshot;
  const { engines } = useConfig();
  const modes = engines.find((engine) => engine.id === session?.provider)?.modes ?? [mode];
  const running = intent === 'recording' && isLive(state);
  const controllable = state === 'RECORDING' || state === 'PAUSED' || state === 'RECONNECTING';
  const togglePause = () => void (intent === 'paused' ? recorder.resume() : recorder.pause());

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.code !== 'Space' || event.repeat || target.closest('input, textarea, button, a, [role]')) return;
      event.preventDefault();
      togglePause();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="border-t border-line bg-sheet">
      <div className="mx-auto w-full max-w-3xl px-5 pt-4 pb-5">
        <Waveform running={running} speaking={speaking} />
        <div className="mt-3 flex items-start justify-between gap-4">
          <Status snapshot={snapshot} />
          <div className="text-right">
            <div className="text-xl leading-6 font-medium tabular-nums">
              <Elapsed />
            </div>
            <EndingSoon maxDurationMs={snapshot.maxDurationMs} />
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <Button onClick={togglePause} disabled={!controllable} title="Space" className="min-w-28 justify-center">
            {intent === 'paused' ? <Play /> : <Pause />}
            {intent === 'paused' ? 'Resume' : 'Pause'}
          </Button>
          <Button variant="primary" onClick={() => void recorder.stop()} disabled={!controllable}>
            <Square className="fill-current" /> Stop and save
          </Button>
          <Select<TranscriptionMode>
            label="Written as"
            value={pendingMode ?? mode}
            options={modes.map((value) => ({
              value,
              label: MODE_INFO[value].label,
              description: MODE_INFO[value].description,
            }))}
            onChange={(next) => recorder.setMode(next)}
            disabled={!controllable}
            className="sm:ml-auto"
          />
        </div>
      </div>
    </div>
  );
}

function Status({ snapshot }: { snapshot: RecorderSnapshot }) {
  const { label, detail } = describeStatus(snapshot);
  const deadMicrophone = useDeadMicrophone(snapshot.state === 'RECORDING' && snapshot.intent === 'recording');
  const live = snapshot.intent === 'recording' && snapshot.state !== 'CONNECTING';
  return (
    <div role="status" className="min-w-0">
      <div className="flex items-center gap-2 font-medium">
        <span className={cn('size-2.5 shrink-0 rounded-full', live ? 'bg-live' : 'bg-line')} />
        {label}
        {snapshot.roundTripMs !== null && snapshot.state === 'RECORDING' && (
          <span className="text-sm font-normal text-pencil tabular-nums" title="Round trip to the server">
            {snapshot.roundTripMs} ms
          </span>
        )}
      </div>
      <p className={cn('mt-0.5 min-h-5 text-sm', deadMicrophone ? 'text-warn' : 'text-pencil')}>
        {deadMicrophone ? 'No sound is coming in. Check which microphone is selected, and that it is not muted.' : detail}
      </p>
    </div>
  );
}

function describeStatus({ state, speaking, outage, intent, pendingMode }: RecorderSnapshot) {
  switch (state) {
    case 'CONNECTING':
      return { label: 'Connecting', detail: 'You can start speaking.' };
    case 'PAUSED':
      return { label: 'Paused', detail: 'The microphone is off.' };
    case 'RECONNECTING': {
      const label = outage === 'engine' ? 'Reconnecting to the speech engine' : 'Connection lost, reconnecting';
      const kept = 'Up to a minute of audio is held and will be transcribed when it is back.';
      return { label, detail: intent === 'recording' ? `Still recording. ${kept}` : kept };
    }
    case 'FINALIZING':
      return { label: 'Finishing the last words', detail: '' };
    default:
      return {
        label: speaking ? 'Hearing you' : 'Listening',
        detail: pendingMode ? `${MODE_INFO[pendingMode].label} starts with the next sentence.` : '',
      };
  }
}

function useDeadMicrophone(recording: boolean) {
  const [dead, setDead] = useState(false);
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => setDead(recorder.levels.sinceSound > DEAD_MICROPHONE_LEVELS), 500);
    return () => {
      clearInterval(timer);
      setDead(false);
    };
  }, [recording]);
  return dead;
}

function EndingSoon({ maxDurationMs }: { maxDurationMs: number | null }) {
  const [soon, setSoon] = useState(false);
  useEffect(() => {
    const timer = setInterval(
      () => setSoon(maxDurationMs !== null && maxDurationMs - recorder.elapsedMs < ENDING_SOON_MS),
      1000,
    );
    return () => clearInterval(timer);
  }, [maxDurationMs]);
  if (!soon || maxDurationMs === null) return null;
  return <p className="text-sm text-warn tabular-nums">Stops at {formatClock(maxDurationMs)}</p>;
}
