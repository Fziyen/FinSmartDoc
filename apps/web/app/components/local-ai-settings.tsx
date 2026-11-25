'use client';

import {
  getLocalProvider,
  localProviders,
  localUrlProblem,
  LocalAiError,
  type LocalAiSettings,
  type LocalProviderId,
  type LocalUrlProblem,
} from '@finsmartdoc/local-ai';
import { CircleAlert, Loader2, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { providerHint, type Messages } from '../../lib/i18n';
import { useI18n } from './i18n';

type Status =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'ok'; models: string[] }
  | { kind: 'error'; message: string; hint: string | null; unreachable: boolean };

const URL_MESSAGE: Record<LocalUrlProblem, (t: Messages) => string> = {
  invalid: (t) => t.localAi.urlInvalid,
  protocol: (t) => t.localAi.urlProtocol,
  not_local: (t) => t.localAi.urlNotLocal,
};

interface Props {
  settings: LocalAiSettings;
  onChange: (settings: LocalAiSettings) => void;
}

const inputClass =
  'focus-ring w-full rounded-md border border-line-strong bg-surface px-2 py-1 text-xs text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none';

/**
 * Where local answers are generated: a server on the user's own computer. The browser
 * talks to it directly; FinSmartDoc's server never sees its address.
 */
export function LocalAiSettingsPanel({ settings, onChange }: Props) {
  const provider = getLocalProvider(settings.providerId);
  const current = settings.byProvider[provider.id];
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const { t } = useI18n();
  const problem = localUrlProblem(current.baseUrl);
  const urlProblem = problem ? URL_MESSAGE[problem](t) : null;
  const hint = providerHint(t, provider.id, window.location.origin);

  const update = (patch: Partial<typeof current>) => {
    onChange({
      ...settings,
      byProvider: { ...settings.byProvider, [provider.id]: { ...current, ...patch } },
    });
  };

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      if (localUrlProblem(current.baseUrl)) return;
      setStatus({ kind: 'checking' });
      try {
        const models = await provider.listModels(current, signal);
        setStatus({ kind: 'ok', models });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setStatus({
          kind: 'error',
          message: err instanceof Error ? err.message : String(err),
          hint: err instanceof LocalAiError ? (err.hint ?? null) : null,
          unreachable: err instanceof LocalAiError && err.code === 'unreachable',
        });
      }
    },
    [provider, current],
  );

  // Re-check when the provider or URL changes (debounced while typing).
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => void refresh(ctrl.signal), 400);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [provider.id, current.baseUrl]);

  // Pick the first available model when none (or a missing one) is selected.
  useEffect(() => {
    if (status.kind !== 'ok' || status.models.length === 0) return;
    if (!status.models.includes(current.model)) update({ model: status.models[0] ?? '' });
  }, [status]);

  const models = status.kind === 'ok' ? status.models : [];

  return (
    <div className="space-y-2.5 rounded-md border border-line bg-subtle/50 p-3">
      <div className="grid grid-cols-[5.5rem_1fr] items-center gap-x-2 gap-y-2">
        <label htmlFor="local-provider" className="text-xs text-fg-subtle">
          {t.localAi.provider}
        </label>
        <select
          id="local-provider"
          value={provider.id}
          onChange={(e) => {
            onChange({ ...settings, providerId: e.target.value as LocalProviderId });
          }}
          className={inputClass}
        >
          {localProviders.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>

        <label htmlFor="local-url" className="text-xs text-fg-subtle">
          {t.localAi.serverUrl}
        </label>
        <div className="flex gap-1.5">
          <input
            id="local-url"
            value={current.baseUrl}
            spellCheck={false}
            onChange={(e) => {
              update({ baseUrl: e.target.value.trim() });
            }}
            className={inputClass}
          />
          {current.baseUrl !== provider.defaultBaseUrl && (
            <button
              type="button"
              onClick={() => {
                update({ baseUrl: provider.defaultBaseUrl });
              }}
              className="focus-ring shrink-0 rounded-md px-2 text-xs text-fg-subtle hover:text-fg hover:underline"
            >
              {t.localAi.reset}
            </button>
          )}
        </div>

        <label htmlFor="local-model" className="text-xs text-fg-subtle">
          {t.localAi.model}
        </label>
        <div className="flex gap-1.5">
          {models.length > 0 ? (
            <select
              id="local-model"
              value={current.model}
              onChange={(e) => {
                update({ model: e.target.value });
              }}
              className={inputClass}
            >
              {models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          ) : (
            <input
              id="local-model"
              value={current.model}
              placeholder={t.localAi.modelName}
              spellCheck={false}
              onChange={(e) => {
                update({ model: e.target.value.trim() });
              }}
              className={inputClass}
            />
          )}
          <button
            type="button"
            aria-label={t.localAi.refresh}
            title={t.localAi.refresh}
            onClick={() => void refresh()}
            className="focus-ring flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-fg-subtle hover:bg-subtle hover:text-fg"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${status.kind === 'checking' ? 'animate-spin' : ''}`}
            />
          </button>
        </div>
      </div>

      <div className="text-xs leading-relaxed" role="status">
        {urlProblem ? (
          <p className="flex items-start gap-1.5 text-warn">
            <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {urlProblem}
          </p>
        ) : status.kind === 'checking' ? (
          <p className="flex items-center gap-1.5 text-fg-subtle">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t.localAi.connecting(provider.label)}
          </p>
        ) : status.kind === 'ok' ? (
          <p className="text-ok">
            {t.localAi.connected(status.models.length)}
            {status.models.length === 0 && t.localAi.loadOne}
          </p>
        ) : status.kind === 'error' ? (
          <div className="space-y-1">
            <p className="flex items-start gap-1.5 text-danger">
              <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {status.unreachable
                ? t.localAi.unreachable(
                    URL.canParse(current.baseUrl)
                      ? new URL(current.baseUrl).origin
                      : current.baseUrl,
                  )
                : status.message}
            </p>
            <p className="text-fg-subtle">{status.unreachable ? hint : (status.hint ?? hint)}</p>
          </div>
        ) : (
          <p className="text-fg-subtle">{hint}</p>
        )}
      </div>
      <p className="text-xs text-fg-subtle">{t.localAi.privacy}</p>
    </div>
  );
}
