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

export function formatDate(iso: string | Date) {
  const date = new Date(iso);
  const now = new Date();
  const daysAgo = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (daysAgo === 0) return `Today, ${time.format(date)}`;
  if (daysAgo === 1) return `Yesterday, ${time.format(date)}`;
  const format = date.getFullYear() === now.getFullYear() ? day : dayWithYear;
  return `${format.format(date)}, ${time.format(date)}`;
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
