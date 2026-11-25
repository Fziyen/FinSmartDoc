'use client';

import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { useI18n } from './i18n';
import { LanguagePicker } from './language-picker';
import { Wordmark } from './logo';

/** Narrow centred card used by the sign-in and sign-up pages. */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="flex min-h-full flex-col px-4 py-10 sm:py-16">
      <main className="mx-auto w-full max-w-[24rem]">
        <div className="flex items-center justify-between gap-3">
          <Wordmark className="text-base" />
          <LanguagePicker />
        </div>

        <div className="mt-8 rounded-xl border border-line bg-surface p-6 shadow-soft sm:p-7">
          <h1 className="text-xl font-semibold text-fg">{title}</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-fg-subtle">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>

        <p className="mt-5 px-1 text-sm text-fg-subtle">{footer}</p>
      </main>
    </div>
  );
}

const fieldClass =
  'focus-ring w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none';

export function Field({
  label,
  hint,
  className = '',
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode; id: string }) {
  return (
    <div>
      <label htmlFor={input.id} className="mb-1.5 block text-sm font-medium text-fg">
        {label}
      </label>
      <input {...input} className={`${fieldClass} ${className}`} />
      {hint && <div className="mt-1.5 text-xs text-fg-subtle">{hint}</div>}
    </div>
  );
}

export function PasswordField({
  label,
  hint,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode; id: string }) {
  const [visible, setVisible] = useState(false);
  const { t } = useI18n();
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <label htmlFor={input.id} className="block text-sm font-medium text-fg">
          {label}
        </label>
        <button
          type="button"
          aria-label={visible ? t.auth.hidePassword : t.auth.showPassword}
          aria-pressed={visible}
          onClick={() => {
            setVisible(!visible);
          }}
          className="focus-ring flex items-center gap-1 rounded text-xs text-fg-subtle hover:text-fg"
        >
          {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          {visible ? t.auth.hide : t.auth.show}
        </button>
      </div>
      <input {...input} type={visible ? 'text' : 'password'} className={fieldClass} />
      {hint && <div className="mt-1.5 text-xs text-fg-subtle">{hint}</div>}
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

export function SubmitButton({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="focus-ring inline-flex h-9 w-full items-center justify-center rounded-md bg-accent px-3 text-sm font-medium text-on-accent hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
    >
      {children}
    </button>
  );
}

/** A text field's value from FormData ('' if missing or a file). */
export function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}
