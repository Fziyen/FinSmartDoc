'use client';

import { Check, Copy, Download } from 'lucide-react';
import { useCallback, useEffect, useState, type SyntheticEvent } from 'react';
import {
  disableMfa,
  enableMfa,
  getMfaStatus,
  regenerateRecoveryCodes,
  startMfaSetup,
  type MfaStatus,
} from '../../lib/api';
import type { AuthUser } from '../../lib/types';
import { Field, FormError, PasswordField, field } from './auth-shell';
import { Button, Panel, PanelHeader } from './ui';

type Mode =
  | { kind: 'idle' }
  | { kind: 'confirm-password' }
  | { kind: 'scan'; secret: string; qrDataUrl: string }
  | { kind: 'codes'; codes: string[] }
  | { kind: 'disable' }
  | { kind: 'regenerate' };

interface Props {
  user: AuthUser | null;
  isGuest: boolean;
  onLogoutEverywhere: () => void;
  notify: (tone: 'success' | 'error', message: string) => void;
}

export function SecurityView({ user, isGuest, onLogoutEverywhere, notify }: Props) {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setStatus(await getMfaStatus());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    if (!isGuest) void load();
  }, [isGuest, load]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const onPassword = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const password = field(new FormData(e.currentTarget), 'password');
    void run(async () => {
      const setup = await startMfaSetup(password);
      setMode({ kind: 'scan', secret: setup.secret, qrDataUrl: setup.qrDataUrl });
    });
  };

  const onEnable = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = field(new FormData(e.currentTarget), 'code').replace(/\s/g, '');
    void run(async () => {
      const { recoveryCodes } = await enableMfa(code);
      setMode({ kind: 'codes', codes: recoveryCodes });
      notify('success', 'Two-factor sign-in is on');
      await load();
    });
  };

  const onDisableOrRegenerate = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const password = field(form, 'password');
    const code = field(form, 'code');
    const regenerate = mode.kind === 'regenerate';
    void run(async () => {
      if (regenerate) {
        const { recoveryCodes } = await regenerateRecoveryCodes(password, code);
        setMode({ kind: 'codes', codes: recoveryCodes });
        notify('success', 'New recovery codes created; the old ones no longer work');
      } else {
        await disableMfa(password, code);
        setMode({ kind: 'idle' });
        notify('success', 'Two-factor sign-in is off');
      }
      await load();
    });
  };

  const cancel = () => {
    setMode({ kind: 'idle' });
    setError(null);
  };

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm text-fg-muted">
          {isGuest
            ? 'You are using a temporary guest account.'
            : `Signed in as ${user?.email ?? '…'}.`}
        </p>
      </div>

      <Panel>
        <PanelHeader
          title="Two-factor sign-in (2FA)"
          subtitle="A code from an authenticator app, in addition to your password."
          actions={
            status?.enabled ? (
              <span className="text-xs font-medium text-ok">On</span>
            ) : status ? (
              <span className="text-xs font-medium text-fg-subtle">Off</span>
            ) : null
          }
        />
        <div className="space-y-4 border-t border-line px-4 py-4">
          <FormError message={error} />

          {isGuest ? (
            <p className="text-sm text-fg-subtle">
              Create an account to turn on two-factor sign-in. Guest accounts are deleted after 24
              hours.
            </p>
          ) : status && !status.available ? (
            <p className="text-sm text-fg-subtle">
              2FA is not configured on this server. An administrator needs to set
              AUTH_ENCRYPTION_KEY.
            </p>
          ) : mode.kind === 'confirm-password' ? (
            <form onSubmit={onPassword} className="max-w-sm space-y-3">
              <PasswordField
                id="mfa-password"
                name="password"
                label="Confirm your password"
                autoComplete="current-password"
                required
                autoFocus
              />
              <div className="flex gap-2">
                <Button type="submit" variant="primary" disabled={busy}>
                  Continue
                </Button>
                <Button onClick={cancel}>Cancel</Button>
              </div>
            </form>
          ) : mode.kind === 'scan' ? (
            <div className="grid gap-5 sm:grid-cols-[auto,1fr]">
              <img
                src={mode.qrDataUrl}
                alt="QR code for your authenticator app"
                className="h-44 w-44 rounded-md border border-line bg-white p-2"
              />
              <form onSubmit={onEnable} className="max-w-sm space-y-3">
                <ol className="list-decimal space-y-1 pl-4 text-sm text-fg-muted">
                  <li>Scan the QR code with an authenticator app.</li>
                  <li>Enter the 6-digit code it shows.</li>
                </ol>
                <p className="text-xs text-fg-subtle">
                  Can&apos;t scan? Enter this key manually:
                  <code className="mt-1 block break-all rounded border border-line bg-subtle px-2 py-1 font-mono text-xs text-fg">
                    {mode.secret.replace(/(.{4})/g, '$1 ').trim()}
                  </code>
                </p>
                <Field
                  id="mfa-code"
                  name="code"
                  label="Code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{3}\s?\d{3}"
                  maxLength={7}
                  required
                  autoFocus
                  className="tracking-widest"
                />
                <div className="flex gap-2">
                  <Button type="submit" variant="primary" disabled={busy}>
                    Turn on
                  </Button>
                  <Button onClick={cancel}>Cancel</Button>
                </div>
              </form>
            </div>
          ) : mode.kind === 'codes' ? (
            <RecoveryCodes codes={mode.codes} email={user?.email ?? ''} onDone={cancel} />
          ) : mode.kind === 'disable' || mode.kind === 'regenerate' ? (
            <form onSubmit={onDisableOrRegenerate} className="max-w-sm space-y-3">
              <p className="text-sm text-fg-muted">
                {mode.kind === 'disable'
                  ? 'Turning 2FA off makes your account protected by the password alone.'
                  : 'New codes replace all existing ones.'}
              </p>
              <PasswordField
                id="mfa-password"
                name="password"
                label="Password"
                autoComplete="current-password"
                required
                autoFocus
              />
              <Field
                id="mfa-code"
                name="code"
                label="Authenticator code or recovery code"
                autoComplete="one-time-code"
                required
                maxLength={32}
              />
              <div className="flex gap-2">
                <Button
                  type="submit"
                  variant={mode.kind === 'disable' ? 'danger' : 'primary'}
                  disabled={busy}
                >
                  {mode.kind === 'disable' ? 'Turn off 2FA' : 'Create new codes'}
                </Button>
                <Button onClick={cancel}>Cancel</Button>
              </div>
            </form>
          ) : status?.enabled ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-fg-muted">
                {status.recoveryCodesRemaining} of 10 recovery codes left.
              </p>
              <div className="flex gap-2">
                <Button
                  onClick={() => {
                    setMode({ kind: 'regenerate' });
                  }}
                >
                  New recovery codes
                </Button>
                <Button
                  variant="ghost"
                  className="hover:text-danger"
                  onClick={() => {
                    setMode({ kind: 'disable' });
                  }}
                >
                  Turn off
                </Button>
              </div>
            </div>
          ) : status ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-fg-muted">
                Protect your account even if your password leaks.
              </p>
              <Button
                variant="primary"
                onClick={() => {
                  setMode({ kind: 'confirm-password' });
                }}
              >
                Turn on 2FA
              </Button>
            </div>
          ) : null}
        </div>
      </Panel>

      <Panel>
        <PanelHeader
          title="Sessions"
          subtitle="Sessions end after 12 idle hours, and always 7 days after sign-in."
          actions={<Button onClick={onLogoutEverywhere}>Sign out everywhere</Button>}
        />
      </Panel>
    </div>
  );
}

function RecoveryCodes({
  codes,
  email,
  onDone,
}: {
  codes: string[];
  email: string;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const text = `FinSmartDoc recovery codes for ${email}\nEach code works once.\n\n${codes.join('\n')}\n`;

  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'finsmartdoc-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <p className="rounded-md border border-warn/30 bg-warn-soft px-3 py-2 text-sm text-warn">
        Save these recovery codes somewhere safe. They are shown only once, and each one lets you
        sign in if you lose your phone.
      </p>
      <ul className="grid max-w-md grid-cols-2 gap-2 rounded-md border border-line bg-subtle p-4 font-mono text-sm text-fg">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => {
            void navigator.clipboard.writeText(codes.join('\n')).then(() => {
              setCopied(true);
            });
          }}
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button onClick={download}>
          <Download className="h-4 w-4" /> Download
        </Button>
        <Button variant="primary" onClick={onDone}>
          I saved them
        </Button>
      </div>
    </div>
  );
}
