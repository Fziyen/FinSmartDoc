import { AlertTriangle, CheckCircle2, FileText, Layers, Loader2 } from 'lucide-react';
import type { ComponentType } from 'react';
import type { DocumentSummary } from '../../lib/types';

interface Stat {
  label: string;
  value: number;
  hint: string;
  icon: ComponentType<{ className?: string }>;
  tone: string;
  /** 0–1, drawn as a thin progress bar under the value. */
  progress?: number;
}

export function StatCards({ documents }: { documents: DocumentSummary[] }) {
  const count = (pred: (d: DocumentSummary) => boolean) => documents.filter(pred).length;
  const ready = count((d) => d.status === 'ready');
  const inProgress = count((d) => d.status === 'queued' || d.status === 'processing');
  const failed = count((d) => d.status === 'failed');
  const chunks = documents.reduce((n, d) => n + d.chunkCount, 0);
  const total = documents.length;

  const stats: Stat[] = [
    {
      label: 'Documents',
      value: total,
      hint: `${count((d) => d.mimeType === 'application/pdf')} PDF · ${count((d) => d.mimeType !== 'application/pdf')} DOCX`,
      icon: FileText,
      tone: 'text-blue-300 bg-blue-500/10 ring-blue-400/20',
    },
    {
      label: 'Indexed',
      value: ready,
      hint: total
        ? `${Math.round((ready / total) * 100)}% of library searchable`
        : 'Nothing uploaded yet',
      icon: CheckCircle2,
      tone: 'text-emerald-300 bg-emerald-500/10 ring-emerald-400/20',
      progress: total ? ready / total : 0,
    },
    {
      label: 'Processing',
      value: inProgress,
      hint: inProgress ? 'Parsing, chunking and embedding' : 'Queue is empty',
      icon: Loader2,
      tone: 'text-amber-300 bg-amber-500/10 ring-amber-400/20',
    },
    {
      label: failed ? 'Failed' : 'Vector chunks',
      value: failed || chunks,
      hint: failed ? 'Open a document to see why' : 'Hybrid vector + keyword index',
      icon: failed ? AlertTriangle : Layers,
      tone: failed
        ? 'text-red-300 bg-red-500/10 ring-red-400/20'
        : 'text-cyan-300 bg-cyan-500/10 ring-cyan-400/20',
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4">
      {stats.map((s) => (
        <div key={s.label} className="rounded-xl border border-line bg-ink-900/80 p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-400">{s.label}</p>
            <span className={`rounded-lg p-1.5 ring-1 ${s.tone}`}>
              <s.icon className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-white">{s.value}</p>
          {s.progress !== undefined && (
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-ink-700" aria-hidden="true">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-blue-500"
                style={{ width: `${Math.round(s.progress * 100)}%` }}
              />
            </div>
          )}
          <p className="mt-2 truncate text-xs text-slate-500">{s.hint}</p>
        </div>
      ))}
    </div>
  );
}
