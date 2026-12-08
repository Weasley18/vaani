import {
  MODE_INFO,
  TRANSCRIPTION_MODES,
  type SessionListItem,
  type SortOption,
  type StoredStatus,
  type TranscriptionMode,
} from '@vaani/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Ellipsis, PenLine, Search, TextCursorInput, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Notice } from '@/components/notice';
import { DeleteDialog, DownloadItems, RenameDialog } from '@/components/session-actions';
import { Button } from '@/components/ui/button';
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu';
import { Select } from '@/components/ui/select';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { STATUS_LABELS, formatClock, formatDate } from '@/lib/format';

const PAGE_SIZE = 20;
const SEARCH_DELAY_MS = 250;

const SORTS: Array<{ value: SortOption; label: string }> = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'longest', label: 'Longest first' },
  { value: 'title', label: 'By title' },
];
const MODES: Array<{ value: TranscriptionMode | 'all'; label: string }> = [
  { value: 'all', label: 'All modes' },
  ...TRANSCRIPTION_MODES.map((value) => ({ value, label: MODE_INFO[value].label })),
];
const STATUSES: Array<{ value: StoredStatus | 'all'; label: string }> = [
  { value: 'all', label: 'Any status' },
  ...(['completed', 'interrupted', 'failed'] as const).map((value) => ({ value, label: STATUS_LABELS[value] })),
];

export function HistoryPage() {
  // Filters live in the address, so going back from a transcript returns to the same results.
  const [params, setParams] = useSearchParams();
  const query = {
    q: params.get('q') ?? '',
    mode: (params.get('mode') ?? 'all') as TranscriptionMode | 'all',
    status: (params.get('status') ?? 'all') as StoredStatus | 'all',
    sort: (params.get('sort') ?? 'newest') as SortOption,
    page: Math.max(1, Number(params.get('page')) || 1),
  };
  const filtered = query.q !== '' || query.mode !== 'all' || query.status !== 'all';

  const setFilter = (change: Record<string, string>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('page');
        for (const [key, value] of Object.entries(change)) {
          if (value && value !== 'all') next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );

  const sessions = useQuery({
    queryKey: ['sessions', 'list', query],
    queryFn: () =>
      api.listSessions({
        q: query.q || undefined,
        mode: query.mode === 'all' ? undefined : query.mode,
        status: query.status === 'all' ? undefined : query.status,
        sort: query.sort,
        page: query.page,
        pageSize: PAGE_SIZE,
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl px-5 py-8 md:py-12">
        <h1 className="text-2xl font-semibold tracking-tight">History</h1>
        <div className="mt-5 flex flex-wrap gap-2">
          <SearchBox value={query.q} onChange={(q) => setFilter({ q })} />
          <Select label="Mode" value={query.mode} options={MODES} onChange={(mode) => setFilter({ mode })} />
          <Select label="Status" value={query.status} options={STATUSES} onChange={(status) => setFilter({ status })} />
          <Select label="Sort" value={query.sort} options={SORTS} onChange={(sort) => setFilter({ sort })} />
        </div>

        {sessions.isError && (
          <div className="mt-6">
            <Notice title="The history could not be loaded" tone="problem">
              <p>{sessions.error.message}</p>
              <Button className="mt-3" onClick={() => sessions.refetch()}>
                Try again
              </Button>
            </Notice>
          </div>
        )}
        {sessions.data && sessions.data.items.length === 0 && (
          <EmptyHistory filtered={filtered} onClear={() => setParams({})} />
        )}
        {sessions.data && sessions.data.items.length > 0 && (
          <>
            <ul className={cn('mt-5 border-t border-line transition-opacity', sessions.isPlaceholderData && 'opacity-60')}>
              {sessions.data.items.map((session) => (
                <SessionRow key={session.id} session={session} query={query.q} />
              ))}
            </ul>
            <Pager
              page={query.page}
              total={sessions.data.total}
              onChange={(page) => setParams((current) => ({ ...Object.fromEntries(current), page: String(page) }))}
            />
          </>
        )}
      </div>
    </div>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange(value: string): void }) {
  const [text, setText] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // The address changes on its own when filters are cleared or the user goes back.
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || (event.target as HTMLElement).closest('input, textarea')) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      clearTimeout(timer.current);
    };
  }, []);

  return (
    <div className="relative min-w-56 flex-1">
      <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-pencil" />
      <input
        ref={inputRef}
        type="search"
        aria-label="Search transcripts"
        placeholder="Search titles and transcripts"
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => onChange(next.trim()), SEARCH_DELAY_MS);
        }}
        className="h-9 w-full rounded-md border border-line bg-sheet pr-3 pl-9 placeholder:text-pencil"
      />
    </div>
  );
}

