import { TRANSCRIPTION_MODES, type LanguageCode, type TranscriptionMode } from '@vaani/shared';
import { RadioGroup } from 'radix-ui';
import { isRightToLeft, modeName, t } from '@/i18n';
import { specimenFor } from '@/i18n/specimens';
import { cn } from '@/lib/cn';

const WORD_DELAY_MS = 22;

const isLatin = (mode: TranscriptionMode) => mode === 'translit' || mode === 'translate';

interface SpecimenProps {
  language: LanguageCode;
  mode: TranscriptionMode;
  onChange(mode: TranscriptionMode): void;
}

/** Shows what a mode does by rewriting one sentence, rather than by describing it. */
export function Specimen({ language, mode, onChange }: SpecimenProps) {
  const { lang, text } = specimenFor(language);
  return (
    <div>
      <div
        key={lang}
        className={cn(
          'grid font-text text-[clamp(2rem,5vw,3.25rem)] leading-[1.4]',
          // Nastaliq runs diagonally and needs far more room between lines.
          lang === 'ur-IN' && 'text-[clamp(1.6rem,4vw,2.5rem)] leading-[2.1]',
        )}
      >
        {/* All versions share one grid cell, which is then as tall as the longest and never jumps. */}
        {TRANSCRIPTION_MODES.map((option) => (
          <p
            key={option}
            aria-hidden={option !== mode}
            className={`[grid-area:1/1] ${option === mode ? '' : 'invisible'}`}
            lang={option === 'translate' ? 'en' : lang}
            dir="auto"
          >
            {option === mode ? <HangingWords text={text[option]} rightToLeft={isRightToLeft(lang) && !isLatin(option)} /> : text[option]}
          </p>
        ))}
      </div>
      <RadioGroup.Root
        aria-label={t('mode.label')}
        value={mode}
        onValueChange={(value) => onChange(value as TranscriptionMode)}
        className="mt-7 grid grid-cols-2 gap-y-1 sm:flex"
      >
        {TRANSCRIPTION_MODES.map((option) => (
          <RadioGroup.Item
            key={option}
            value={option}
            className="group relative border-t-[3px] border-line pt-2.5 pe-5 pb-2 text-start font-medium whitespace-nowrap text-muted transition-colors duration-150 hover:border-muted hover:text-ink data-[state=checked]:border-action data-[state=checked]:text-ink sm:min-w-0 sm:flex-auto"
          >
            {modeName(option)}
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
      <p className="mt-1.5 text-muted" aria-live="polite">
        {t(`mode.${mode}.about`)}
      </p>
    </div>
  );
}

/** Neighbouring Latin words stay together in right-to-left text, where they read in the other direction. */
const LATIN_RUN = /[\p{Script=Latin}\d]+(?: [\p{Script=Latin}\d]+)*|\S+/gu;

function HangingWords({ text, rightToLeft }: { text: string; rightToLeft: boolean }) {
  const words = rightToLeft ? (text.match(LATIN_RUN) ?? []) : text.split(' ');
  return words.map((word, i) => (
    <span key={i}>
      <span className="animate-hang" style={{ animationDelay: `${i * WORD_DELAY_MS}ms` }}>
        {word}
      </span>{' '}
    </span>
  ));
}
