'use client';

import {
  getLocalProvider,
  LocalAiError,
  parseLocalAiSettings,
  type LocalAiSettings,
  type LocalProviderId,
} from '@finsmartdoc/local-ai';
import { RotateCcw, Settings2, Square, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import {
  ApiError,
  askCloud,
  completeLocal,
  failLocal,
  listModels,
  prepareLocal,
} from '../../lib/api';
import { LocalAiSettingsPanel } from './local-ai-settings';
import { formatTime } from '../../lib/format';
import { parseAnswer } from '../../lib/highlight';
import { citationLocation, errorMessage, providerHint, type Messages } from '../../lib/i18n';
import type { Citation, ModelOption, ModelTier, QueryResult } from '../../lib/types';
import { useI18n } from './i18n';
import { IconButton } from './ui';

type Turn =
  | { id: number; role: 'user'; text: string; at: Date }
  | { id: number; role: 'assistant'; result: QueryResult; at: Date }
  | { id: number; role: 'error'; text: string; at: Date };

interface Props {
  scopeCount: number;
  documentIds: string[];
  activeCitation: Citation | null;
  onCite: (citation: Citation) => void;
  onClose: () => void;
}

const MODEL_KEY = 'finsmartdoc.model';
const LOCAL_AI_KEY = 'finsmartdoc.localai.v1';

function readLocalSettings(): LocalAiSettings {
  try {
    return parseLocalAiSettings(localStorage.getItem(LOCAL_AI_KEY));
  } catch {
    return parseLocalAiSettings(null);
  }
}

class LocalRunError extends Error {}

/** A local-model failure in the interface language, with the fix when one is known. */
function localErrorText(
  t: Messages,
  err: unknown,
  providerId: LocalProviderId,
  baseUrl: string,
  fallback: string,
): string {
  if (err instanceof LocalAiError && err.code === 'unreachable') {
    const origin = URL.canParse(baseUrl) ? new URL(baseUrl).origin : baseUrl;
    return `${t.localAi.unreachable(origin)} ${providerHint(t, providerId, window.location.origin)}`;
  }
  if (err instanceof Error && 'hint' in err && typeof err.hint === 'string')
    return `${fallback} ${err.hint}`;
  return fallback;
}

function readTier(): ModelTier {
  try {
    return localStorage.getItem(MODEL_KEY) === 'cloud' ? 'cloud' : 'local';
  } catch {
    return 'local';
  }
}

/** Whether the cloud option can be used right now, and why not. */
function cloudState(t: Messages, m: ModelOption | undefined): { usable: boolean; note: string } {
  if (!m?.available) return { usable: false, note: t.chat.cloudNotConfigured };
  const q = m.quota;
  if (!q) return { usable: true, note: '' };
  if (q.blockedBy === 'global' || q.blockedBy === 'tokens')
    return { usable: false, note: t.chat.cloudBudgetUsed };
  if (q.blockedBy === 'ip') return { usable: false, note: t.chat.cloudNetworkLimit };
  if (q.remaining <= 0) return { usable: false, note: t.chat.cloudNoneLeft };
  return { usable: true, note: t.chat.cloudLeft(q.remaining, q.limit) };
}

/**
 * Chat-style Q&A. Each question is answered independently by POST /query
 * (conversation memory is roadmap phase 5); the thread lives in this tab only.
 */
export function ChatPanel({ scopeCount, documentIds, activeCitation, onCite, onClose }: Props) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [tier, setTier] = useState<ModelTier>('local');
  const [localSettings, setLocalSettings] = useState<LocalAiSettings>(() =>
    parseLocalAiSettings(null),
  );
  const [showSettings, setShowSettings] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const nextId = useRef(0);
  const { t, locale } = useI18n();
  const timeOf = (d: Date) => formatTime(d, locale);

  const localProvider = getLocalProvider(localSettings.providerId);
  const localModel = localSettings.byProvider[localProvider.id].model;

  function saveLocalSettings(next: LocalAiSettings) {
    setLocalSettings(next);
    try {
      localStorage.setItem(LOCAL_AI_KEY, JSON.stringify(next));
    } catch {
      // Not persisted in private mode; still applies to this visit.
    }
  }

  /** Local tier: server retrieves → user's model answers here → server validates. */
  async function askLocal(q: string): Promise<QueryResult> {
    const settings = localSettings.byProvider[localProvider.id];
    if (!settings.model) {
      setShowSettings(true);
      throw new LocalRunError(t.chat.chooseModelFirst);
    }
    setProgress(t.chat.progressSearching);
    const prepared = await prepareLocal({
      question: q,
      documentIds,
      provider: localProvider.id,
      model: settings.model,
    });
    if (prepared.status === 'answered') return prepared.result;

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let tokens = 0;
    setProgress(t.chat.progressGenerating(localProvider.label, settings.model));
    const started = performance.now();
    let out;
    try {
      out = await localProvider.complete(settings, {
        messages: prepared.messages,
        jsonSchema: prepared.jsonSchema,
        signal: ctrl.signal,
        onToken: () => {
          tokens++;
          if (tokens % 8 === 0) {
            setProgress(t.chat.progressTokens(localProvider.label, settings.model, tokens));
          }
        },
      });
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === 'AbortError';
      const message = aborted ? 'Stopped' : err instanceof Error ? err.message : String(err);
      void failLocal(prepared.queryId, { error: message, model: settings.model }).catch(
        () => undefined,
      );
      if (aborted) throw new LocalRunError(t.chat.stopped);
      throw new LocalRunError(localErrorText(t, err, localProvider.id, settings.baseUrl, message));
    } finally {
      abortRef.current = null;
    }
    setProgress(t.chat.progressChecking);
    return completeLocal(prepared.queryId, {
      output: out.content,
      model: settings.model,
      generateMs: Math.round(performance.now() - started),
      usage: out.usage,
    });
  }

  const refreshModels = useCallback(async () => {
    try {
      setModels((await listModels()).models);
    } catch {
      // The picker falls back to the local model; questions still work.
    }
  }, []);

  useEffect(() => {
    setTier(readTier());
    setLocalSettings(readLocalSettings());
    void refreshModels();
  }, [refreshModels]);

  const cloud = models.find((m) => m.tier === 'cloud');
  const cloudInfo = cloudState(t, cloud);
  // Never send to a tier that cannot answer; fall back to local silently.
  const effectiveTier: ModelTier = tier === 'cloud' && cloudInfo.usable ? 'cloud' : 'local';

  function chooseTier(next: ModelTier) {
    setTier(next);
    try {
      localStorage.setItem(MODEL_KEY, next);
    } catch {
      // Not persisted in private mode; still applies to this visit.
    }
  }
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns, loading]);

  async function submit(e?: SyntheticEvent<HTMLFormElement>) {
    e?.preventDefault();
    const q = question.trim();
    if (!q || loading) return;
    setQuestion('');
    setTurns((list) => [...list, { id: nextId.current++, role: 'user', text: q, at: new Date() }]);
    setLoading(true);
    try {
      const result = effectiveTier === 'cloud' ? await askCloud(q, documentIds) : await askLocal(q);
      setTurns((list) => [
        ...list,
        { id: nextId.current++, role: 'assistant', result, at: new Date() },
      ]);
      if (result.quota) {
        const quota = result.quota;
        setModels((ms) => ms.map((m) => (m.tier === 'cloud' ? { ...m, quota } : m)));
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'quota_exceeded') void refreshModels();
      if (err instanceof LocalRunError) {
        setTurns((list) => [
          ...list,
          { id: nextId.current++, role: 'error', text: err.message, at: new Date() },
        ]);
        return;
      }
      const text =
        err instanceof ApiError && err.code === 'refused' ? t.chat.refused : errorMessage(t, err);
      setTurns((list) => [...list, { id: nextId.current++, role: 'error', text, at: new Date() }]);
    } finally {
      setLoading(false);
      setProgress(null);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line pl-4 pr-2">
        <div className="min-w-0">
          <h2 id="chat-heading" className="text-sm font-medium text-fg">
            {t.chat.title}
          </h2>
        </div>
        <div className="flex items-center">
          <IconButton
            aria-label={t.chat.clear}
            disabled={turns.length === 0 || loading}
            onClick={() => {
              setTurns([]);
            }}
          >
            <RotateCcw className="h-4 w-4" />
          </IconButton>
          <IconButton aria-label={t.nav.closeQuestionsPanel} onClick={onClose}>
            <X className="h-4 w-4" />
          </IconButton>
        </div>
      </header>
      <p className="shrink-0 border-b border-line bg-subtle/50 px-4 py-1.5 text-xs text-fg-subtle">
        {scopeCount ? t.chat.searchingTicked(scopeCount) : t.chat.searchingAll}
      </p>

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-5" aria-live="polite">
        {turns.length === 0 && !loading && (
          <div className="text-sm">
            <p className="text-fg-muted">{t.chat.intro}</p>
            <p className="mt-4 text-xs text-fg-subtle">{t.chat.forExample}</p>
            <ul className="mt-1.5 space-y-1">
              {t.chat.examples.map((ex) => (
                <li key={ex}>
                  <button
                    type="button"
                    onClick={() => {
                      setQuestion(ex);
                    }}
                    className="focus-ring rounded text-left text-accent hover:underline"
                  >
                    {ex}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {turns.map((turn) =>
          turn.role === 'user' ? (
            <div key={turn.id} className="ml-6 rounded-lg bg-accent-soft px-3 py-2">
              <p className="mb-0.5 text-xs text-fg-subtle">
                {t.chat.you} <span className="text-fg-faint">{timeOf(turn.at)}</span>
              </p>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg">{turn.text}</p>
            </div>
          ) : turn.role === 'error' ? (
            <div
              key={turn.id}
              role="alert"
              className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger"
            >
              {turn.text}
            </div>
          ) : (
            <AssistantTurn
              key={turn.id}
              result={turn.result}
              at={timeOf(turn.at)}
              activeCitation={activeCitation}
              onCite={onCite}
            />
          ),
        )}

        {loading && (
          <div className="flex items-center gap-3 text-xs text-fg-subtle">
            <span className="h-3 w-3 animate-spin rounded-full border-[1.5px] border-line-strong border-t-fg-subtle" />
            <span>{progress ?? t.common.working}</span>
            {abortRef.current && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="focus-ring ml-auto flex items-center gap-1 rounded border border-line-strong px-2 py-0.5 text-fg-muted hover:text-fg"
              >
                <Square className="h-2.5 w-2.5" /> {t.chat.stop}
              </button>
            )}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={(e) => void submit(e)} className="shrink-0 border-t border-line p-3">
        <fieldset className="mb-2.5">
          <legend className="sr-only">{t.chat.modelLegend}</legend>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-fg-subtle">{t.chat.answerWith}</span>
            <div className="inline-flex rounded-md border border-line-strong p-0.5">
              <TierOption
                label={t.chat.localModel}
                selected={effectiveTier === 'local'}
                disabled={false}
                onSelect={() => {
                  chooseTier('local');
                }}
              />
              <TierOption
                label={t.chat.cloud}
                title={cloudInfo.usable ? cloudInfo.note : `${t.chat.cloud}: ${cloudInfo.note}`}
                selected={effectiveTier === 'cloud'}
                disabled={!cloudInfo.usable}
                onSelect={() => {
                  chooseTier('cloud');
                }}
              />
            </div>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-fg-subtle">
            <span className="min-w-0 truncate">
              {effectiveTier === 'cloud'
                ? `${cloud?.available ? cloud.name : t.chat.cloudModel}${cloudInfo.note ? `, ${cloudInfo.note.toLowerCase()}` : ''}`
                : localModel
                  ? t.chat.localStatus(localProvider.label, localModel)
                  : t.chat.chooseModelFor(localProvider.label)}
            </span>
            <button
              type="button"
              aria-expanded={showSettings}
              aria-controls="local-ai-settings"
              onClick={() => {
                setShowSettings(!showSettings);
              }}
              className="focus-ring flex shrink-0 items-center gap-1 rounded text-fg-muted hover:text-fg"
            >
              <Settings2 className="h-3.5 w-3.5" />
              {showSettings ? t.chat.closeSettings : t.chat.settings}
            </button>
          </div>
          {showSettings && (
            <div id="local-ai-settings" className="mt-2">
              <LocalAiSettingsPanel settings={localSettings} onChange={saveLocalSettings} />
            </div>
          )}
        </fieldset>
        <label htmlFor="chat-input" className="sr-only">
          {t.chat.questionLabel}
        </label>
        <div className="flex items-end gap-2 rounded-md border border-line-strong bg-surface p-1.5 focus-within:border-accent">
          <textarea
            id="chat-input"
            rows={2}
            value={question}
            maxLength={2000}
            onChange={(e) => {
              setQuestion(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void submit();
              }
            }}
            placeholder={t.chat.placeholder}
            className="max-h-32 min-h-9 flex-1 resize-none bg-transparent px-1.5 py-1 text-sm text-fg placeholder:text-fg-faint focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="focus-ring h-8 shrink-0 rounded-md bg-accent px-3 text-sm font-medium text-on-accent hover:bg-accent-hover disabled:opacity-40"
          >
            {t.chat.ask}
          </button>
        </div>
        <p className="mt-1.5 text-[11px] text-fg-faint">{t.chat.keyHint}</p>
      </form>
    </div>
  );
}

function TierOption({
  label,
  title,
  selected,
  disabled,
  onSelect,
}: {
  label: string;
  title?: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <label
      title={title}
      className={`cursor-pointer rounded-[3px] px-2 py-0.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${selected ? 'bg-subtle font-medium text-fg' : 'text-fg-subtle hover:text-fg'} ${disabled ? 'cursor-not-allowed opacity-45 hover:text-fg-subtle' : ''}`}
    >
      <input
        type="radio"
        name="model"
        className="sr-only"
        checked={selected}
        disabled={disabled}
        onChange={onSelect}
      />
      {label}
    </label>
  );
}

function AssistantTurn({
  result,
  at,
  activeCitation,
  onCite,
}: {
  result: QueryResult;
  at: string;
  activeCitation: Citation | null;
  onCite: (c: Citation) => void;
}) {
  const { t } = useI18n();
  const byAlias = new Map(result.citations.map((c) => [c.alias, c]));
  return (
    <div>
      <p className="mb-1 text-xs text-fg-subtle">
        {t.chat.answer} <span className="text-fg-faint">{at}</span>
      </p>
      {!result.found && <p className="mb-1.5 text-xs font-medium text-warn">{t.chat.notFound}</p>}
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg">
        {parseAnswer(result.answer).map((part, i) => {
          if (part.type === 'text') return <span key={i}>{part.text}</span>;
          const c = byAlias.get(part.alias);
          if (!c) return null;
          const n = result.citations.indexOf(c) + 1;
          return (
            <button
              key={i}
              type="button"
              onClick={() => {
                onCite(c);
              }}
              aria-label={t.chat.showSource(n, c.documentTitle, citationLocation(t, c))}
              className="focus-ring mx-px rounded-sm align-super text-[10px] font-semibold text-accent hover:underline"
            >
              {n}
            </button>
          );
        })}
      </p>

      {result.citations.length > 0 && (
        <ol className="mt-3 space-y-0.5 border-l-2 border-line pl-3">
          {result.citations.map((c, i) => {
            const active = activeCitation?.chunkId === c.chunkId;
            return (
              <li key={c.alias}>
                <button
                  type="button"
                  onClick={() => {
                    onCite(c);
                  }}
                  title={c.snippet}
                  className={`focus-ring w-full rounded-sm py-0.5 text-left text-xs hover:text-fg ${active ? 'text-fg' : 'text-fg-muted'}`}
                >
                  <span className="tabular-nums text-fg-subtle">{i + 1}.</span>{' '}
                  <span className={active ? 'font-medium' : ''}>{c.documentTitle}</span>,{' '}
                  <span className="text-accent">{citationLocation(t, c)}</span>
                  {!c.quoteVerified && (
                    <span className="text-warn"> {t.chat.quoteNotVerified}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      )}
      <p className="mt-2 text-[11px] tabular-nums text-fg-faint">
        {result.model.tier === 'cloud'
          ? t.chat.cloud
          : `${t.chat.local}${result.model.provider ? `, ${getLocalProvider(result.model.provider).label}` : ''}`}
        , {result.model.name}, {(result.timings.totalMs / 1000).toFixed(1)} s
      </p>
    </div>
  );
}
