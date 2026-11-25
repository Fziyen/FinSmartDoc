'use client';

import { useState } from 'react';
import { startGuestSession } from '../../lib/api';
import { APP_HOME } from '../../lib/auth-redirect';
import { errorMessage } from '../../lib/i18n';
import { useI18n } from './i18n';

/** Starts a temporary guest account with the sample documents and opens the app. */
export function GuestButton({ className = '' }: { className?: string }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      await startGuestSession();
      window.location.assign(APP_HOME);
    } catch (err) {
      setError(errorMessage(t, err));
      setBusy(false);
    }
  }

  return (
    <div className={className}>
      <button
        type="button"
        disabled={busy}
        onClick={() => void start()}
        className="focus-ring inline-flex h-10 items-center rounded-md bg-accent px-4 text-sm font-medium text-on-accent hover:bg-accent-hover disabled:opacity-60"
      >
        {busy ? t.landing.startingDemo : t.landing.tryDemo}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
