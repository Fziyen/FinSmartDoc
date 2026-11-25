import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { DocumentStatus } from '../../lib/types';

/** A flat white surface with a hairline border, the basic building block of each page. */
export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-line bg-surface shadow-soft ${className}`}>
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
    <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <h2 id={id} className="truncate text-sm font-semibold text-fg">
          {title}
        </h2>
        {subtitle && <p className="mt-0.5 truncate text-xs text-fg-subtle">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
    </header>
  );
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50',
  secondary:
    'border border-line-strong bg-surface text-fg hover:bg-subtle disabled:text-fg-faint disabled:hover:bg-surface',
  ghost: 'text-fg-muted hover:bg-subtle hover:text-fg disabled:opacity-40',
  danger: 'bg-danger text-white hover:opacity-90 disabled:opacity-50 dark:text-canvas',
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
      className={`focus-ring inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium disabled:cursor-not-allowed ${VARIANTS[variant]} ${className}`}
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
      className={`focus-ring inline-flex h-8 w-8 items-center justify-center rounded-md text-fg-subtle hover:bg-subtle hover:text-fg disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent ${className}`}
    />
  );
}

const STATUS: Record<DocumentStatus, { label: string; className: string }> = {
  queued: { label: 'Queued', className: 'bg-subtle text-fg-subtle' },
  processing: { label: 'Processing', className: 'bg-warn-soft text-warn' },
  ready: { label: 'Indexed', className: 'bg-ok-soft text-ok' },
  failed: { label: 'Failed', className: 'bg-danger-soft text-danger' },
};

/** Status in a soft tinted pill. */
export function StatusBadge({ status }: { status: DocumentStatus }) {
  const s = STATUS[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${s.className}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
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
      className="focus-ring inline-flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-fg-muted hover:text-fg"
    >
      <span
        className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors ${checked ? 'border-accent bg-accent' : 'border-line-strong bg-subtle'}`}
        aria-hidden="true"
      >
        <span
          className={`inline-block h-3 w-3 rounded-full bg-surface shadow-sm transition-transform ${checked ? 'translate-x-3' : 'translate-x-px'}`}
        />
      </span>
      {label}
    </button>
  );
}

/** Small file-type label used in tables. */
export function FileTile({ kind }: { kind: 'PDF' | 'DOCX' }) {
  return (
    <span className="inline-flex h-5 w-10 shrink-0 items-center justify-center rounded-[3px] border border-line-strong font-mono text-[10px] font-medium text-fg-subtle">
      {kind}
    </span>
  );
}

/** Two- or more-option segmented control, used for filters and viewer modes. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: ReactNode }[];
  onChange: (id: T) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="inline-flex rounded-md border border-line-strong bg-surface p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          aria-selected={value === o.id}
          onClick={() => {
            onChange(o.id);
          }}
          className={`focus-ring rounded-[3px] px-2.5 py-1 text-xs font-medium ${value === o.id ? 'bg-subtle text-fg' : 'text-fg-subtle hover:text-fg'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const inputClass =
  'focus-ring w-full rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-sm text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none';
