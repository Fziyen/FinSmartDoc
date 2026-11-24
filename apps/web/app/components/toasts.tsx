'use client';

import { X } from 'lucide-react';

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
          className={`pointer-events-auto flex max-w-sm items-start gap-3 rounded-md border border-line-strong border-l-[3px] bg-surface py-2.5 pl-3 pr-2 text-sm text-fg shadow-md ${t.tone === 'error' ? 'border-l-danger' : 'border-l-ok'}`}
        >
          <p className="flex-1">{t.message}</p>
          <button
            type="button"
            onClick={() => {
              onDismiss(t.id);
            }}
            className="focus-ring rounded p-0.5 text-fg-subtle hover:text-fg"
            aria-label="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
