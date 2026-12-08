import type { ExportFormat, SessionSummary } from '@vaani/shared';
import { useState } from 'react';
import { downloadTranscript, useDeleteSession, useRenameSession } from '@/lib/sessions';
import { Button } from './ui/button.tsx';
import { Dialog, DialogClose } from './ui/dialog.tsx';
import { MenuItem } from './ui/menu.tsx';

const FORMATS: Array<{ format: ExportFormat; label: string }> = [
  { format: 'txt', label: 'Text (.txt)' },
  { format: 'srt', label: 'Subtitles (.srt)' },
  { format: 'json', label: 'Data (.json)' },
];

export function DownloadItems({ sessionId, disabled = [] }: { sessionId: string; disabled?: ExportFormat[] }) {
  return FORMATS.map(({ format, label }) => (
    <MenuItem
      key={format}
      disabled={disabled.includes(format)}
      onSelect={() => void downloadTranscript(sessionId, format)}
    >
      {label}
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
      title={`Delete “${session.title}”?`}
      description={`The transcript${session.hasAudio ? ', its audio' : ''} and its edit history will be removed. This cannot be undone.`}
    >
      <div className="flex justify-end gap-2">
        <DialogClose asChild>
          <Button>Cancel</Button>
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
          Delete
        </Button>
      </div>
    </Dialog>
  );
}

export function RenameDialog({ session, open, onOpenChange }: SessionDialogProps) {
  const rename = useRenameSession();
  const [title, setTitle] = useState(session.title);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Rename recording">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          rename.mutate({ id: session.id, title }, { onSuccess: () => onOpenChange(false) });
        }}
      >
        <input
          aria-label="Title"
          value={title}
          maxLength={200}
          onChange={(event) => setTitle(event.target.value)}
          onFocus={(event) => event.target.select()}
          className="h-11 w-full rounded-lg border border-line bg-raised px-3"
        />
        <div className="mt-5 flex justify-end gap-2">
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button type="submit" variant="primary" disabled={!title.trim() || rename.isPending}>
            Rename
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
