import { DEFAULT_LANGUAGE, LANGUAGE_CODES, languageChoice, type LanguageCode, type TranscriptionMode } from '@vaani/shared';
import { Mic } from 'lucide-react';
import { Switch } from 'radix-ui';
import { useState, type ReactNode } from 'react';
import { Dock } from '@/components/dock';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { useConfig } from '@/lib/config';
import { defaultTitle, formatLength } from '@/lib/format';
import { recorder } from '@/recording/use-recorder';
import { Specimen } from './specimen.tsx';

const LANGUAGE_OPTIONS = LANGUAGE_CODES.map((value) => ({ value, label: languageChoice(value) }))
  // The usual choice and the fallback for everything else come first.
  .sort((a, b) => rank(a.value) - rank(b.value));

function rank(code: LanguageCode) {
  return code === DEFAULT_LANGUAGE ? 0 : code === 'auto' ? 1 : 2;
}

export function Setup({ initialMode, notice }: { initialMode: TranscriptionMode; notice: ReactNode }) {
  const { canRecord, remainingMs, maxRecordingMs, audioRetentionDays } = useConfig();
  const [mode, setMode] = useState(initialMode);
  const [language, setLanguage] = useState<LanguageCode>(DEFAULT_LANGUAGE);
  const [keepAudio, setKeepAudio] = useState(false);

  if (!canRecord) {
    return (
      <div className="mx-auto w-full max-w-3xl px-5 py-12">
        <h1 className="text-xl font-semibold">Sarvam is not set up</h1>
        <p className="mt-1 text-muted">
          Set <code>SARVAM_API_KEY</code> on the server and restart it. Saved transcripts are still available.
        </p>
      </div>
    );
  }
  const available = Math.min(remainingMs, maxRecordingMs);
  const usedUp = available < 1000;

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void recorder.start({ title: defaultTitle(), mode, language, keepAudio });
      }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-5 py-8 md:py-12">
          {notice && <div className="mb-8">{notice}</div>}
          <h1 className="font-medium text-muted">New recording</h1>
          <div className="my-auto py-6">
            <Specimen mode={mode} onChange={setMode} />
          </div>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <label className="flex items-center gap-2.5">
              Language
              <Select<LanguageCode> label="Language" value={language} options={LANGUAGE_OPTIONS} onChange={setLanguage} />
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 max-sm:min-h-11">
              <Switch.Root
                checked={keepAudio}
                onCheckedChange={setKeepAudio}
                className="h-6 w-10 shrink-0 rounded-full bg-muted p-0.5 transition-colors duration-150 data-[state=checked]:bg-action"
              >
                <Switch.Thumb className="block size-5 rounded-full bg-sheet transition-transform duration-150 data-[state=checked]:translate-x-4" />
              </Switch.Root>
              Keep the audio for {audioRetentionDays} days
            </label>
          </div>
        </div>
      </div>
      <Dock>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Button type="submit" variant="primary" disabled={usedUp} className="h-12 px-5 text-[17px] max-sm:h-12 max-sm:w-full max-sm:justify-center [&_svg]:size-5">
            <Mic /> Start recording
          </Button>
          <p className="min-w-0 flex-1 basis-64 text-sm text-muted">
            {usedUp ? 'Today’s recording time is used up.' : `Up to ${formatLength(available)}.`} Your voice is sent to Sarvam AI
            to be transcribed.{' '}
            {keepAudio
              ? `A copy is stored here and deleted after ${audioRetentionDays} days, or with the recording.`
              : 'Only the text is stored.'}
          </p>
        </div>
      </Dock>
    </form>
  );
}
