import type { ExportFormat, SessionSummary } from '@vaani/shared';
import { useState } from 'react';
import { t } from '@/i18n';
import { downloadTranscript, useDeleteSession, useRenameSession } from '@/lib/sessions';
import { Button } from './ui/button.tsx';
import { Dialog, DialogClose } from './ui/dialog.tsx';
import { MenuItem } from './ui/menu.tsx';

const FORMATS = ['txt', 'srt', 'json'] as const satisfies ExportFormat[];

export function DownloadItems({ sessionId, disabled = [] }: { sessionId: string; disabled?: ExportFormat[] }) {
  return FORMATS.map((format) => (
    <MenuItem
      key={format}
      disabled={disabled.includes(format)}
      onSelect={() => void downloadTranscript(sessionId, format)}
    >
      {t(`export.${format}`)}
    </MenuItem>
  ));
}

interface SessionDialogProps {
  session: SessionSummary;
  open: boolean;
  onOpenChange(open: boolean): void;
}

export function DeleteDialog({ session, open, onOpenChange, onDeleted }: SessionDialogProps & { onDeleted?(): void }) {
  const remove = useDeleteSession();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('delete.title', { title: session.title })}
      description={t('delete.about')}
    >
      <div className="flex justify-end gap-2">
        <DialogClose asChild>
          <Button>{t('common.cancel')}</Button>
        </DialogClose>
        <Button
          variant="danger"
          disabled={remove.isPending}
          onClick={() =>
            remove.mutate(session.id, {
              onSuccess: () => {
                onOpenChange(false);
                onDeleted?.();
              },
            })
          }
        >
          {t('common.delete')}
        </Button>
      </div>
    </Dialog>
  );
}

export function RenameDialog({ session, open, onOpenChange }: SessionDialogProps) {
  const rename = useRenameSession();
  const [title, setTitle] = useState(session.title);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('rename.title')}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          rename.mutate({ id: session.id, title }, { onSuccess: () => onOpenChange(false) });
        }}
      >
        <input
          aria-label={t('common.title')}
          dir="auto"
          value={title}
          maxLength={200}
          onChange={(event) => setTitle(event.target.value)}
          onFocus={(event) => event.target.select()}
          className="h-11 w-full rounded-lg border border-line bg-raised px-3"
        />
        <div className="mt-5 flex justify-end gap-2">
          <DialogClose asChild>
            <Button>{t('common.cancel')}</Button>
          </DialogClose>
          <Button type="submit" variant="primary" disabled={!title.trim() || rename.isPending}>
            {t('common.rename')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
