'use client';

import { CheckCircle2, XCircle } from 'lucide-react';

export interface Toast {
  id: number;
  tone: 'success' | 'error';
  message: string;
}

export function Toasts({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4 sm:items-end sm:px-6"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.tone === 'error' ? 'alert' : 'status'}
          className="pointer-events-auto flex max-w-sm items-start gap-2 rounded-lg border border-line-strong bg-ink-850 px-4 py-3 text-sm shadow-2xl"
        >
          {t.tone === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          )}
          <p className="text-slate-200">{t.message}</p>
          <button
            type="button"
            onClick={() => {
              onDismiss(t.id);
            }}
            className="ml-2 text-xs text-slate-500 hover:text-slate-200"
            aria-label="Dismiss"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
