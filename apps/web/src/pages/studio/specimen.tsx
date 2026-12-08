import { MODE_INFO, TRANSCRIPTION_MODES, type TranscriptionMode } from '@vaani/shared';
import { RadioGroup } from 'radix-ui';

const WORD_DELAY_MS = 22;

interface SpecimenProps {
  mode: TranscriptionMode;
  onChange(mode: TranscriptionMode): void;
}

/** Shows what a mode does by rewriting one sentence, rather than by describing it. */
export function Specimen({ mode, onChange }: SpecimenProps) {
  return (
    <div>
      <div className="grid font-text text-[clamp(2rem,5vw,3.25rem)] leading-[1.4]">
        {/* All versions share one grid cell, which is then as tall as the longest and never jumps. */}
        {TRANSCRIPTION_MODES.map((option) => (
          <p
            key={option}
            aria-hidden={option !== mode}
            className={`[grid-area:1/1] ${option === mode ? '' : 'invisible'}`}
            lang={option === 'translate' ? 'en' : 'hi'}
          >
            {option === mode ? <HangingWords text={MODE_INFO[option].example} /> : MODE_INFO[option].example}
          </p>
        ))}
      </div>
      <RadioGroup.Root
        aria-label="Written as"
        value={mode}
        onValueChange={(value) => onChange(value as TranscriptionMode)}
        className="mt-7 grid grid-cols-2 gap-y-1 sm:flex"
      >
        {TRANSCRIPTION_MODES.map((option) => (
          <RadioGroup.Item
            key={option}
            value={option}
            className="group relative border-t-[3px] border-line pt-2.5 pr-5 pb-2 text-left font-medium whitespace-nowrap text-muted transition-colors duration-150 hover:border-muted hover:text-ink data-[state=checked]:border-action data-[state=checked]:text-ink sm:min-w-0 sm:flex-auto"
          >
            {MODE_INFO[option].label}
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
      <p className="mt-1.5 text-muted" aria-live="polite">
        {MODE_INFO[mode].description}
      </p>
    </div>
  );
}

function HangingWords({ text }: { text: string }) {
  return text.split(' ').map((word, i) => (
    <span key={i}>
      <span className="animate-hang" style={{ animationDelay: `${i * WORD_DELAY_MS}ms` }}>
        {word}
      </span>{' '}
    </span>
  ));
}
