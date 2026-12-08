import type { PerformanceReport } from '@vaani/shared';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Notice } from '@/components/notice';
import { Skeleton } from '@/components/skeleton';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatClock, formatDate, formatDay, formatLength } from '@/lib/format';
import benchmark from '../../../../evaluation/results/sarvam.json';

const ms = (value: number | null) => (value === null ? '–' : `${value} ms`);
const percent = (value: number | null) => (value === null ? '–' : `${(value * 100).toFixed(1)}%`);

const SPEECH = [
  { group: 'code-mixed', label: 'performance.mixed' },
  { group: 'code-mixed, noisy', label: 'performance.noisy' },
  { group: 'english', label: 'performance.english' },
  { group: 'hindi', label: 'performance.hindi' },
] as const;
/** Right-hand end of the error scale. */
const MAX_ERROR_RATE = 0.1;

const benchmarkFor = (group: string, language: string) =>
  benchmark.groups.find((row) => row.group === group && row.language === language);

export default function PerformancePage() {
  const report = useQuery({ queryKey: ['performance'], queryFn: api.performance, refetchInterval: 15_000 });
  const measured = report.data?.latency.find((row) => row.firstPartialP50Ms !== null && row.finalizationP50Ms !== null);
  const typical = benchmarkFor('code-mixed', 'hi-IN')!;
  const benchmarkNote = (
    <>
      <bdi>{benchmark.model}</bdi> · <bdi>{formatDay(benchmark.date)}</bdi>
    </>
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-5 py-8 md:py-12">
        <h1 className="text-3xl font-semibold">{t('nav.performance')}</h1>
        <Section
          title={t('performance.timeline')}
          note={t(measured ? 'performance.yours' : 'performance.benchmark')}
        >
          <SentenceTimeline
            firstMs={measured?.firstPartialP50Ms ?? typical.firstPartialMs!}
            finalMs={measured?.finalizationP50Ms ?? typical.finalizationMs!}
          />
        </Section>
        <Section title={t('performance.errors')} note={benchmarkNote}>
          <ErrorRates />
        </Section>
        <Section title={t('performance.recordings')} note={report.data && usageNote(report.data)}>
          {report.isPending && <Skeleton className="mt-5 h-24" />}
          {report.isError && (
            <div className="mt-5">
              <Notice title={t('common.loadFailed')} tone="problem" />
            </div>
          )}
          {report.data && <Recordings report={report.data} />}
        </Section>
      </div>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-11">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b-2 border-line pb-1.5">
        <h2 className="text-lg font-semibold">{title}</h2>
        {note && <p className="text-sm text-muted">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/** The life of one sentence. The two measured waits are labelled; the speaking in between has no fixed length. */
function SentenceTimeline({ firstMs, finalMs }: { firstMs: number; finalMs: number }) {
  const steps = [
    { label: 'performance.start.about', width: 'sm:w-[24%]', value: null },
    { label: 'performance.first.about', width: 'sm:w-[34%]', value: `${firstMs} ms` },
    { label: 'performance.silence.about', width: 'sm:w-[24%]', value: '1 s' },
    { label: 'performance.final.about', width: 'sm:w-[18%]', value: `${finalMs} ms` },
  ] as const;
  return (
    <ol className="mt-7 max-sm:space-y-4 sm:flex">
      {steps.map(({ label, width, value }) => (
        <li key={label} className={cn('relative sm:pt-5', width)}>
          <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px] bg-action max-sm:hidden" />
          <span aria-hidden="true" className="absolute top-0 start-0 h-3.5 w-[3px] rounded-b-sm bg-action max-sm:hidden" />
          <span className="block text-2xl leading-8 font-semibold tabular-nums">{value ? <bdi>+ {value}</bdi> : t('performance.start')}</span>
          <span className="block pe-3 text-sm text-muted">{t(label)}</span>
        </li>
      ))}
    </ol>
  );
}

function ErrorRates() {
  return (
    <>
      <table className="mt-4 w-full">
        <thead className="sr-only">
          <tr>
            <th scope="col">{t('performance.speech')}</th>
            <th scope="col">{t('performance.wordErrors')}</th>
            <th scope="col">{t('setup.detect')}</th>
          </tr>
        </thead>
        <tbody>
          {SPEECH.map(({ group, label }) => {
            const chosen = benchmarkFor(group, 'hi-IN')!;
            const detected = benchmarkFor(group, 'auto');
            return (
              <tr key={group}>
                <th scope="row" className="w-2/5 py-2 pe-4 text-start font-normal sm:w-64">
                  {t(label)}
                </th>
                <td className="py-2">
                  <span className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="h-5 rounded-e-sm bg-action"
                      style={{ width: `${(chosen.wordErrorRate! / MAX_ERROR_RATE) * 75}%` }}
                    />
                    <span className="font-semibold tabular-nums">{percent(chosen.wordErrorRate)}</span>
                  </span>
                </td>
                <td className="w-44 py-2 text-end text-sm text-muted tabular-nums max-sm:hidden">
                  {detected
                    ? t('performance.detected', { rate: percent(detected.wordErrorRate) })
                    : t('performance.notTested')}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-3 max-w-prose text-sm text-muted">{t('performance.errors.about')}</p>
    </>
  );
}

const usageNote = ({ totals }: PerformanceReport) =>
  totals.sessions > 0
    ? t('performance.cost', { length: formatLength(totals.audioMs), cost: totals.estimatedCostInr.toFixed(2) })
    : undefined;

function Recordings({ report: { recent, server } }: { report: PerformanceReport }) {
  if (recent.length === 0) {
    return <p className="mt-5 text-muted">{t('performance.none')}</p>;
  }
  return (
    <>
      {/* Focusable, so the table can be scrolled sideways from the keyboard on a narrow screen. */}
      <div className="mt-2 overflow-x-auto rounded-sm" tabIndex={0} role="group" aria-label={t('performance.recordings')}>
        <table className="w-full">
          <thead>
            <tr className="text-sm text-muted">
              <th scope="col" className="min-w-48 py-2 text-start font-normal">
                {t('performance.recording')}
              </th>
              {(['length', 'firstWords', 'finalText', 'reconnects', 'lostAudio'] as const).map((column) => (
                <th key={column} scope="col" className="py-2 ps-4 text-end font-normal whitespace-nowrap">
                  {t(`performance.${column}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {recent.map(({ id, title, createdAt, metrics }) => (
              <tr key={id} className="border-t border-line">
                <td className="max-w-64 py-2.5">
                  <Link to={`/transcripts/${id}`} className="block truncate font-medium hover:text-action">
                    <bdi>{title}</bdi>
                  </Link>
                  <span className="text-sm text-muted">{formatDate(createdAt)}</span>
                </td>
                <Figure>{formatClock(metrics.audioMs)}</Figure>
                <Figure>{ms(metrics.firstPartialMs)}</Figure>
                <Figure>{ms(metrics.finalizationP50Ms)}</Figure>
                <Figure>{metrics.clientReconnects + metrics.providerReconnects}</Figure>
                <Figure>{(metrics.lostAudioMs / 1000).toFixed(1)} s</Figure>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-muted">
        {t('performance.server', {
          active: server.activeSessions,
          max: server.maxSessions,
          used: formatLength(server.dailyBudgetUsedMs),
          limit: formatLength(server.dailyBudgetMs),
        })}
      </p>
    </>
  );
}

const Figure = ({ children }: { children: ReactNode }) => (
  <td className="py-2.5 ps-4 text-end whitespace-nowrap tabular-nums">
    <bdi>{children}</bdi>
  </td>
);
