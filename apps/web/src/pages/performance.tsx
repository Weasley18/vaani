import { languageChoice, type LanguageCode } from '@vaani/shared';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Notice } from '@/components/notice';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatClock, formatDate, formatLength } from '@/lib/format';
import benchmark from '../../../../evaluation/results/sarvam.json';

const ms = (value: number | null) => (value === null ? '–' : `${value} ms`);
const percent = (value: number | null) => (value === null ? '–' : `${(value * 100).toFixed(1)}%`);

const GROUP_LABELS: Record<string, string> = {
  'code-mixed': 'Hindi and English mixed',
  english: 'English',
  hindi: 'Hindi',
  'code-mixed, noisy': 'Mixed, with background noise',
  'long pause': 'Mixed, with a long pause',
};

export default function PerformancePage() {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl px-5 py-8 md:py-12">
        <h1 className="text-2xl font-semibold tracking-tight">Performance</h1>
        <YourRecordings />
        <Benchmark />
      </div>
    </div>
  );
}

function YourRecordings() {
  const report = useQuery({ queryKey: ['performance'], queryFn: api.performance, refetchInterval: 15_000 });
  if (report.isError) {
    return (
      <div className="mt-6">
        <Notice title="Your figures could not be loaded" tone="problem">
          {report.error.message}
        </Notice>
      </div>
    );
  }
  if (!report.data) return null;
  const { totals, latency, recent, server } = report.data;
  return (
    <section aria-labelledby="yours" className="mt-8">
      <h2 id="yours" className="text-lg font-semibold">
        Your recordings
      </h2>
      {recent.length === 0 ? (
        <p className="mt-1 text-pencil">Measured as you record. Nothing has been recorded yet.</p>
      ) : (
        <>
          <p className="mt-1 max-w-prose text-pencil">
            {formatLength(totals.audioMs)} recorded, {formatLength(totals.billedAudioMs)} sent to Sarvam, at an estimated cost of ₹
            {totals.estimatedCostInr.toFixed(2)}.{' '}
            {latency.map(
              ({ model, firstPartialP50Ms, firstPartialP95Ms, finalizationP50Ms, finalizationP95Ms }) =>
                `With ${model}, the first words typically appear ${ms(firstPartialP50Ms)} after you start speaking (95% within ${ms(firstPartialP95Ms)}), and final text ${ms(finalizationP50Ms)} after the end of a sentence is detected (95% within ${ms(finalizationP95Ms)}).`,
            )}
          </p>
          <Table head={['Recording', 'Length', 'First words', 'Final text', 'Reconnects', 'Lost audio']}>
            {recent.map(({ id, title, createdAt, metrics }) => (
              <tr key={id}>
                <Cell>
                  <Link to={`/transcripts/${id}`} className="font-medium hover:text-blue">
                    {title}
                  </Link>
                  <span className="block text-sm text-pencil">{formatDate(createdAt)}</span>
                </Cell>
                <Cell number>{formatClock(metrics.audioMs)}</Cell>
                <Cell number>{ms(metrics.firstPartialMs)}</Cell>
                <Cell number>{ms(metrics.finalizationP50Ms)}</Cell>
                <Cell number>{metrics.clientReconnects + metrics.providerReconnects}</Cell>
                <Cell number>{(metrics.lostAudioMs / 1000).toFixed(1)} s</Cell>
              </tr>
            ))}
          </Table>
        </>
      )}
      <p className="mt-3 text-sm text-pencil">
        This server is running {server.activeSessions} of at most {server.maxSessions} recordings, and has used{' '}
        {formatLength(server.dailyBudgetUsedMs)} of its {formatLength(server.dailyBudgetMs)} for the last 24 hours.
      </p>
    </section>
  );
}

function Benchmark() {
  return (
    <section aria-labelledby="benchmark" className="mt-12">
      <h2 id="benchmark" className="text-lg font-semibold">
        Benchmark
      </h2>
      <p className="mt-1 max-w-prose text-pencil">
        Short clips of human speech, streamed to {benchmark.model} at speaking speed on {benchmark.date}. An error is a word
        that is wrong, missing or added, including a Hindi word in Latin letters. The sample is small, so a difference of
        about one point means little.
      </p>
      <Table head={['Speech', 'Language setting', 'Words', 'Word errors', 'Errors at a language switch', 'First words', 'Final text']}>
        {benchmark.groups.map((row) => (
          <tr key={row.group + row.language}>
            <Cell>{GROUP_LABELS[row.group] ?? row.group}</Cell>
            <Cell>{languageChoice(row.language as LanguageCode)}</Cell>
            <Cell number>{row.words}</Cell>
            <Cell number>{percent(row.wordErrorRate)}</Cell>
            <Cell number>{percent(row.switchErrorRate)}</Cell>
            <Cell number>{ms(row.firstPartialMs)}</Cell>
            <Cell number>{ms(row.finalizationMs)}</Cell>
          </tr>
        ))}
      </Table>
    </section>
  );
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    // Focusable, so the table can be scrolled sideways from the keyboard on a narrow screen.
    <div className="mt-4 overflow-x-auto" tabIndex={0} role="group" aria-label={`Table: ${head[0]}`}>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            {head.map((label, i) => (
              <th
                key={label}
                scope="col"
                className={cn(
                  'border-b border-line py-2 pr-4 align-bottom text-sm font-medium text-pencil last:pr-0',
                  i === 0 ? 'min-w-44 text-left' : 'min-w-20 text-right',
                  label === 'Language setting' && 'min-w-36 text-left',
                )}
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const Cell = ({ number = false, children }: { number?: boolean; children: ReactNode }) => (
  <td className={cn('border-b border-line py-2.5 pr-4 last:pr-0', number && 'text-right tabular-nums')}>{children}</td>
);
