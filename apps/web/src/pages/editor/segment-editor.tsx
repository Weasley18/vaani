import type { Segment } from '@vaani/shared';
import { Copy, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { t } from '@/i18n';
import { cn } from '@/lib/cn';
import { formatClock } from '@/lib/format';
import { copyText } from '@/lib/sessions';

interface SegmentEditorProps {
  segment: Segment;
  text: string;
  playing: boolean;
  readOnly: boolean;
  onChange(text: string): void;
  onBlur(): void;
  /** Present when the recording's audio was kept. */
  onSeek?: (ms: number) => void;
}

export function SegmentEditor({ segment, text, playing, readOnly, onChange, onBlur, onSeek }: SegmentEditorProps) {
  const time = segment.startMs === null ? null : formatClock(segment.startMs);
  const edited = text !== segment.originalText;
  return (
    <div
      className={cn(
        'group -mx-3 grid grid-cols-[3rem_1fr] items-baseline rounded-lg px-3 py-1.5 sm:grid-cols-[3rem_1fr_auto]',
        playing && 'bg-action-wash',
      )}
    >
      {onSeek && time ? (
        <button
          type="button"
          onClick={() => onSeek(segment.startMs!)}
          aria-label={t('editor.playFrom', { time })}
          className="justify-self-start rounded-sm text-sm text-action tabular-nums hover:underline"
        >
          {time}
        </button>
      ) : (
        <span className="text-sm text-muted tabular-nums">{time}</span>
      )}
      <div className="min-w-0">
        <div dir="auto" className="autogrow transcript" data-value={text}>
          <textarea
            rows={1}
            aria-label={t('editor.textAt', { time: time ?? '' })}
            dir="auto"
            value={text}
            readOnly={readOnly}
            maxLength={10_000}
            onChange={(event) => onChange(event.target.value)}
            onBlur={onBlur}
            className="w-full rounded-sm bg-transparent outline-offset-4"
          />
        </div>
        {segment.sourceText && (
          <p className="font-text text-[15px] text-muted">
            <span className="font-sans text-sm">{t('editor.liveDraft')} </span>
            <bdi>{segment.sourceText}</bdi>
          </p>
        )}
      </div>
      <div className="col-start-2 -ms-2.5 flex transition-opacity duration-150 max-sm:hidden max-sm:group-focus-within:flex sm:col-start-3 sm:ms-2 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
        {edited && !readOnly && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('editor.undo')}
            title={segment.originalText}
            onClick={() => onChange(segment.originalText)}
          >
            <RotateCcw />
          </Button>
        )}
        <Button variant="ghost" size="icon" aria-label={t('editor.copySegment')} onClick={() => copyText(text)}>
          <Copy />
        </Button>
      </div>
    </div>
  );
}
