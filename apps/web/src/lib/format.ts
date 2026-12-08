import type { StoredStatus } from '@vaani/shared';

const pad = (value: number) => String(value).padStart(2, '0');

export function formatClock(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}`
    : `${minutes}:${pad(seconds % 60)}`;
}

/** Spelled out, for sentences: "45 sec", "12 min". */
export function formatLength(ms: number) {
  return ms < 60_000 ? `${Math.floor(ms / 1000)} sec` : `${Math.floor(ms / 60_000)} min`;
}

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const dayWithYear = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

const daysAgo = (date: Date) => Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);

export const formatTime = (iso: string) => time.format(new Date(iso));

export function formatDate(iso: string) {
  const date = new Date(iso);
  const days = daysAgo(date);
  if (days === 0) return `Today, ${time.format(date)}`;
  if (days === 1) return `Yesterday, ${time.format(date)}`;
  const format = date.getFullYear() === new Date().getFullYear() ? day : dayWithYear;
  return `${format.format(date)}, ${time.format(date)}`;
}

/** Heading under which a recording is listed. */
export function formatPeriod(iso: string) {
  const date = new Date(iso);
  const days = daysAgo(date);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return days < 7 ? 'This week' : month.format(date);
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

export const defaultTitle = () => `Recording, ${day.format(new Date())} ${time.format(new Date())}`;

export const STATUS_LABELS: Record<StoredStatus, string> = {
  created: 'Not started',
  recording: 'Recording',
  completed: 'Completed',
  interrupted: 'Ended early',
  failed: 'Failed',
};
