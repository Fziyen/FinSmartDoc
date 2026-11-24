'use client';

import { Check, Circle } from 'lucide-react';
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
      subtitle="Your documents are private to you unless you share them."
      footer={
        <>
          Already have an account?{' '}
          <Link href="/login" className="font-medium text-accent hover:text-cyan-300">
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
            <span
              className={`flex items-center gap-1.5 ${length >= MIN ? 'text-emerald-400' : ''}`}
            >
              {length >= MIN ? <Check className="h-3.5 w-3.5" /> : <Circle className="h-3 w-3" />}
              At least {MIN} characters ({length}/{MIN}). A passphrase of a few words works well.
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
