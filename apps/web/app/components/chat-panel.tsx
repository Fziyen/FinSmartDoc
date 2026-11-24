'use client';

import {
  getLocalProvider,
  parseLocalAiSettings,
  type LocalAiSettings,
} from '@finsmartdoc/local-ai';
import {
  Cloud,
  Cpu,
  FileSearch,
  RotateCcw,
  SendHorizontal,
  Settings2,
  Square,
  X,
} from 'lucide-react';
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
      throw new LocalRunError('Choose a local model first (Local AI settings below).');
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
    <div className="flex h-full min-h-0 flex-col bg-ink-900">
      <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-line px-5">
        <div className="min-w-0">
          <h2 id="chat-heading" className="text-[15px] font-semibold text-slate-100">
            Document Intelligence
          </h2>
          <p className="truncate text-xs text-slate-500">
            {scopeCount
              ? `Searching ${scopeCount} selected document${scopeCount > 1 ? 's' : ''}`
              : 'Searching all indexed documents'}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <IconButton
            aria-label="Clear conversation"
            disabled={turns.length === 0 || loading}
            onClick={() => {
              setTurns([]);
            }}
          >
            <RotateCcw className="h-4 w-4" />
          </IconButton>
          <IconButton aria-label="Close Document Intelligence" onClick={onClose}>
            <X className="h-4 w-4" />
          </IconButton>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5" aria-live="polite">
        {turns.length === 0 && !loading && (
          <div className="flex flex-col items-center gap-3 px-4 pt-10 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-white shadow-[0_0_24px_-4px_rgba(34,211,238,0.6)]">
              <FileSearch className="h-5 w-5" />
            </span>
            <p className="text-sm font-medium text-slate-200">Ask anything about your documents</p>
            <p className="text-xs leading-relaxed text-slate-500">
              Finnish or English. Every answer cites the page or section it comes from, and says so
              when the documents don&apos;t contain the answer.
            </p>
            <div className="mt-2 flex w-full flex-col gap-2">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => {
                    setQuestion(ex);
                  }}
                  className="rounded-lg border border-line bg-ink-850 px-3 py-2 text-left text-xs text-slate-300 hover:border-accent/40 hover:text-white"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((t) =>
          t.role === 'user' ? (
            <div key={t.id} className="flex flex-col items-end">
              <div className="max-w-[88%] rounded-xl border border-accent/40 bg-gradient-to-br from-cyan-500/10 to-blue-600/10 px-4 py-3 text-sm leading-relaxed text-slate-100 shadow-[0_0_20px_-10px_rgba(34,211,238,0.8)]">
                {t.text}
              </div>
              <span className="mt-1 text-[11px] text-slate-500">{timeOf(t.at)}</span>
            </div>
          ) : t.role === 'error' ? (
            <div
              key={t.id}
              role="alert"
              className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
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
          <div className="flex items-center gap-2 text-sm text-slate-400">
            <AssistantAvatar />
            {progress && <span className="text-xs text-slate-400">{progress}</span>}
            {abortRef.current && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="ml-auto flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-[11px] text-slate-300 hover:border-red-400/50 hover:text-red-200"
              >
                <Square className="h-3 w-3" /> Stop
              </button>
            )}
            <span className="flex gap-1" aria-label="Thinking">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent"
                  style={{ animationDelay: `${i * 150}ms` }}
                />
              ))}
            </span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={(e) => void submit(e)} className="shrink-0 border-t border-line p-3">
        <fieldset className="mb-2">
          <legend className="sr-only">Model</legend>
          <div className="grid grid-cols-2 gap-1.5">
            <ModelChoice
              icon={Cpu}
              label="Local"
              name={localProvider.label}
              note={localModel ? `${localModel} · no daily limit` : 'Choose a model'}
              selected={effectiveTier === 'local'}
              disabled={false}
              onSelect={() => {
                chooseTier('local');
              }}
            />
            <ModelChoice
              icon={Cloud}
              label="Cloud"
              name={cloud?.available ? cloud.name : 'cloud model'}
              note={cloudInfo.note}
              selected={effectiveTier === 'cloud'}
              disabled={!cloudInfo.usable}
              onSelect={() => {
                chooseTier('cloud');
              }}
            />
          </div>
          <button
            type="button"
            aria-expanded={showSettings}
            aria-controls="local-ai-settings"
            onClick={() => {
              setShowSettings(!showSettings);
            }}
            className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-slate-200"
          >
            <Settings2 className="h-3.5 w-3.5" />
            {showSettings ? 'Hide local AI settings' : 'Local AI settings'}
          </button>
          {showSettings && (
            <div id="local-ai-settings" className="mt-2">
              <LocalAiSettingsPanel settings={localSettings} onChange={saveLocalSettings} />
            </div>
          )}
        </fieldset>
        <label htmlFor="chat-input" className="sr-only">
          Question
        </label>
        <div className="flex items-end gap-2 rounded-xl border border-line bg-ink-850 p-2 focus-within:border-accent/50 focus-within:ring-2 focus-within:ring-accent/15">
          <textarea
            id="chat-input"
            rows={1}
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
            placeholder="Ask a question…"
            className="max-h-32 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Send"
            disabled={loading || !question.trim()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-400 to-blue-600 text-white transition hover:from-cyan-300 hover:to-blue-500 disabled:opacity-30"
          >
            <SendHorizontal className="h-4 w-4" />
          </button>
        </div>
      </form>
    </div>
  );
}

