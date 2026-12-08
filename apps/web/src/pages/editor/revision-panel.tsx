import type { Revision } from '@vaani/shared';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';

const KIND_LABELS: Record<Revision['kind'], string> = {
  original: 'Original from the engine',
  edit: 'Edited',
  restore: 'Restored',
};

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
      aria-label="Revision history"
      className="flex max-h-[45dvh] shrink-0 flex-col overflow-y-auto border-line max-lg:border-t lg:max-h-none lg:w-72 lg:border-l"
    >
      <div className="sticky top-0 flex items-center justify-between bg-sheet py-3 pr-2 pl-4">
        <h2 className="font-semibold">Revisions</h2>
        <Button variant="ghost" size="icon" aria-label="Close revisions" onClick={onClose}>
          <X />
        </Button>
      </div>
      {revisions.isError && <p className="px-4 text-danger">{revisions.error.message}</p>}
      {revisions.data?.length === 0 && (
        <p className="px-4 text-muted">No edits yet. The engine’s original text is kept when you make one.</p>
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
                className={cn('w-full rounded-md px-2 py-2 text-left hover:bg-raised', isSelected && 'bg-raised')}
              >
                <span className="flex justify-between gap-2">
                  <span className="font-medium">{KIND_LABELS[revision.kind]}</span>
                  {isCurrent && <span className="text-sm text-muted">Current</span>}
                </span>
                <span className="block text-sm text-muted">{formatDate(revision.updatedAt)}</span>
                <span className="mt-0.5 line-clamp-2 font-text text-[15px]">{revision.preview}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
