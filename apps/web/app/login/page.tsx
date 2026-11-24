'use client';

import { KeyRound, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type SyntheticEvent } from 'react';
import { ApiError, completeLogin, getMe, logIn, startGuestSession } from '../../lib/api';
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

function message(err: unknown): string {
  if (err instanceof ApiError && err.code === 'rate_limited')
    return 'Too many attempts. Wait a minute and try again.';
  return err instanceof Error ? err.message : String(err);
}

export default function LoginPage() {
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [useRecovery, setUseRecovery] = useState(false);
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

  // Full navigation after sign-in, so no state from a previous user survives in memory.
  const done = () => {
    window.location.replace(nextPath());
  };

  async function onPassword(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const res = await logIn({ email: field(form, 'email'), password: field(form, 'password') });
      if (res.mfaRequired) {
        setStep('code');
        setBusy(false);
      } else done();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }

  async function onCode(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await completeLogin(
        useRecovery
          ? { recoveryCode: field(form, 'recoveryCode') }
          : { code: field(form, 'code').replace(/\s/g, '') },
      );
      done();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'mfa_challenge_expired') {
        setStep('password');
        setUseRecovery(false);
      }
      setError(message(err));
      setBusy(false);
    }
  }

  async function onGuest() {
    setBusy(true);
    setError(null);
    try {
      await startGuestSession();
      window.location.replace('/');
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }

  if (step === 'code') {
    return (
      <AuthShell
        title="Two-factor sign-in"
        subtitle={
          useRecovery
            ? 'Enter one of the recovery codes you saved when you turned on 2FA. Each works once.'
            : 'Enter the 6-digit code from your authenticator app.'
        }
        footer={
          <button
            type="button"
            className="font-medium text-accent hover:text-cyan-300"
            onClick={() => {
              setStep('password');
              setError(null);
            }}
          >
            Back to sign in
          </button>
        }
      >
        <form onSubmit={(e) => void onCode(e)} className="space-y-4">
          <FormError message={error} />
          {useRecovery ? (
            <Field
              key="recovery"
              id="recoveryCode"
              name="recoveryCode"
              label="Recovery code"
              autoComplete="off"
              spellCheck={false}
              placeholder="xxxxx-xxxxx"
              required
              maxLength={32}
              autoFocus
            />
          ) : (
            <Field
              key="code"
              id="code"
              name="code"
              label="Authentication code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{3}\s?\d{3}"
              placeholder="123 456"
              required
              maxLength={7}
              autoFocus
              className="tracking-widest"
            />
          )}
          <SubmitButton busy={busy}>{busy ? 'Checking…' : 'Verify'}</SubmitButton>
          <button
            type="button"
            onClick={() => {
              setUseRecovery(!useRecovery);
              setError(null);
            }}
            className="flex w-full items-center justify-center gap-1.5 text-xs text-slate-400 hover:text-slate-200"
          >
            <KeyRound className="h-3.5 w-3.5" />
            {useRecovery
              ? 'Use the authenticator app instead'
              : 'Lost your phone? Use a recovery code'}
          </button>
        </form>
      </AuthShell>
    );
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
      <form onSubmit={(e) => void onPassword(e)} className="space-y-4">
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

      <div className="my-5 flex items-center gap-3 text-xs text-slate-500">
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => void onGuest()}
        className="flex w-full items-center justify-center gap-2 rounded-lg border border-line-strong bg-ink-800 px-3 py-2.5 text-sm font-medium text-slate-200 transition hover:border-accent/50 hover:bg-ink-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:opacity-50"
      >
        <Sparkles className="h-4 w-4 text-accent" />
        Try the demo without an account
      </button>
      <p className="mt-2 text-center text-xs text-slate-500">
        Sample documents included. Guest data is deleted after 24 hours.
      </p>
    </AuthShell>
  );
}
