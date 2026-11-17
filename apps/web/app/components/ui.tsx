import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { DocumentStatus } from '../../lib/types';

/** A dark surface with a hairline border, the basic building block of the dashboard. */
export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-line bg-ink-900/80 ${className}`}>
      {children}
    </section>
  );
}

export function PanelHeader({
  title,
  subtitle,
  actions,
  id,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  id?: string;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-4">
      <div className="min-w-0">
        <h2 id={id} className="truncate text-[15px] font-semibold text-slate-100">
          {title}
        </h2>
        {subtitle && <p className="mt-1 truncate text-xs text-slate-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
    </header>
  );
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-[0_0_20px_-6px_rgba(34,211,238,0.6)] hover:from-cyan-400 hover:to-blue-500 disabled:opacity-40',
  secondary:
    'border border-line-strong bg-ink-800 text-slate-200 hover:border-slate-500 hover:bg-ink-700 disabled:opacity-40',
  ghost: 'text-slate-400 hover:bg-ink-700 hover:text-slate-100 disabled:opacity-30',
  danger: 'bg-red-600 text-white hover:bg-red-500 disabled:opacity-40',
};

export function Button({
  variant = 'secondary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-not-allowed ${VARIANTS[variant]} ${className}`}
    />
  );
}

/** Square icon-only button; always pass an aria-label. */
export function IconButton({
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { 'aria-label': string }) {
  return (
    <button
      type="button"
      title={props['aria-label']}
      {...props}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-ink-700 hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:cursor-not-allowed disabled:opacity-30 ${className}`}
    />
  );
}

const STATUS: Record<DocumentStatus, { label: string; className: string; dot: string }> = {
  queued: { label: 'Queued', className: 'text-slate-300 bg-slate-500/15', dot: 'bg-slate-400' },
  processing: {
    label: 'Processing',
    className: 'text-amber-300 bg-amber-400/10',
    dot: 'bg-amber-400 animate-pulse',
  },
  ready: {
    label: 'Indexed',
    className: 'text-emerald-300 bg-emerald-400/10',
    dot: 'bg-emerald-400',
  },
  failed: { label: 'Failed', className: 'text-red-300 bg-red-400/10', dot: 'bg-red-400' },
};

export function StatusBadge({ status }: { status: DocumentStatus }) {
  const s = STATUS[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${s.className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
      {s.label}
    </span>
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => {
        onChange(!checked);
      }}
      className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-300 hover:bg-ink-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
    >
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${checked ? 'bg-gradient-to-r from-cyan-500 to-blue-600' : 'bg-ink-700'}`}
        aria-hidden="true"
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white shadow transition ${checked ? 'translate-x-4' : 'translate-x-0.5'}`}
        />
      </span>
      {label}
    </button>
  );
}

/** PDF / DOCX tile used in tables and headers. */
export function FileTile({ kind }: { kind: 'PDF' | 'DOCX' }) {
  return (
    <span
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold ring-1 ${kind === 'PDF' ? 'bg-red-500/10 text-red-300 ring-red-400/20' : 'bg-blue-500/10 text-blue-300 ring-blue-400/20'}`}
    >
      {kind}
    </span>
  );
}
