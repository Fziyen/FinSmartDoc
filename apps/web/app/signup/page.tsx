'use client';

import Link from 'next/link';
import { useState, type SyntheticEvent } from 'react';
import { ApiError, signUp } from '../../lib/api';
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
  const length = Array.from(password.normalize('NFKC')).length;

  async function onSubmit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (field(form, 'password') !== field(form, 'confirm')) {
      setError('The passwords do not match.');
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
      window.location.replace('/');
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'rate_limited'
          ? 'Too many sign-ups from this network. Try again later.'
          : err instanceof ApiError && err.code === 'validation_error'
            ? 'Check the form: a valid email and a name of up to 80 characters are required.'
            : err instanceof Error
              ? err.message
              : String(err),
      );
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Your documents stay private to your account."
      footer={
        <>
          Already have an account?{' '}
          <Link href="/login" className="font-medium text-accent hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        <FormError message={error} />
        <Field
          id="displayName"
          name="displayName"
          label="Name"
          autoComplete="name"
          required
          maxLength={80}
          autoFocus
        />
        <Field
          id="email"
          name="email"
          type="email"
          label="Email"
          autoComplete="email"
          required
          maxLength={254}
        />
        <PasswordField
          id="password"
          name="password"
          label="Password"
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
              At least {MIN} characters ({length}/{MIN}). A few unrelated words work well.
            </span>
          }
        />
        <PasswordField
          id="confirm"
          name="confirm"
          label="Confirm password"
          autoComplete="new-password"
          required
          maxLength={128}
        />
        <SubmitButton busy={busy}>{busy ? 'Creating account…' : 'Create account'}</SubmitButton>
      </form>
    </AuthShell>
  );
}
