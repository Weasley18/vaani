import { TRANSCRIPTION_MODES, isLive, type TranscriptionMode } from '@vaani/shared';
import { Pause, Play, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Dock } from '@/components/dock';
import { Elapsed } from '@/components/elapsed';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Waveform } from '@/components/waveform';
import { modeName, t } from '@/i18n';
import { cn } from '@/lib/cn';
import { formatClock } from '@/lib/format';
import type { RecorderSnapshot } from '@/recording/recorder';
import { recorder } from '@/recording/use-recorder';

/** Four seconds without any signal at all; a quiet room still produces noise. */
const DEAD_MICROPHONE_LEVELS = 200;
const ENDING_SOON_MS = 60_000;

export function Controls({ snapshot }: { snapshot: RecorderSnapshot }) {
  const { state, intent, speaking, mode, pendingMode } = snapshot;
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
    <Dock>
      <Waveform running={running} speaking={speaking} />
      <div className="mt-3 flex items-start justify-between gap-4">
        <Status snapshot={snapshot} />
        <div className="text-end">
          <div className="text-2xl leading-7 font-medium tabular-nums">
            <Elapsed />
          </div>
          <EndingSoon maxDurationMs={snapshot.maxDurationMs} />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        <Button onClick={togglePause} disabled={!controllable} title="Space" className="min-w-28 justify-center">
          {intent === 'paused' ? <Play /> : <Pause />}
          {t(intent === 'paused' ? 'live.resume' : 'live.pause')}
        </Button>
        <Button variant="primary" onClick={() => void recorder.stop()} disabled={!controllable}>
          <Square className="fill-current" /> {t('live.stop')}
        </Button>
        <Select<TranscriptionMode>
          label={t('mode.label')}
          value={pendingMode ?? mode}
          options={TRANSCRIPTION_MODES.map((value) => ({
            value,
            label: modeName(value),
            description: t(`mode.${value}.about`),
          }))}
          onChange={(next) => recorder.setMode(next)}
          disabled={!controllable}
          className="sm:ms-auto"
        />
      </div>
    </Dock>
  );
}

function Status({ snapshot }: { snapshot: RecorderSnapshot }) {
  const { label, detail } = describeStatus(snapshot);
  const deadMicrophone = useDeadMicrophone(snapshot.state === 'RECORDING' && snapshot.intent === 'recording');
  const live = snapshot.intent === 'recording' && snapshot.state !== 'CONNECTING';
  return (
    <div role="status" className="min-w-0">
      <div className="flex items-center gap-2 font-medium">
        <span className={cn('size-2.5 shrink-0 rounded-full', live ? 'bg-voice' : 'bg-muted')} />
        {label}
      </div>
      <p className={cn('mt-0.5 min-h-5 text-sm tabular-nums', deadMicrophone ? 'text-voice' : 'text-muted')}>
        {deadMicrophone ? t('live.noSound') : detail}
      </p>
    </div>
  );
}

function describeStatus({ state, speaking, outage, intent, pendingMode, roundTripMs }: RecorderSnapshot) {
  switch (state) {
    case 'CONNECTING':
      return { label: t('live.connecting'), detail: t('live.canSpeak') };
    case 'PAUSED':
      return { label: t('live.paused'), detail: t('live.microphoneOff') };
    case 'RECONNECTING': {
      const label = t(outage === 'engine' ? 'live.lostEngine' : 'live.lostNetwork');
      return { label, detail: intent === 'recording' ? `${t('live.stillRecording')} ${t('live.held')}` : t('live.held') };
    }
    case 'FINALIZING':
      return { label: t('live.finishing'), detail: '' };
    default:
      return {
        label: t(speaking ? 'live.hearing' : 'live.listening'),
        detail: pendingMode
          ? t('live.modeNext', { mode: modeName(pendingMode) })
          : roundTripMs === null
            ? t('live.connected')
            : t('live.connectedIn', { ms: roundTripMs }),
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
  return <p className="text-sm text-voice tabular-nums">{t('live.stopsAt', { time: formatClock(maxDurationMs) })}</p>;
}
