'use client';

import {
  checkLocalUrl,
  getLocalProvider,
  localProviders,
  LocalAiError,
  type LocalAiSettings,
  type LocalProviderId,
} from '@finsmartdoc/local-ai';
import { CheckCircle2, CircleAlert, Loader2, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

type Status =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'ok'; models: string[] }
  | { kind: 'error'; message: string; hint: string | null };

interface Props {
  settings: LocalAiSettings;
  onChange: (settings: LocalAiSettings) => void;
}

const inputClass =
  'w-full rounded-md border border-line-strong bg-ink-950/70 px-2.5 py-1.5 text-xs text-slate-100 focus:border-accent/60 focus:outline-none focus:ring-2 focus:ring-accent/25';

/**
 * Where local answers are generated: a server on the user's own computer. The browser
 * talks to it directly; FinSmartDoc's server never sees its address.
 */
export function LocalAiSettingsPanel({ settings, onChange }: Props) {
  const provider = getLocalProvider(settings.providerId);
  const current = settings.byProvider[provider.id];
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const urlProblem = checkLocalUrl(current.baseUrl);

  const update = (patch: Partial<typeof current>) => {
    onChange({
      ...settings,
      byProvider: { ...settings.byProvider, [provider.id]: { ...current, ...patch } },
    });
  };

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      if (checkLocalUrl(current.baseUrl)) return;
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
        });
      }
    },
    [provider, current],
  );

  // Re-check when the provider or URL changes (debounced while typing).
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(() => void refresh(ctrl.signal), 400);
    return () => {
      clearTimeout(t);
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
    <div className="space-y-2.5 rounded-lg border border-line bg-ink-950/50 p-3">
      <div className="grid grid-cols-[5.5rem,1fr] items-center gap-x-2 gap-y-2">
        <label htmlFor="local-provider" className="text-[11px] font-medium text-slate-400">
          Provider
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

        <label htmlFor="local-url" className="text-[11px] font-medium text-slate-400">
          Server URL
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
              className="shrink-0 rounded-md px-2 text-[11px] text-slate-400 hover:bg-ink-700 hover:text-white"
            >
              Reset
            </button>
          )}
        </div>

        <label htmlFor="local-model" className="text-[11px] font-medium text-slate-400">
          Model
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
              placeholder="Model name"
              spellCheck={false}
              onChange={(e) => {
                update({ model: e.target.value.trim() });
              }}
              className={inputClass}
            />
          )}
          <button
            type="button"
            aria-label="Refresh model list"
            title="Refresh model list"
            onClick={() => void refresh()}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-ink-700 hover:text-white"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${status.kind === 'checking' ? 'animate-spin' : ''}`}
            />
          </button>
        </div>
      </div>

      <div className="text-[11px] leading-relaxed" role="status">
        {urlProblem ? (
          <p className="flex items-start gap-1.5 text-amber-300">
            <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {urlProblem}
          </p>
        ) : status.kind === 'checking' ? (
          <p className="flex items-center gap-1.5 text-slate-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Connecting to {provider.label}…
          </p>
        ) : status.kind === 'ok' ? (
          <p className="flex items-center gap-1.5 text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Connected · {status.models.length} model{status.models.length === 1 ? '' : 's'}{' '}
            available
            {status.models.length === 0 && ' (load or pull one first)'}
          </p>
        ) : status.kind === 'error' ? (
          <div className="space-y-1">
            <p className="flex items-start gap-1.5 text-red-300">
              <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {status.message}
            </p>
            <p className="text-slate-500">{status.hint ?? provider.hint}</p>
          </div>
        ) : (
          <p className="text-slate-500">{provider.hint}</p>
        )}
      </div>
      <p className="text-[11px] text-slate-500">
        Runs on your computer: your browser sends the question and the matching excerpts straight to
        this server. No daily limit.
      </p>
    </div>
  );
}
