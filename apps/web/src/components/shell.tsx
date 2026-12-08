import { isLive } from '@vaani/shared';
import { useQuery } from '@tanstack/react-query';
import { Gauge, List, Mic, Moon, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useTheme } from '@/lib/theme';
import { useRecorder } from '@/recording/use-recorder';
import { Elapsed } from './elapsed.tsx';
import { Button } from './ui/button.tsx';

const SECTIONS = [
  { to: '/', label: 'Studio', icon: Mic },
  { to: '/history', label: 'History', icon: List },
  { to: '/performance', label: 'Performance', icon: Gauge },
];

export function Shell({ children }: { children: ReactNode }) {
  const { dark, toggle } = useTheme();
  return (
    <div className="flex h-dvh flex-col md:flex-row">
      <a
        href="#content"
        className="sr-only rounded-md bg-blue px-3 py-2 text-on-blue focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50"
      >
        Skip to content
      </a>
      <aside className="order-last flex shrink-0 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] md:order-first md:w-56 md:flex-col md:border-t-0 md:border-r md:px-3 md:py-5">
        <Link to="/" className="hidden px-2.5 text-xl font-semibold tracking-tight md:block">
          Vaani
        </Link>
        <nav aria-label="Main" className="flex flex-1 md:mt-5 md:flex-none md:flex-col md:gap-0.5">
          {SECTIONS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'relative flex flex-1 flex-col items-center gap-1 py-2 text-xs font-medium text-pencil transition-colors hover:text-ink md:flex-none md:flex-row md:gap-2.5 md:rounded-md md:px-2.5 md:py-1.5 md:text-[15px] md:hover:bg-hover',
                  isActive && 'text-ink md:bg-hover',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className="size-5 md:size-4" />
                  {label}
                  {to === '/' && <LiveMarker hideOnPhone={isActive} />}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <RecentTranscripts />
        <div className="hidden md:mt-auto md:block">
          <Button variant="ghost" onClick={toggle} className="-ml-1 font-normal">
            {dark ? <Sun /> : <Moon />}
            {dark ? 'Light theme' : 'Dark theme'}
          </Button>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={toggle}
          aria-label={dark ? 'Light theme' : 'Dark theme'}
          className="m-1.5 size-11 self-center md:hidden"
        >
          {dark ? <Sun /> : <Moon />}
        </Button>
      </aside>
      <main id="content" tabIndex={-1} className="flex min-h-0 min-w-0 flex-1 flex-col outline-none">
        {children}
      </main>
    </div>
  );
}

/** A recording keeps running on other pages, so it has to be visible from them. */
function LiveMarker({ hideOnPhone }: { hideOnPhone: boolean }) {
  const { state, intent } = useRecorder();
  if (!isLive(state)) return null;
  return (
    <span
      className={cn(
        'tabular-nums max-md:absolute max-md:top-1 max-md:left-[calc(50%+0.75rem)] md:ml-auto md:text-sm',
        intent === 'recording' ? 'text-live' : 'text-pencil',
        hideOnPhone && 'max-md:hidden',
      )}
    >
      <Elapsed />
    </span>
  );
}

function RecentTranscripts() {
  const recent = useQuery({
    queryKey: ['sessions', 'recent'],
    queryFn: () => api.listSessions({ pageSize: 6 }),
  });
  if (!recent.data?.items.length) return null;
  return (
    <nav aria-labelledby="recent-heading" className="mt-7 hidden min-h-0 flex-col md:flex">
      <h2 id="recent-heading" className="px-2.5 text-sm font-medium text-pencil">
        Transcripts
      </h2>
      <div className="mt-1 flex min-h-0 flex-col gap-0.5 overflow-y-auto">
        {recent.data.items.map((session) => (
          <NavLink
            key={session.id}
            to={`/transcripts/${session.id}`}
            className={({ isActive }) =>
              cn(
                'truncate rounded-md px-2.5 py-1 text-pencil transition-colors hover:bg-hover hover:text-ink',
                isActive && 'bg-hover text-ink',
              )
            }
          >
            {session.title}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
