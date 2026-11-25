'use client';

import { Languages } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { LOCALES, LOCALE_NAMES, isLocale } from '../../lib/i18n';
import { useI18n } from './i18n';

/** Native select: keyboard and screen-reader friendly, and compact. */
export function LanguagePicker({ className = '' }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();
  const router = useRouter();
  return (
    <label className={`relative inline-flex items-center text-xs text-fg-muted ${className}`}>
      <span className="sr-only">{t.common.language}</span>
      <Languages
        className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-fg-subtle"
        aria-hidden="true"
      />
      <select
        value={locale}
        onChange={(e) => {
          if (!isLocale(e.target.value)) return;
          setLocale(e.target.value);
          // Server-rendered pages (the landing page) re-render with the new cookie.
          router.refresh();
        }}
        className="focus-ring h-7 cursor-pointer appearance-none rounded-md border border-line bg-surface py-0 pl-7 pr-2 text-xs text-fg-muted hover:border-line-strong hover:text-fg focus:outline-none"
      >
        {LOCALES.map((l) => (
          <option key={l} value={l} lang={l}>
            {LOCALE_NAMES[l]}
          </option>
        ))}
      </select>
    </label>
  );
}
