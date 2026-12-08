import type { StoredStatus } from '@vaani/shared';
import { intlLocale, t } from '@/i18n';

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
  return ms < 60_000
    ? t('common.seconds', { count: Math.floor(ms / 1000) })
    : t('common.minutes', { count: Math.floor(ms / 60_000) });
}

const formatWith = (date: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(intlLocale(), options).format(date);

const daysAgo = (date: Date) => Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);

export const formatTime = (iso: string) => formatWith(new Date(iso), { hour: 'numeric', minute: '2-digit' });

export const formatDay = (iso: string) => formatWith(new Date(iso), { dateStyle: 'medium' });

export function formatDate(iso: string) {
  const days = daysAgo(new Date(iso));
  const day = days === 0 ? t('history.today') : days === 1 ? t('history.yesterday') : formatDay(iso);
  return t('common.dateAndTime', { day, time: formatTime(iso) });
}

/** Heading under which a recording is listed. */
export function formatPeriod(iso: string) {
  const date = new Date(iso);
  const days = daysAgo(date);
  if (days === 0) return t('history.today');
  if (days === 1) return t('history.yesterday');
  return days < 7 ? t('history.thisWeek') : formatWith(date, { month: 'long', year: 'numeric' });
}

export const isRecentDay = (iso: string) => daysAgo(new Date(iso)) <= 1;

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

export const defaultTitle = () =>
  t('live.defaultTitle', {
    date: formatWith(new Date(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }),
  });

export const statusLabel = (status: StoredStatus) => t(`status.${status === 'created' ? 'recording' : status}`);
