'use client';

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
            className="font-medium text-accent hover:underline"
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
            className="focus-ring w-full rounded text-center text-sm text-accent hover:underline"
          >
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
      subtitle="Use the email and password for your account."
      footer={
        <>
          New here?{' '}
          <Link href="/signup" className="font-medium text-accent hover:underline">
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

      <div className="mt-8 rounded-md border border-line bg-surface p-4">
        <p className="text-sm font-medium text-fg">Try it without an account</p>
        <p className="mt-1 text-sm text-fg-subtle">
          A guest account comes with the sample documents. It is deleted, with anything you upload,
          after 24 hours.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void onGuest()}
          className="focus-ring mt-3 inline-flex h-8 items-center rounded-md border border-line-strong bg-surface px-3 text-sm font-medium text-fg hover:bg-subtle disabled:opacity-50"
        >
          Continue as guest
        </button>
      </div>
    </AuthShell>
  );
}
