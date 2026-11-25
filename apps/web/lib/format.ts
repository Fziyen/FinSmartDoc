/** Display helpers. Kept pure so they can be unit-tested. */
import { INTL_LOCALE, type Locale } from './i18n/config';
import type { Messages } from './i18n/en';

export function formatBytes(bytes: number, locale: Locale = 'en'): string {
  const number = (value: number, digits: number) =>
    value.toLocaleString(INTL_LOCALE[locale], {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  if (bytes < 1024) return `${number(bytes, 0)} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value < 10 ? number(value, 1) : number(Math.round(value), 0)} ${units[i] ?? ''}`;
}

export function formatRelativeTime(
  iso: string,
  t: Messages['time'],
  locale: Locale = 'en',
  now: Date = new Date(),
): string {
  const seconds = Math.round((now.getTime() - new Date(iso).getTime()) / 1000);
  if (seconds < 45) return t.justNow;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t.minutesAgo(minutes);
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t.hoursAgo(hours);
  const days = Math.round(hours / 24);
  if (days < 7) return t.daysAgo(days);
  return formatDate(iso, locale);
}

/** A calendar date in the interface language, e.g. 1 Oct 2026 / 1.10.2026. */
export function formatDate(iso: string, locale: Locale = 'en'): string {
  return new Date(iso).toLocaleDateString(INTL_LOCALE[locale], {
    day: 'numeric',
    month: locale === 'en' ? 'short' : 'numeric',
    year: 'numeric',
  });
}

export function formatTime(date: Date, locale: Locale = 'en'): string {
  return date.toLocaleTimeString(INTL_LOCALE[locale], { hour: '2-digit', minute: '2-digit' });
}

export type FileKind = 'PDF' | 'DOCX' | 'XLSX' | 'CSV';

const KIND_BY_MIME: Record<string, FileKind> = {
  'application/pdf': 'PDF',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLSX',
  'application/vnd.ms-excel': 'XLSX',
  'text/csv': 'CSV',
};

/** The short format label shown on file tags. Unknown types fall back to DOCX. */
export function fileKind(mimeType: string): FileKind {
  return KIND_BY_MIME[mimeType] ?? 'DOCX';
}
