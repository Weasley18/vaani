import type { Revision } from '@vaani/shared';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';

interface RevisionPanelProps {
  sessionId: string;
  selected: Revision | null;
  onSelect(revision: Revision | null): void;
  onClose(): void;
}

export function RevisionPanel({ sessionId, selected, onSelect, onClose }: RevisionPanelProps) {
  const revisions = useQuery({ queryKey: ['revisions', sessionId], queryFn: () => api.listRevisions(sessionId) });
  return (
    <aside
      aria-label={t('editor.revisions')}
      className="flex max-h-[45dvh] shrink-0 flex-col overflow-y-auto border-line max-lg:border-t lg:max-h-none lg:w-72 lg:border-s"
    >
      <div className="sticky top-0 flex items-center justify-between bg-sheet py-3 ps-4 pe-2">
        <h2 className="font-semibold">{t('editor.revisions')}</h2>
        <Button variant="ghost" size="icon" aria-label={t('revision.close')} onClick={onClose}>
          <X />
        </Button>
      </div>
      {revisions.isError && <p className="px-4 text-danger">{t('common.loadFailed')}</p>}
      {revisions.data?.length === 0 && (
        <p className="px-4 text-muted">{t('revision.none')}</p>
      )}
      <ol className="px-2 pb-4">
        {revisions.data?.map((revision, i) => {
          const isCurrent = i === 0;
          const isSelected = isCurrent ? selected === null : selected?.id === revision.id;
          return (
            <li key={revision.id}>
              <button
                type="button"
                aria-current={isSelected}
                onClick={() => onSelect(isCurrent ? null : revision)}
                className={cn('w-full rounded-md px-2 py-2 text-start hover:bg-raised', isSelected && 'bg-raised')}
              >
                <span className="flex justify-between gap-2">
                  <span className="font-medium">{t(`revision.${revision.kind}`)}</span>
                  {isCurrent && <span className="text-sm text-muted">{t('revision.current')}</span>}
                </span>
                <span className="block text-sm text-muted">{formatDate(revision.updatedAt)}</span>
                <span dir="auto" className="mt-0.5 line-clamp-2 font-text text-[15px]">{revision.preview}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