function ModelChoice({
  icon: Icon,
  label,
  name,
  note,
  selected,
  disabled,
  onSelect,
}: {
  icon: typeof Cpu;
  label: string;
  name: string;
  note: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/60 ${selected ? 'border-accent/60 bg-cyan-400/10' : 'border-line bg-ink-850 hover:border-line-strong'} ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
    >
      <input
        type="radio"
        name="model"
        className="sr-only"
        checked={selected}
        disabled={disabled}
        onChange={onSelect}
      />
      <Icon
        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${selected ? 'text-accent' : 'text-slate-500'}`}
      />
      <span className="min-w-0">
        <span className="block text-xs font-medium text-slate-200">
          {label} <span className="font-normal text-slate-500">· {name}</span>
        </span>
        <span className="block truncate text-[11px] text-slate-500">{note}</span>
      </span>
    </label>
  );
}

function AssistantAvatar() {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan-400 to-blue-600 text-white">
      <FileSearch className="h-3.5 w-3.5" />
    </span>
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
      <div className="mb-2 flex items-center gap-2">
        <AssistantAvatar />
        <span className="text-sm font-medium text-slate-200">FinSmartDoc Assistant</span>
        <span className="text-[11px] text-slate-500">{timeOf(at)}</span>
      </div>
      <div
        className={`rounded-xl border px-4 py-3 ${result.found ? 'glow-accent border-transparent bg-ink-850' : 'border-amber-400/30 bg-amber-500/5'}`}
      >
        {!result.found && (
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
            Not found in your documents
          </p>
        )}
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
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
                aria-label={`Show source ${n}: ${c.documentTitle}, ${c.location}`}
                className="mx-0.5 align-baseline text-[13px] font-medium text-accent hover:underline"
              >
                [{n}]
              </button>
            );
          })}
        </p>

        {result.citations.length > 0 && (
          <div className="mt-3 border-t border-line pt-3">
            <p className="mb-2 text-xs font-medium text-slate-400">Citations</p>
            <ul className="flex flex-col gap-1.5">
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
                      className={`w-full rounded-md border px-2.5 py-1.5 text-left text-xs transition ${active ? 'border-accent/60 bg-cyan-400/10' : 'border-line bg-ink-900 hover:border-accent/40'}`}
                    >
                      <span className="text-slate-400">
                        [{i + 1}] {c.documentTitle} ·{' '}
                      </span>
                      <span className="text-accent">{c.location}</span>
                      {!c.quoteVerified && (
                        <span className="ml-1.5 text-amber-300">· unverified quote</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
      <p className="mt-1.5 text-[11px] tabular-nums text-slate-500">
        {result.model.tier === 'cloud'
          ? 'Cloud'
          : `Local${result.model.provider ? ` (${getLocalProvider(result.model.provider).label})` : ''}`}{' '}
        · {result.model.name} · {(result.timings.totalMs / 1000).toFixed(1)} s · retrieval{' '}
        {result.timings.retrieveMs} ms
      </p>
    </div>
  );
}
