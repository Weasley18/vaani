import { DEFAULT_LANGUAGE, LANGUAGE_CODES, LANGUAGES, type LanguageCode, type TranscriptionMode } from '@vaani/shared';
import { Mic } from 'lucide-react';
import { Switch } from 'radix-ui';
import { useState, type ReactNode } from 'react';
import { Dock } from '@/components/dock';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { isTranslated, languageLabel, setSpokenLanguage, t, useLanguage } from '@/i18n';
import { useConfig } from '@/lib/config';
import { defaultTitle, formatLength } from '@/lib/format';
import { recorder } from '@/recording/use-recorder';
import { Specimen } from './specimen.tsx';

// The usual choice and the fallback for everything else come first.
const LANGUAGE_ORDER = [...new Set<LanguageCode>([DEFAULT_LANGUAGE, 'auto', ...LANGUAGE_CODES])];

/** The English name, and a warning where choosing a language will not translate the interface. */
function describeLanguage(code: LanguageCode) {
  if (code === 'auto' || code === 'en-IN') return undefined;
  return isTranslated(code) ? LANGUAGES[code] : `${LANGUAGES[code]} (menus in English)`;
}

export function Setup({ initialMode, notice }: { initialMode: TranscriptionMode; notice: ReactNode }) {
  const { canRecord, remainingMs, maxRecordingMs, audioRetentionDays } = useConfig();
  const [mode, setMode] = useState(initialMode);
  const { spoken } = useLanguage();
  const [keepAudio, setKeepAudio] = useState(false);

  if (!canRecord) {
    return (
      <div className="mx-auto w-full max-w-3xl px-5 py-12">
        <h1 className="text-xl font-semibold">{t('setup.noKey')}</h1>
        <p className="mt-1 text-muted">{t('setup.noKey.about')}</p>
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
        void recorder.start({ title: defaultTitle(), mode, language: spoken, keepAudio });
      }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-5 py-8 md:py-12">
          {notice && <div className="mb-8">{notice}</div>}
          <h1 className="font-medium text-muted">{t('setup.heading')}</h1>
          <div className="my-auto py-6">
            <Specimen language={spoken} mode={mode} onChange={setMode} />
          </div>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <label className="flex items-center gap-2.5">
              {t('setup.language')}
              <Select<LanguageCode>
                label={t('setup.language')}
                value={spoken}
                options={LANGUAGE_ORDER.map((value) => ({
                  value,
                  label: languageLabel(value),
                  description: describeLanguage(value),
                }))}
                onChange={(language) => void setSpokenLanguage(language)}
              />
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 max-sm:min-h-11">
              <Switch.Root
                checked={keepAudio}
                onCheckedChange={setKeepAudio}
                className="h-6 w-10 shrink-0 rounded-full bg-muted p-0.5 transition-colors duration-150 data-[state=checked]:bg-action"
              >
                <Switch.Thumb className="block size-5 rounded-full bg-sheet transition-transform duration-150 data-[state=checked]:translate-x-4 rtl:data-[state=checked]:-translate-x-4" />
              </Switch.Root>
              {t('setup.keepAudio', { days: audioRetentionDays })}
            </label>
          </div>
        </div>
      </div>
      <Dock>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Button type="submit" variant="primary" disabled={usedUp} className="h-12 px-5 text-[17px] max-sm:h-12 max-sm:w-full max-sm:justify-center [&_svg]:size-5">
            <Mic /> {t('setup.start')}
          </Button>
          <p className="min-w-0 flex-1 basis-64 text-sm text-muted">
            {usedUp ? t('setup.usedUp') : t('setup.upTo', { length: formatLength(available) })} {t('setup.disclosure')}{' '}
            {keepAudio ? t('setup.audioToo', { days: audioRetentionDays }) : t('setup.textOnly')}
          </p>
        </div>
      </Dock>
    </form>
  );
}
