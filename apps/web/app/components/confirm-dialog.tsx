'use client';

import { AlertTriangle } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button } from './ui';

interface Props {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Modal confirmation built on the native <dialog> element (focus trap and Esc for free). */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  busy,
  onConfirm,
  onCancel,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-line-strong bg-ink-900 p-0 text-slate-200 shadow-2xl backdrop:bg-black/60"
    >
      <div className="flex gap-4 p-5">
        <span className="h-fit rounded-full bg-red-500/10 p-2 text-red-300 ring-1 ring-red-400/20">
          <AlertTriangle className="h-5 w-5" />
        </span>
        <div>
          <h2 id="confirm-title" className="text-base font-semibold text-slate-100">
            {title}
          </h2>
          <p className="mt-1 text-sm text-slate-400">{description}</p>
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-line bg-ink-850 px-5 py-3">
        <Button onClick={onCancel} disabled={busy} autoFocus>
          Cancel
        </Button>
        <Button variant="danger" onClick={onConfirm} disabled={busy}>
          {busy ? 'Deleting…' : confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
