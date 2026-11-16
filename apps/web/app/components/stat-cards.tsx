import { AlertTriangle, CheckCircle2, FileText, Layers, Loader2 } from 'lucide-react';
import type { ComponentType } from 'react';
import type { DocumentSummary } from '../../lib/types';

interface Stat {
  label: string;
  value: number;
  hint: string;
  icon: ComponentType<{ className?: string }>;
  tone: string;
}

export function StatCards({ documents }: { documents: DocumentSummary[] }) {
  const count = (pred: (d: DocumentSummary) => boolean) => documents.filter(pred).length;
  const ready = count((d) => d.status === 'ready');
  const inProgress = count((d) => d.status === 'queued' || d.status === 'processing');
  const failed = count((d) => d.status === 'failed');
  const chunks = documents.reduce((n, d) => n + d.chunkCount, 0);

  const stats: Stat[] = [
    {
      label: 'Documents',
      value: documents.length,
      hint: `${count((d) => d.mimeType === 'application/pdf')} PDF · ${count((d) => d.mimeType !== 'application/pdf')} DOCX`,
      icon: FileText,
      tone: 'bg-indigo-50 text-indigo-600',
    },
    {
      label: 'Ready to search',
      value: ready,
      hint: documents.length ? `${Math.round((ready / documents.length) * 100)}% of library` : '—',
      icon: CheckCircle2,
      tone: 'bg-emerald-50 text-emerald-600',
    },
    {
      label: 'Processing',
      value: inProgress,
      hint: inProgress ? 'Parsing and indexing' : 'Nothing in the queue',
      icon: Loader2,
      tone: 'bg-amber-50 text-amber-600',
    },
    {
      label: 'Indexed chunks',
      value: chunks,
      hint: failed
        ? `${failed} failed document${failed > 1 ? 's' : ''}`
        : 'Hybrid vector + keyword index',
      icon: failed ? AlertTriangle : Layers,
      tone: failed ? 'bg-red-50 text-red-600' : 'bg-sky-50 text-sky-600',
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
      {stats.map((s) => (
        <div
          key={s.label}
          className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
        >
          <span className={`rounded-lg p-2 ${s.tone}`}>
            <s.icon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">{s.label}</p>
            <p className="mt-0.5 text-2xl font-semibold tabular-nums text-slate-900">{s.value}</p>
            <p className="mt-0.5 truncate text-xs text-slate-400">{s.hint}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
