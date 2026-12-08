import {
  LANGUAGES,
  LANGUAGE_CODES,
  MODE_INFO,
  type LanguageCode,
  type ProviderId,
  type TranscriptionMode,
} from '@vaani/shared';
import { Mic } from 'lucide-react';
import { RadioGroup, Switch } from 'radix-ui';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { useConfig } from '@/lib/config';
import { defaultTitle, formatLength } from '@/lib/format';
import { recorder } from '@/recording/use-recorder';

const LANGUAGE_OPTIONS = LANGUAGE_CODES.map((value) => ({ value, label: LANGUAGES[value] }));

export function Setup({ initialMode }: { initialMode: TranscriptionMode }) {
  const { engines, remainingMs, maxRecordingMs, audioRetentionDays } = useConfig();
  const [engineId, setEngineId] = useState<ProviderId | undefined>(engines[0]?.id);
  const [chosenMode, setMode] = useState(initialMode);
  const [language, setLanguage] = useState<LanguageCode>('auto');
  const [keepAudio, setKeepAudio] = useState(false);

  const engine = engines.find((candidate) => candidate.id === engineId);
  if (!engine) {
    return (
      <div>
        <h1 className="text-xl font-semibold tracking-tight">No speech engine is set up</h1>
        <p className="mt-1 text-pencil">
          Set <code>SARVAM_API_KEY</code> on the server and restart it. Saved transcripts are still available.
        </p>
      </div>
    );
  }
  const mode = engine.modes.includes(chosenMode) ? chosenMode : engine.modes[0]!;
  const available = Math.min(remainingMs, maxRecordingMs);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void recorder.start({ title: defaultTitle(), mode, language, keepAudio, provider: engine.id });
      }}
    >
      <h1 className="text-2xl font-semibold tracking-tight">New recording</h1>
      <p className="mt-1 text-pencil">Switch between languages as you speak. Choose how it should be written down.</p>

      <RadioGroup.Root
        aria-label="Written as"
        value={mode}
        onValueChange={(value) => setMode(value as TranscriptionMode)}
        className="mt-6 divide-y divide-line border-y border-line"
      >
        {engine.modes.map((option) => (
          <label
            key={option}
            className="grid cursor-pointer grid-cols-[auto_1fr] items-baseline gap-x-3 py-2.5 sm:grid-cols-[auto_1fr_auto]"
          >
            <RadioGroup.Item
              value={option}
              className="grid size-4 translate-y-0.5 place-items-center rounded-full border border-pencil data-[state=checked]:border-blue"
            >
              <RadioGroup.Indicator className="size-2 rounded-full bg-blue" />
            </RadioGroup.Item>
            <span>
              <span className="font-medium">{MODE_INFO[option].label}</span>
              <span className="block text-sm text-pencil">{MODE_INFO[option].description}</span>
            </span>
            <span className="col-start-2 font-text text-[17px] sm:col-start-3">{MODE_INFO[option].example}</span>
          </label>
        ))}
      </RadioGroup.Root>

      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-4">
        <label className="flex items-center gap-2.5">
          Language
          <Select<LanguageCode> label="Language" value={language} options={LANGUAGE_OPTIONS} onChange={setLanguage} />
        </label>
        {engines.length > 1 && (
          <label className="flex items-center gap-2.5">
            Engine
            <Select<ProviderId>
              label="Engine"
              value={engine.id}
              options={engines.map(({ id, label }) => ({ value: id, label }))}
              onChange={setEngineId}
            />
          </label>
        )}
        <label className="flex cursor-pointer items-center gap-2.5">
          <Switch.Root
            checked={keepAudio}
            onCheckedChange={setKeepAudio}
            className="h-5 w-9 rounded-full bg-line p-0.5 transition-colors data-[state=checked]:bg-blue"
          >
            <Switch.Thumb className="block size-4 rounded-full bg-sheet transition-transform data-[state=checked]:translate-x-4" />
          </Switch.Root>
          Keep the audio for {audioRetentionDays} days
        </label>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button type="submit" variant="primary" disabled={available < 1000} className="h-11 px-5 text-base">
          <Mic /> Start recording
        </Button>
        <p className="text-sm text-pencil">
          {available < 1000
            ? 'Today’s recording time is used up.'
            : `Up to ${formatLength(available)} per recording.`}
        </p>
      </div>
      <p className="mt-6 max-w-prose text-sm text-pencil">
        {engine.selfHosted
          ? 'Your voice is transcribed on this server and is not sent to anyone else.'
          : 'Your voice is sent to Sarvam AI to be transcribed.'}{' '}
        {keepAudio
          ? `A copy is stored with the transcript and deleted after ${audioRetentionDays} days, or when you delete the recording.`
          : 'Only the text is stored, not the audio.'}
      </p>
    </form>
  );
}
