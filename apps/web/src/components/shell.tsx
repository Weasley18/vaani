import { isLive } from '@vaani/shared';
import { useQuery } from '@tanstack/react-query';
import { Gauge, Languages, List, Mic, Moon, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { NATIVE_NAMES, alternativeLanguage, showInterfaceIn, t } from '@/i18n';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useTheme } from '@/lib/theme';
import { useRecorder } from '@/recording/use-recorder';
import { Elapsed } from './elapsed.tsx';
import { Mark } from './mark.tsx';
import { Button } from './ui/button.tsx';

const SECTIONS = [
  { to: '/', label: 'nav.studio', icon: Mic },
  { to: '/history', label: 'nav.history', icon: List },
  { to: '/performance', label: 'nav.performance', icon: Gauge },
] as const;

/** A dark frame that stays put, and a sheet of paper in it where the work happens. */
export function Shell({ children }: { children: ReactNode }) {
  const { dark, toggle } = useTheme();
  const { pathname } = useLocation();
  const alternative = alternativeLanguage();
  return (
    <div className="flex h-dvh flex-col bg-frame md:flex-row">
      <a
        href="#content"
        className="sr-only rounded-lg bg-action px-3 py-2 text-on-action focus:not-sr-only focus:absolute focus:top-2 focus:start-2 focus:z-50"
      >
        {t('nav.skip')}
      </a>
      <aside
        data-surface="ink"
        className="order-last flex shrink-0 pb-[env(safe-area-inset-bottom)] md:order-first md:w-58 md:flex-col md:px-3 md:py-5"
      >
        <Link to="/" className="hidden items-center gap-2.5 px-2.5 text-[22px] leading-8 font-semibold md:flex">
          <Mark className="size-6 text-voice" />
          Vaani
        </Link>
        <nav aria-label={t('nav.main')} className="flex flex-1 md:mt-6 md:flex-none md:flex-col md:gap-0.5">
          {SECTIONS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'relative flex flex-1 flex-col items-center gap-1 py-2.5 text-xs font-medium text-muted transition-colors duration-150 hover:text-ink md:flex-none md:flex-row md:gap-2.5 md:rounded-lg md:px-2.5 md:py-1.5 md:text-[15px] md:hover:bg-sheet/60',
                  isActive && 'text-ink md:bg-sheet md:hover:bg-sheet',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className={cn('size-5 md:size-4', isActive && 'text-voice')} />
                  {t(label)}
                  {to === '/' && <LiveMarker hideOnPhone={isActive} />}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <RecentTranscripts />
        <div className="flex items-center md:mt-auto md:flex-col md:items-start">
          {alternative && alternative !== 'auto' && (
            <PreferenceButton
              icon={<Languages />}
              label={NATIVE_NAMES[alternative]}
              lang={alternative}
              onClick={() => void showInterfaceIn(alternative)}
            />
          )}
          <PreferenceButton
            icon={dark ? <Sun /> : <Moon />}
            label={t(dark ? 'theme.light' : 'theme.dark')}
            onClick={toggle}
          />
        </div>
      </aside>
      <main
        id="content"
        tabIndex={-1}
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-b-2xl bg-sheet outline-none md:my-2 md:me-2 md:rounded-2xl"
      >
        <div key={pathname} className="animate-enter flex min-h-0 flex-1 flex-col">
          {children}
        </div>
      </main>
    </div>
  );
}

interface PreferenceButtonProps {
  icon: ReactNode;
  label: string;
  lang?: string;
  onClick(): void;
}

/** Labelled in the sidebar, an icon on a phone. */
const PreferenceButton = ({ icon, label, lang, onClick }: PreferenceButtonProps) => (
  <Button
    variant="ghost"
    onClick={onClick}
    aria-label={label}
    lang={lang}
    className="font-normal max-md:size-11 max-md:justify-center max-md:px-0 md:-ms-1"
  >
    {icon}
    <span className="max-md:hidden">{label}</span>
  </Button>
);

/** A recording keeps running on other pages, so it has to be visible from them. */
function LiveMarker({ hideOnPhone }: { hideOnPhone: boolean }) {
  const { state, intent } = useRecorder();
  if (!isLive(state)) return null;
  return (
    <span
      className={cn(
        'tabular-nums max-md:absolute max-md:top-1 max-md:start-[calc(50%+0.75rem)] md:ms-auto md:text-sm',
        intent === 'recording' ? 'text-voice' : 'text-muted',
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
    <nav aria-labelledby="recent-heading" className="mt-8 hidden min-h-0 flex-col md:flex">
      <h2 id="recent-heading" className="px-2.5 text-sm text-muted">
        {t('nav.transcripts')}
      </h2>
      <div className="mt-1.5 flex min-h-0 flex-col gap-0.5 overflow-y-auto">
        {recent.data.items.map((session) => (
          <NavLink
            key={session.id}
            to={`/transcripts/${session.id}`}
            className={({ isActive }) =>
              cn(
                'truncate rounded-lg px-2.5 py-1 text-ink/85 transition-colors duration-150 hover:bg-sheet/60 hover:text-ink',
                isActive && 'bg-sheet text-ink hover:bg-sheet',
              )
            }
          >
            <span dir="auto">{session.title}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
