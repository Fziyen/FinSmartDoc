'use client';

import Link from 'next/link';
import { useState, type SyntheticEvent } from 'react';
import { ApiError, signUp } from '../../lib/api';
import { APP_HOME } from '../../lib/auth-redirect';
import { errorMessage } from '../../lib/i18n';
import { useI18n } from '../components/i18n';
import {
  AuthShell,
  Field,
  FormError,
  PasswordField,
  SubmitButton,
  field,
} from '../components/auth-shell';

const MIN = 12;

export default function SignUpPage() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { t } = useI18n();
  const length = Array.from(password.normalize('NFKC')).length;

  async function onSubmit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (field(form, 'password') !== field(form, 'confirm')) {
      setError(t.auth.passwordsDiffer);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signUp({
        displayName: field(form, 'displayName'),
        email: field(form, 'email'),
        password: field(form, 'password'),
      });
      window.location.replace(APP_HOME);
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'rate_limited'
          ? t.auth.tooManySignups
          : err instanceof ApiError && err.code === 'validation_error'
            ? t.auth.checkForm
            : errorMessage(t, err),
      );
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title={t.auth.signUpTitle}
      subtitle={t.auth.signUpSubtitle}
      footer={
        <>
          {t.auth.haveAccount}{' '}
          <Link href="/login" className="font-medium text-accent hover:underline">
            {t.auth.signIn}
          </Link>
        </>
      }
    >
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        <FormError message={error} />
        <Field
          id="displayName"
          name="displayName"
          label={t.auth.name}
          autoComplete="name"
          required
          maxLength={80}
          autoFocus
        />
        <Field
          id="email"
          name="email"
          type="email"
          label={t.auth.email}
          autoComplete="email"
          required
          maxLength={254}
        />
        <PasswordField
          id="password"
          name="password"
          label={t.auth.password}
          autoComplete="new-password"
          required
          minLength={MIN}
          maxLength={128}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
          }}
          hint={
            <span className={length >= MIN ? 'text-ok' : undefined}>
              {t.auth.passwordHint(length, MIN)}
            </span>
          }
        />
        <PasswordField
          id="confirm"
          name="confirm"
          label={t.auth.confirmPassword}
          autoComplete="new-password"
          required
          maxLength={128}
        />
        <SubmitButton busy={busy}>
          {busy ? t.auth.creatingAccount : t.auth.createAccount}
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
