'use client';

import Link from 'next/link';
import { useEffect, useState, type SyntheticEvent } from 'react';
import { ApiError, completeLogin, getMe, logIn, startGuestSession } from '../../lib/api';
import { APP_HOME, safeNextPath } from '../../lib/auth-redirect';
import { errorMessage, type Messages } from '../../lib/i18n';
import { useI18n } from '../components/i18n';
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

function message(t: Messages, err: unknown): string {
  if (err instanceof ApiError && err.code === 'rate_limited') return t.auth.tooManyAttempts;
  return errorMessage(t, err);
}

export default function LoginPage() {
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { t } = useI18n();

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
      setError(message(t, err));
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
      setError(message(t, err));
      setBusy(false);
    }
  }

  async function onGuest() {
    setBusy(true);
    setError(null);
    try {
      await startGuestSession();
      window.location.replace(APP_HOME);
    } catch (err) {
      setError(message(t, err));
      setBusy(false);
    }
  }

  if (step === 'code') {
    return (
      <AuthShell
        title={t.auth.twoFactorTitle}
        subtitle={useRecovery ? t.auth.recoverySubtitle : t.auth.twoFactorSubtitle}
        footer={
          <button
            type="button"
            className="font-medium text-accent hover:underline"
            onClick={() => {
              setStep('password');
              setError(null);
            }}
          >
            {t.auth.backToSignIn}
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
              label={t.auth.recoveryCode}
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
              label={t.auth.authCode}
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
          <SubmitButton busy={busy}>{busy ? t.auth.checking : t.auth.verify}</SubmitButton>
          <button
            type="button"
            onClick={() => {
              setUseRecovery(!useRecovery);
              setError(null);
            }}
            className="focus-ring w-full rounded text-center text-sm text-accent hover:underline"
          >
            {useRecovery ? t.auth.useAuthenticator : t.auth.useRecovery}
          </button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={t.auth.signInTitle}
      subtitle={t.auth.signInSubtitle}
      footer={
        <>
          {t.auth.newHere}{' '}
          <Link href="/signup" className="font-medium text-accent hover:underline">
            {t.auth.createAccountLink}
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
          label={t.auth.email}
          autoComplete="username"
          required
          maxLength={254}
          autoFocus
        />
        <PasswordField
          id="password"
          name="password"
          label={t.auth.password}
          autoComplete="current-password"
          required
          maxLength={1024}
        />
        <SubmitButton busy={busy}>{busy ? t.auth.signingIn : t.auth.signIn}</SubmitButton>
      </form>

      <div className="mt-6 rounded-lg bg-subtle p-4">
        <p className="text-sm font-medium text-fg">{t.auth.guestTitle}</p>
        <p className="mt-1 text-sm text-fg-subtle">{t.auth.guestBody}</p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void onGuest()}
          className="focus-ring mt-3 inline-flex h-8 items-center rounded-md border border-line-strong bg-surface px-3 text-sm font-medium text-fg hover:bg-subtle disabled:opacity-50"
        >
          {t.auth.continueAsGuest}
        </button>
      </div>
    </AuthShell>
  );
}
