import {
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
import { Skeleton } from '@/components/skeleton';
import { Button } from '@/components/ui/button';
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu';
import { Select } from '@/components/ui/select';
import { modeName, t } from '@/i18n';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatClock, formatDate, formatPeriod, formatTime, isRecentDay, statusLabel } from '@/lib/format';

const PAGE_SIZE = 20;
const SEARCH_DELAY_MS = 250;

const sorts = (): Array<{ value: SortOption; label: string }> => [
  { value: 'newest', label: t('history.newest') },
  { value: 'oldest', label: t('history.oldest') },
  { value: 'longest', label: t('history.longest') },
  { value: 'title', label: t('history.byTitle') },
];
const modes = (): Array<{ value: TranscriptionMode | 'all'; label: string }> => [
  { value: 'all', label: t('history.allModes') },
  ...TRANSCRIPTION_MODES.map((value) => ({ value, label: modeName(value) })),
];
const statuses = (): Array<{ value: StoredStatus | 'all'; label: string }> => [
  { value: 'all', label: t('history.anyStatus') },
  ...(['completed', 'interrupted', 'failed'] as const).map((value) => ({ value, label: statusLabel(value) })),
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
      <div className="mx-auto w-full max-w-3xl px-5 py-8 md:py-12">
        <h1 className="text-3xl font-semibold">{t('nav.history')}</h1>
        <div className="mt-6 flex flex-wrap gap-2">
          <SearchBox value={query.q} onChange={(q) => setFilter({ q })} />
          <Select label={t('history.mode')} value={query.mode} options={modes()} onChange={(mode) => setFilter({ mode })} />
          <Select
            label={t('history.status')}
            value={query.status}
            options={statuses()}
            onChange={(status) => setFilter({ status })}
          />
          <Select label={t('history.sort')} value={query.sort} options={sorts()} onChange={(sort) => setFilter({ sort })} />
        </div>

        {sessions.isError && (
          <div className="mt-6">
            <Notice title={t('common.loadFailed')} tone="problem">
              <p>{sessions.error.message}</p>
              <Button className="mt-3" onClick={() => sessions.refetch()}>
                {t('common.tryAgain')}
              </Button>
            </Notice>
          </div>
        )}
        {sessions.isPending && <HistorySkeleton />}
        {sessions.data && sessions.data.items.length === 0 && (
          <EmptyHistory filtered={filtered} onClear={() => setParams({})} />
        )}
        {sessions.data && sessions.data.items.length > 0 && (
          <>
            <div className={cn('transition-opacity duration-150', sessions.isPlaceholderData && 'opacity-60')}>
              {groupByPeriod(sessions.data.items, query.sort).map(([period, items]) => (
                <section key={period} aria-label={period || t('nav.history')} className="mt-8">
                  {period && <h2 className="border-b-2 border-line pb-1.5 font-medium">{period}</h2>}
                  <ul className="mt-1.5">
                    {items.map((session) => (
                      <SessionRow
                        key={session.id}
                        session={session}
                        query={query.q}
                        when={(period && isRecentDay(session.createdAt) ? formatTime : formatDate)(session.createdAt)}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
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

/** Sorted by length or title, dates are no longer in order and headings would only repeat. */
function groupByPeriod(items: SessionListItem[], sort: SortOption): Array<[string, SessionListItem[]]> {
  if (sort === 'longest' || sort === 'title') return [['', items]];
  return [...Map.groupBy(items, (session) => formatPeriod(session.createdAt))];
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
      <Search className="pointer-events-none absolute top-2.5 start-3 size-4 text-muted max-sm:top-3.5" />
      <input
        ref={inputRef}
        type="search"
        aria-label={t('history.search')}
        // Left empty, it should follow the interface, so that the hint is on the right side.
        dir={text ? 'auto' : undefined}
        placeholder={t('history.searchHint')}
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => onChange(next.trim()), SEARCH_DELAY_MS);
        }}
        className="h-9 w-full rounded-lg border border-line bg-sheet ps-9 pe-3 placeholder:text-muted max-sm:h-11"
      />
    </div>
  );
}

interface SessionRowProps {
  session: SessionListItem;
  query: string;
  when: string;
}

function SessionRow({ session, query, when }: SessionRowProps) {
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null);
  const href = `/transcripts/${session.id}`;
  return (
    <li className="group relative -mx-3 flex gap-4 rounded-xl px-3 py-3 transition-colors duration-150 hover:bg-raised">
      <span className="w-11 shrink-0 pt-1.5 text-muted tabular-nums">{formatClock(session.durationMs)}</span>
      <div className="min-w-0 flex-1">
        <h3 className="truncate font-text text-xl leading-8">
          {/* Stretched over the row, so all of it can be clicked while the menu stays separate. */}
          <Link to={href} className="rounded-xl after:absolute after:inset-0">
            <bdi>
              <Highlighted text={session.title} query={query} />
            </bdi>
          </Link>
        </h3>
        <p dir="auto" className="line-clamp-2 text-muted">
          {session.preview ? <Highlighted text={session.preview} query={query} /> : t('done.noSpeech')}
        </p>
        <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-muted">
          <span>{when}</span>
          <span>{modeName(session.mode)}</span>
          <span>{session.model}</span>
          {session.status !== 'completed' && (
            <span className="rounded-sm bg-warn-wash px-1.5 text-warn">{statusLabel(session.status)}</span>
          )}
        </p>
      </div>
      <div className="relative">
        <Menu
          trigger={
            <Button variant="ghost" size="icon" aria-label={t('history.actions', { title: session.title })} className="hover:bg-line">
              <Ellipsis />
            </Button>
          }
        >
          <MenuItem onSelect={() => navigate(href)}>
            <PenLine /> {t('common.open')}
          </MenuItem>
          <MenuItem onSelect={() => setDialog('rename')}>
            <TextCursorInput /> {t('common.rename')}
          </MenuItem>
          <MenuSeparator />
          <DownloadItems sessionId={session.id} disabled={session.preview ? [] : ['srt']} />
          <MenuSeparator />
          <MenuItem onSelect={() => setDialog('delete')} className="text-danger [&_svg]:text-danger">
            <Trash2 /> {t('common.delete')}
          </MenuItem>
        </Menu>
      </div>
      {dialog === 'rename' && <RenameDialog session={session} open onOpenChange={() => setDialog(null)} />}
      {dialog === 'delete' && <DeleteDialog session={session} open onOpenChange={() => setDialog(null)} />}
    </li>
  );
}

const HistorySkeleton = () => (
  <div className="mt-8 space-y-8">
    {['w-1/3', 'w-1/2', 'w-2/5'].map((width) => (
      <div key={width} className="flex gap-4">
        <Skeleton className="w-11" />
        <div className="flex-1 space-y-2.5">
          <Skeleton className={`h-5 ${width}`} />
          <Skeleton className="w-11/12" />
        </div>
      </div>
    ))}
  </div>
);

function Highlighted({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query.normalize('NFC').toLowerCase()) : -1;
  if (at === -1) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded-xs bg-warn-wash text-ink">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}

/** A quiet headline with one short word hanging from it. */
const EmptyLine = () => (
  <div aria-hidden="true" className="flex gap-[3px] ps-1">
    {[14, 30, 46, 26, 38, 18].map((height) => (
      <span key={height} className="w-[3px] rounded-b-sm bg-voice" style={{ height }} />
    ))}
  </div>
);

function EmptyHistory({ filtered, onClear }: { filtered: boolean; onClear(): void }) {
  return (
    <div className="mt-8 border-t-2 border-line">
      {!filtered && <EmptyLine />}
      <h2 className="mt-8 font-text text-2xl">{t(filtered ? 'history.noMatch' : 'history.empty')}</h2>
      <p className="mt-1.5 max-w-prose text-muted">
        {t(filtered ? 'history.noMatch.about' : 'history.empty.about')}
      </p>
      {filtered ? (
        <Button className="mt-4" onClick={onClear}>
          {t('history.clear')}
        </Button>
      ) : (
        <Link to="/" className="mt-4 inline-block text-action underline underline-offset-2">
          {t('history.toStudio')}
        </Link>
      )}
    </div>
  );
}

function Pager({ page, total, onChange }: { page: number; total: number; onChange(page: number): void }) {
  const pages = Math.ceil(total / PAGE_SIZE);
  return (
    <div className="mt-4 flex items-center gap-2 text-sm text-muted">
      <span className="me-auto">
        {t('history.count', { count: total })}
        {pages > 1 && ` · ${t('history.page', { page, pages })}`}
      </span>
      {pages > 1 && (
        <>
          <Button disabled={page <= 1} onClick={() => onChange(page - 1)}>
            {t('history.previous')}
          </Button>
          <Button disabled={page >= pages} onClick={() => onChange(page + 1)}>
            {t('history.next')}
          </Button>
        </>
      )}
    </div>
  );
}
