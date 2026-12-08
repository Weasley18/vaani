import type { SessionSummary } from '@vaani/shared';
import { useRef, useState } from 'react';
import { t } from '@/i18n';
import { cn } from '@/lib/cn';
import { useRenameSession } from '@/lib/sessions';

/** The page heading, which is also how you rename a recording. */
export function EditableTitle({ session, className }: { session: SessionSummary; className?: string }) {
  const rename = useRenameSession();
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);

  const commit = () => {
    const title = draft?.trim();
    if (title && title !== session.title && !cancelled.current) rename.mutate({ id: session.id, title });
    cancelled.current = false;
    setDraft(null);
  };

  return (
    <h1 className={cn('min-w-0 flex-1 font-text text-3xl leading-snug', className)}>
      <input
        aria-label={t('common.title')}
        dir="auto"
        value={draft ?? session.title}
        maxLength={200}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Escape') cancelled.current = true;
          if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
        }}
        className="-mx-2 w-[calc(100%+1rem)] truncate rounded-lg bg-transparent px-2 py-0.5 transition-colors duration-150 hover:bg-raised focus:bg-raised focus-visible:outline-offset-0"
      />
    </h1>
  );
}
