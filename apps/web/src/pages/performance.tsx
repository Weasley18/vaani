import type { PerformanceReport } from '@vaani/shared';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Notice } from '@/components/notice';
import { Skeleton } from '@/components/skeleton';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatClock, formatDate, formatLength } from '@/lib/format';
import benchmark from '../../../../evaluation/results/sarvam.json';

const ms = (value: number | null) => (value === null ? '–' : `${value} ms`);
const percent = (value: number | null) => (value === null ? '–' : `${(value * 100).toFixed(1)}%`);

const SPEECH = [
  { group: 'code-mixed', label: 'Hindi and English mixed' },
  { group: 'code-mixed, noisy', label: 'Mixed, with background noise' },
  { group: 'english', label: 'English' },
  { group: 'hindi', label: 'Hindi' },
];
/** Right-hand end of the error scale. */
const MAX_ERROR_RATE = 0.1;

const benchmarkDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(benchmark.date));

const benchmarkFor = (group: string, language: string) =>
  benchmark.groups.find((row) => row.group === group && row.language === language);

export default function PerformancePage() {
  const report = useQuery({ queryKey: ['performance'], queryFn: api.performance, refetchInterval: 15_000 });
  const measured = report.data?.latency.find((row) => row.firstPartialP50Ms !== null && row.finalizationP50Ms !== null);
  const typical = benchmarkFor('code-mixed', 'hi-IN')!;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-5 py-8 md:py-12">
        <h1 className="text-3xl font-semibold">Performance</h1>
        <Section
          title="From speech to text"
          note={measured ? `Typical for your ${measured.utterances} recorded sentences` : 'Typical in the benchmark'}
        >
          <SentenceTimeline
            firstMs={measured?.firstPartialP50Ms ?? typical.firstPartialMs!}
            finalMs={measured?.finalizationP50Ms ?? typical.finalizationMs!}
          />
        </Section>
        <Section title="Words it gets wrong" note={`${benchmark.model}, ${benchmarkDate}`}>
          <ErrorRates />
        </Section>
        <Section title="Your recordings" note={report.data && usageNote(report.data)}>
          {report.isPending && <Skeleton className="mt-5 h-24" />}
          {report.isError && (
            <div className="mt-5">
              <Notice title="Your figures could not be loaded" tone="problem">
                {report.error.message}
              </Notice>
            </div>
          )}
          {report.data && <Recordings report={report.data} />}
        </Section>
      </div>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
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
    { label: 'Speech is detected', width: 'sm:w-[24%]', value: null },
    { label: 'First words appear', width: 'sm:w-[34%]', value: `${firstMs} ms` },
    { label: 'One second of silence', width: 'sm:w-[24%]', value: '1 s' },
    { label: 'Final text, saved', width: 'sm:w-[18%]', value: `${finalMs} ms` },
  ];
  return (
    <ol className="mt-7 max-sm:space-y-4 sm:flex">
      {steps.map(({ label, width, value }, i) => (
        <li key={label} className={cn('relative sm:pt-5', width)}>
          <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px] bg-action max-sm:hidden" />
          <span aria-hidden="true" className="absolute top-0 left-0 h-3.5 w-[3px] rounded-b-sm bg-action max-sm:hidden" />
          <span className="block text-2xl leading-8 font-semibold tabular-nums">{value ? `+ ${value}` : 'Start'}</span>
          <span className="block text-sm text-muted">{label}</span>
          {i === 1 && <span className="block text-sm text-muted">and keep up as you speak</span>}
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
            <th scope="col">Speech</th>
            <th scope="col">Word errors</th>
            <th scope="col">With automatic detection</th>
          </tr>
        </thead>
        <tbody>
          {SPEECH.map(({ group, label }) => {
            const chosen = benchmarkFor(group, 'hi-IN')!;
            const detected = benchmarkFor(group, 'auto');
            return (
              <tr key={group} title={`${label}: ${percent(chosen.wordErrorRate)} of ${chosen.words} words`}>
                <th scope="row" className="w-2/5 py-2 pr-4 text-left font-normal sm:w-64">
                  {label}
                </th>
                <td className="py-2">
                  <span className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="h-5 rounded-r-sm bg-action"
                      style={{ width: `${(chosen.wordErrorRate! / MAX_ERROR_RATE) * 75}%` }}
                    />
                    <span className="font-semibold tabular-nums">{percent(chosen.wordErrorRate)}</span>
                  </span>
                </td>
                <td className="w-44 py-2 text-right text-sm text-muted tabular-nums max-sm:hidden">
                  {detected ? `${percent(detected.wordErrorRate)} auto-detected` : 'not tested'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-3 max-w-prose text-sm text-muted">
        Short clips of human speech, with the language set to Hindi and English. A word counts as wrong if it is
        misheard, missing, added, or in the wrong script. The sample is small, so a point of difference means little.
      </p>
    </>
  );
}

const usageNote = ({ totals, server }: PerformanceReport) =>
  totals.sessions > 0
    ? `${formatLength(totals.audioMs)}, about ₹${totals.estimatedCostInr.toFixed(2)}`
    : `${formatLength(server.dailyBudgetMs - server.dailyBudgetUsedMs)} left on this server today`;

function Recordings({ report: { recent, server } }: { report: PerformanceReport }) {
  if (recent.length === 0) {
    return <p className="mt-5 text-muted">Latency, reconnects and lost audio are listed here after your first recording.</p>;
  }
  return (
    <>
      {/* Focusable, so the table can be scrolled sideways from the keyboard on a narrow screen. */}
      <div className="mt-2 overflow-x-auto rounded-sm" tabIndex={0} role="group" aria-label="Table of recordings">
        <table className="w-full">
          <thead>
            <tr className="text-sm text-muted">
              <th scope="col" className="min-w-48 py-2 text-left font-normal">
                Recording
              </th>
              {['Length', 'First words', 'Final text', 'Reconnects', 'Lost audio'].map((label) => (
                <th key={label} scope="col" className="py-2 pl-4 text-right font-normal whitespace-nowrap">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {recent.map(({ id, title, createdAt, metrics }) => (
              <tr key={id} className="border-t border-line">
                <td className="max-w-64 py-2.5">
                  <Link to={`/transcripts/${id}`} className="block truncate font-medium hover:text-action">
                    {title}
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
        This server is running {server.activeSessions} of at most {server.maxSessions} recordings, and has used{' '}
        {formatLength(server.dailyBudgetUsedMs)} of its {formatLength(server.dailyBudgetMs)} for the last 24 hours.
      </p>
    </>
  );
}

const Figure = ({ children }: { children: ReactNode }) => (
  <td className="py-2.5 pl-4 text-right whitespace-nowrap tabular-nums">{children}</td>
);
