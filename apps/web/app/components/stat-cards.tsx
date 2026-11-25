import type { DocumentSummary } from '../../lib/types';

/**
 * Library summary as one row of plain figures, separated by hairlines. Only the
 * numbers that change what you do next are shown; failures appear only when there are
 * any.
 */
export function StatCards({ documents }: { documents: DocumentSummary[] }) {
  const count = (pred: (d: DocumentSummary) => boolean) => documents.filter(pred).length;
  const ready = count((d) => d.status === 'ready');
  const inProgress = count((d) => d.status === 'queued' || d.status === 'processing');
  const failed = count((d) => d.status === 'failed');
  const pdf = count((d) => d.mimeType === 'application/pdf');
  const chunks = documents.reduce((n, d) => n + d.chunkCount, 0);

  const stats: { label: string; value: string; note: string; tone?: string }[] = [
    {
      label: 'Documents',
      value: String(documents.length),
      note: `${String(pdf)} PDF, ${String(documents.length - pdf)} Word`,
    },
    {
      label: 'Searchable',
      value: String(ready),
      note: inProgress ? `${String(inProgress)} still processing` : 'All processed',
    },
    {
      label: 'Passages indexed',
      value: chunks.toLocaleString('en-US'),
      note: 'Vector and keyword search',
    },
  ];
  if (failed) {
    stats.push({
      label: 'Failed',
      value: String(failed),
      note: 'Open a document to see why',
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
