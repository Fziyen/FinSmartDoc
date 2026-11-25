'use client';

import { fileKind } from '../../lib/format';
import { INTL_LOCALE } from '../../lib/i18n';
import type { DocumentSummary } from '../../lib/types';
import { useI18n } from './i18n';

/**
 * Library summary as one row of plain figures, separated by hairlines. Only the
 * numbers that change what you do next are shown; failures appear only when there are
 * any.
 */
export function StatCards({ documents }: { documents: DocumentSummary[] }) {
  const { t, locale } = useI18n();
  const count = (pred: (d: DocumentSummary) => boolean) => documents.filter(pred).length;
  const ready = count((d) => d.status === 'ready');
  const inProgress = count((d) => d.status === 'queued' || d.status === 'processing');
  const failed = count((d) => d.status === 'failed');
  const pdf = count((d) => fileKind(d.mimeType) === 'PDF');
  const sheets = count((d) => ['XLSX', 'CSV'].includes(fileKind(d.mimeType)));
  const chunks = documents.reduce((n, d) => n + d.chunkCount, 0);

  const stats: { label: string; value: string; note: string; tone?: string }[] = [
    {
      label: t.stats.documents,
      value: String(documents.length),
      note: t.stats.documentsNote(pdf, documents.length - pdf - sheets, sheets),
    },
    {
      label: t.stats.searchable,
      value: String(ready),
      note: inProgress ? t.stats.stillProcessing(inProgress) : t.stats.allProcessed,
    },
    {
      label: t.stats.passages,
      value: chunks.toLocaleString(INTL_LOCALE[locale]),
      note: t.stats.passagesNote,
    },
  ];
  if (failed) {
    stats.push({
      label: t.stats.failed,
      value: String(failed),
      note: t.stats.failedNote,
      tone: 'text-danger',
    });
  }

  return (
    <dl className="grid grid-cols-2 divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-soft sm:flex sm:divide-x">
      {stats.map((s) => (
        <div key={s.label} className="px-4 py-3 sm:flex-1">
          <dt className="text-xs text-fg-subtle">{s.label}</dt>
          <dd className={`mt-0.5 text-xl font-semibold tabular-nums ${s.tone ?? 'text-fg'}`}>
            {s.value}
          </dd>
          <dd className="mt-0.5 truncate text-xs text-fg-subtle">{s.note}</dd>
        </div>
      ))}
    </dl>
  );
}