function SessionRow({ session, query }: { session: SessionListItem; query: string }) {
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null);
  const href = `/transcripts/${session.id}`;
  return (
    <li className="group relative flex gap-3 border-b border-line py-3.5">
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-3">
          <h2 className="min-w-0 truncate font-semibold">
            {/* Stretched over the row, so all of it can be clicked while the menu stays separate. */}
            <Link to={href} className="after:absolute after:inset-0 group-hover:text-blue">
              <Highlighted text={session.title} query={query} />
            </Link>
          </h2>
          <span className="ml-auto shrink-0 text-sm text-pencil tabular-nums">{formatClock(session.durationMs)}</span>
        </div>
        <p className="mt-0.5 line-clamp-2 font-text text-[17px] leading-relaxed">
          {session.preview ? (
            <Highlighted text={session.preview} query={query} />
          ) : (
            <span className="font-sans text-[15px] text-pencil">No speech was detected</span>
          )}
        </p>
        <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-pencil">
          <span>{formatDate(session.createdAt)}</span>
          <span>{MODE_INFO[session.mode].label}</span>
          <span>{session.model}</span>
          {session.status !== 'completed' && <span className="text-warn">{STATUS_LABELS[session.status]}</span>}
        </p>
      </div>
      <div className="relative">
        <Menu
          trigger={
            <Button variant="ghost" size="icon" aria-label={`Actions for ${session.title}`}>
              <Ellipsis />
            </Button>
          }
        >
          <MenuItem onSelect={() => navigate(href)}>
            <PenLine /> Open
          </MenuItem>
          <MenuItem onSelect={() => setDialog('rename')}>
            <TextCursorInput /> Rename
          </MenuItem>
          <MenuSeparator />
          <DownloadItems sessionId={session.id} disabled={session.preview ? [] : ['srt']} />
          <MenuSeparator />
          <MenuItem onSelect={() => setDialog('delete')} className="text-live [&_svg]:text-live">
            <Trash2 /> Delete
          </MenuItem>
        </Menu>
      </div>
      {dialog === 'rename' && <RenameDialog session={session} open onOpenChange={() => setDialog(null)} />}
      {dialog === 'delete' && <DeleteDialog session={session} open onOpenChange={() => setDialog(null)} />}
    </li>
  );
}

function Highlighted({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query.normalize('NFC').toLowerCase()) : -1;
  if (at === -1) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded-xs bg-blue-wash text-blue">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}

function EmptyHistory({ filtered, onClear }: { filtered: boolean; onClear(): void }) {
  return (
    <div className="mt-5 border-t border-line pt-10">
      <h2 className="text-lg font-semibold">{filtered ? 'Nothing matches' : 'No recordings yet'}</h2>
      <p className="mt-1 text-pencil">
        {filtered
          ? 'Try fewer words, or the spelling used in the transcript. Hindi and English both work.'
          : 'Everything you record is saved here, ready to search and edit.'}
      </p>
      {filtered ? (
        <Button className="mt-4" onClick={onClear}>
          Clear search and filters
        </Button>
      ) : (
        <Link to="/" className="mt-4 inline-block text-blue underline underline-offset-2">
          Go to the studio
        </Link>
      )}
    </div>
  );
}

function Pager({ page, total, onChange }: { page: number; total: number; onChange(page: number): void }) {
  const pages = Math.ceil(total / PAGE_SIZE);
  return (
    <div className="mt-4 flex items-center gap-2 text-sm text-pencil">
      <span className="mr-auto">
        {total} {total === 1 ? 'recording' : 'recordings'}
        {pages > 1 && `, page ${page} of ${pages}`}
      </span>
      {pages > 1 && (
        <>
          <Button disabled={page <= 1} onClick={() => onChange(page - 1)}>
            Previous
          </Button>
          <Button disabled={page >= pages} onClick={() => onChange(page + 1)}>
            Next
          </Button>
        </>
      )}
    </div>
  );
}
