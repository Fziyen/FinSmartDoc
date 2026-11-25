'use client';

import {
  getLocalProvider,
  parseLocalAiSettings,
  type LocalAiSettings,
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
import { parseAnswer } from '../../lib/highlight';
import type { Citation, ModelOption, ModelTier, QueryResult } from '../../lib/types';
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

const EXAMPLES = [
  'Mikä on tammikuun 2026 laskun eräpäivä?',
  'What is the notice period in the Northwind agreement?',
];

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

function readTier(): ModelTier {
  try {
    return localStorage.getItem(MODEL_KEY) === 'cloud' ? 'cloud' : 'local';
  } catch {
    return 'local';
  }
}

/** Whether the cloud option can be used right now, and why not. */
function cloudState(m: ModelOption | undefined): { usable: boolean; note: string } {
  if (!m?.available) return { usable: false, note: 'Not configured' };
  const q = m.quota;
  if (!q) return { usable: true, note: '' };
  if (q.blockedBy === 'global' || q.blockedBy === 'tokens')
    return { usable: false, note: 'Demo budget used up today' };
  if (q.blockedBy === 'ip') return { usable: false, note: 'Network limit reached today' };
  if (q.remaining <= 0) return { usable: false, note: 'No answers left today' };
  return { usable: true, note: `${String(q.remaining)} of ${String(q.limit)} left today` };
}

const timeOf = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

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
      throw new LocalRunError('Choose a local model first, in Local model settings below.');
    }
    setProgress('Searching your documents…');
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
    setProgress(`Generating with ${localProvider.label} · ${settings.model}…`);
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
            setProgress(
              `Generating with ${localProvider.label} · ${settings.model}… ${String(tokens)} tokens`,
            );
          }
        },
      });
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === 'AbortError';
      const message = aborted ? 'Stopped' : err instanceof Error ? err.message : String(err);
      void failLocal(prepared.queryId, { error: message, model: settings.model }).catch(
        () => undefined,
      );
      if (aborted) throw new LocalRunError('Stopped.');
      throw new LocalRunError(
        err instanceof Error && 'hint' in err && typeof err.hint === 'string'
          ? `${message} ${err.hint}`
          : message,
      );
    } finally {
      abortRef.current = null;
    }
    setProgress('Checking citations…');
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
  const cloudInfo = cloudState(cloud);
  // Never send to a tier that cannot answer; fall back to local silently.
  const effectiveTier: ModelTier = tier === 'cloud' && cloudInfo.usable ? 'cloud' : 'local';

  function chooseTier(t: ModelTier) {
    setTier(t);
    try {
      localStorage.setItem(MODEL_KEY, t);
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
    setTurns((t) => [...t, { id: nextId.current++, role: 'user', text: q, at: new Date() }]);
    setLoading(true);
    try {
      const result = effectiveTier === 'cloud' ? await askCloud(q, documentIds) : await askLocal(q);
      setTurns((t) => [...t, { id: nextId.current++, role: 'assistant', result, at: new Date() }]);
      if (result.quota) {
        const quota = result.quota;
        setModels((ms) => ms.map((m) => (m.tier === 'cloud' ? { ...m, quota } : m)));
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'quota_exceeded') void refreshModels();
      if (err instanceof LocalRunError) {
        setTurns((t) => [
          ...t,
          { id: nextId.current++, role: 'error', text: err.message, at: new Date() },
        ]);
        return;
      }
      const text =
        err instanceof ApiError && err.code === 'refused'
          ? 'The model declined to answer this question.'
          : err instanceof Error
            ? err.message
            : String(err);
      setTurns((t) => [...t, { id: nextId.current++, role: 'error', text, at: new Date() }]);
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
            Questions
          </h2>
        </div>
        <div className="flex items-center">
          <IconButton
            aria-label="Clear conversation"
            disabled={turns.length === 0 || loading}
            onClick={() => {
              setTurns([]);
            }}
          >
            <RotateCcw className="h-4 w-4" />
          </IconButton>
          <IconButton aria-label="Close questions panel" onClick={onClose}>
            <X className="h-4 w-4" />
          </IconButton>
        </div>
      </header>
      <p className="shrink-0 border-b border-line bg-subtle/50 px-4 py-1.5 text-xs text-fg-subtle">
        {scopeCount
          ? `Searching the ${String(scopeCount)} ticked document${scopeCount > 1 ? 's' : ''}`
          : 'Searching all indexed documents'}
      </p>

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-5" aria-live="polite">
        {turns.length === 0 && !loading && (
          <div className="text-sm">
            <p className="text-fg-muted">
              Ask in Finnish or English. Answers cite the page or section they come from, and say so
              plainly when the documents don&apos;t cover the question.
            </p>
            <p className="mt-4 text-xs text-fg-subtle">For example:</p>
            <ul className="mt-1.5 space-y-1">
              {EXAMPLES.map((ex) => (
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

        {turns.map((t) =>
          t.role === 'user' ? (
            <div key={t.id} className="ml-6 rounded-lg bg-accent-soft px-3 py-2">
              <p className="mb-0.5 text-xs text-fg-subtle">
                You <span className="text-fg-faint">{timeOf(t.at)}</span>
              </p>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg">{t.text}</p>
            </div>
          ) : t.role === 'error' ? (
            <div
              key={t.id}
              role="alert"
              className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger"
            >
              {t.text}
            </div>
          ) : (
            <AssistantTurn
              key={t.id}
              result={t.result}
              at={t.at}
              activeCitation={activeCitation}
              onCite={onCite}
            />
          ),
        )}

        {loading && (
          <div className="flex items-center gap-3 text-xs text-fg-subtle">
            <span className="h-3 w-3 animate-spin rounded-full border-[1.5px] border-line-strong border-t-fg-subtle" />
            <span>{progress ?? 'Working…'}</span>
            {abortRef.current && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="focus-ring ml-auto flex items-center gap-1 rounded border border-line-strong px-2 py-0.5 text-fg-muted hover:text-fg"
              >
                <Square className="h-2.5 w-2.5" /> Stop
              </button>
            )}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={(e) => void submit(e)} className="shrink-0 border-t border-line p-3">
        <fieldset className="mb-2.5">
          <legend className="sr-only">Model</legend>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-fg-subtle">Answer with</span>
            <div className="inline-flex rounded-md border border-line-strong p-0.5">
              <TierOption
                label="Local model"
                selected={effectiveTier === 'local'}
                disabled={false}
                onSelect={() => {
                  chooseTier('local');
                }}
              />
              <TierOption
                label="Cloud"
                title={cloudInfo.usable ? cloudInfo.note : `Cloud: ${cloudInfo.note}`}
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
                ? `${cloud?.available ? cloud.name : 'Cloud model'}${cloudInfo.note ? `, ${cloudInfo.note.toLowerCase()}` : ''}`
                : localModel
                  ? `${localProvider.label}, ${localModel}. No daily limit.`
                  : `${localProvider.label}: choose a model`}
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
              {showSettings ? 'Close settings' : 'Local model settings'}
            </button>
          </div>
          {showSettings && (
            <div id="local-ai-settings" className="mt-2">
              <LocalAiSettingsPanel settings={localSettings} onChange={saveLocalSettings} />
            </div>
          )}
        </fieldset>
        <label htmlFor="chat-input" className="sr-only">
          Question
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
            placeholder="Type a question"
            className="max-h-32 min-h-9 flex-1 resize-none bg-transparent px-1.5 py-1 text-sm text-fg placeholder:text-fg-faint focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="focus-ring h-8 shrink-0 rounded-md bg-accent px-3 text-sm font-medium text-on-accent hover:bg-accent-hover disabled:opacity-40"
          >
            Ask
          </button>
        </div>
        <p className="mt-1.5 text-[11px] text-fg-faint">
          Enter to send, Shift+Enter for a new line
        </p>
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
  at: Date;
  activeCitation: Citation | null;
  onCite: (c: Citation) => void;
}) {
  const byAlias = new Map(result.citations.map((c) => [c.alias, c]));
  return (
    <div>
      <p className="mb-1 text-xs text-fg-subtle">
        Answer <span className="text-fg-faint">{timeOf(at)}</span>
      </p>
      {!result.found && (
        <p className="mb-1.5 text-xs font-medium text-warn">Not found in your documents</p>
      )}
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
              aria-label={`Show source ${String(n)}: ${c.documentTitle}, ${c.location}`}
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
                  <span className="text-accent">{c.location}</span>
                  {!c.quoteVerified && <span className="text-warn"> (quote not verified)</span>}
                </button>
              </li>
            );
          })}
        </ol>
      )}
      <p className="mt-2 text-[11px] tabular-nums text-fg-faint">
        {result.model.tier === 'cloud'
          ? 'Cloud'
          : `Local${result.model.provider ? `, ${getLocalProvider(result.model.provider).label}` : ''}`}
        , {result.model.name}, {(result.timings.totalMs / 1000).toFixed(1)} s
      </p>
    </div>
  );
}
