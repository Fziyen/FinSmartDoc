'use client';

import Link from 'next/link';
import { useEffect, useState, type SyntheticEvent } from 'react';
import { ApiError, getMe, logIn } from '../../lib/api';
import { safeNextPath } from '../../lib/auth-redirect';
import {
  AuthShell,
  Field,
  FormError,
  PasswordField,
  SubmitButton,
  field,
} from '../components/auth-shell';

function nextPath(): string {
  return safeNextPath(new URLSearchParams(window.location.search).get('next'));
}

export default function LoginPage() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Already signed in (for example a second tab): skip the form.
  useEffect(() => {
    void getMe().then(
      (user) => {
        if (user) window.location.replace(nextPath());
      },
      () => undefined,
    );
  }, []);

  async function onSubmit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await logIn({ email: field(form, 'email'), password: field(form, 'password') });
      // Full navigation, so no state from a previous user survives in memory.
      window.location.replace(nextPath());
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'rate_limited'
          ? 'Too many sign-in attempts. Wait a minute and try again.'
          : err instanceof Error
            ? err.message
            : String(err),
      );
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Sign in"
      subtitle="Welcome back. Sign in to your document workspace."
      footer={
        <>
          New here?{' '}
          <Link href="/signup" className="font-medium text-accent hover:text-cyan-300">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4" noValidate={false}>
        <FormError message={error} />
        <Field
          id="email"
          name="email"
          type="email"
          label="Email"
          autoComplete="username"
          required
          maxLength={254}
          autoFocus
        />
        <PasswordField
          id="password"
          name="password"
          label="Password"
          autoComplete="current-password"
          required
          maxLength={1024}
        />
        <SubmitButton busy={busy}>{busy ? 'Signing in…' : 'Sign in'}</SubmitButton>
      </form>
    </AuthShell>
  );
}
