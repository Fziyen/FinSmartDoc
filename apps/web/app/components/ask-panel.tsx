'use client';

import { CornerDownLeft, Sparkles } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { ApiError, askQuestion } from '../../lib/api';
import { parseAnswer } from '../../lib/highlight';
import type { Citation, QueryResult } from '../../lib/types';
import { Button, Card, CardHeader } from './ui';

interface Props {
  documentIds: string[];
  activeCitation: Citation | null;
  onCite: (citation: Citation) => void;
}

const EXAMPLES = [
  'Mikä on maaliskuun laskun eräpäivä?',
  'What service credit applies below 99.0% uptime?',
];

export function AskPanel({ documentIds, activeCitation, onCite }: Props) {
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = question.trim();
    if (!q || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await askQuestion(q, documentIds);
      setResult(res);
    } catch (err) {
      setResult(null);
      setError(
        err instanceof ApiError && err.code === 'refused'
          ? 'The model declined to answer this question.'
          : err instanceof Error
            ? err.message
            : String(err),
      );
    } finally {
      setLoading(false);
    }
  }

  const byAlias = new Map(result?.citations.map((c) => [c.alias, c]) ?? []);

  return (
    <Card>
      <CardHeader
        id="ask-heading"
        title="Ask your documents"
        subtitle={
          documentIds.length
            ? `Searching ${documentIds.length} selected document${documentIds.length > 1 ? 's' : ''}`
            : 'Searching all ready documents · Finnish or English'
        }
      />
      <div className="flex flex-col gap-4 p-5">
        <form onSubmit={(e) => void submit(e)} className="relative">
          <label htmlFor="question" className="sr-only">
            Question
          </label>
          <textarea
            id="question"
            rows={2}
            value={question}
            onChange={(e) => {
              setQuestion(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="e.g. When is the March invoice due?"
            maxLength={2000}
            className="block w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2.5 pr-28 text-sm shadow-sm placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
          />
          <Button
            type="submit"
            variant="primary"
            disabled={loading || !question.trim()}
            className="absolute bottom-2 right-2 py-1.5"
          >
            {loading ? 'Thinking…' : 'Ask'}
            {!loading && <CornerDownLeft className="h-3.5 w-3.5 opacity-70" />}
          </Button>
        </form>

        {!result && !error && !loading && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400">Try:</span>
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => {
                  setQuestion(ex);
                }}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-600 hover:border-slate-300 hover:bg-white"
              >
                {ex}
              </button>
            ))}
          </div>
        )}

        {loading && (
          <div className="space-y-2" aria-hidden="true">
            <div className="h-3 w-3/4 animate-pulse rounded bg-slate-100" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}

        <div aria-live="polite">
          {result && (
            <article className="space-y-4">
              <div
                className={`rounded-lg border p-4 ${result.found ? 'border-slate-200 bg-slate-50/60' : 'border-amber-200 bg-amber-50/60'}`}
              >
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                  {result.found ? 'Answer' : 'Not found in your documents'}
                </p>
                <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-slate-900">
                  {parseAnswer(result.answer).map((part, i) => {
                    if (part.type === 'text') return <span key={i}>{part.text}</span>;
                    const citation = byAlias.get(part.alias);
                    if (!citation) return null;
                    const n = result.citations.indexOf(citation) + 1;
                    const active = activeCitation?.chunkId === citation.chunkId;
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          onCite(citation);
                        }}
                        aria-label={`Show source ${n}: ${citation.documentTitle}, ${citation.location}`}
                        className={`mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded px-1 align-super text-[11px] font-semibold ${active ? 'bg-indigo-600 text-white' : 'bg-indigo-100 text-indigo-700 hover:bg-indigo-200'}`}
                      >
                        {n}
                      </button>
                    );
                  })}
                </p>
              </div>

              {result.citations.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Sources
                  </h3>
                  <ol className="space-y-2">
                    {result.citations.map((c, i) => (
                      <li key={c.alias}>
                        <button
                          type="button"
                          onClick={() => {
                            onCite(c);
                          }}
                          className={`w-full rounded-lg border p-3 text-left text-sm transition hover:border-indigo-200 hover:bg-indigo-50/40 ${activeCitation?.chunkId === c.chunkId ? 'border-indigo-300 bg-indigo-50/60' : 'border-slate-200'}`}
                        >
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-indigo-100 px-1 text-[11px] font-semibold text-indigo-700">
                              {i + 1}
                            </span>
                            <span className="font-medium text-slate-900">{c.documentTitle}</span>
                            <span className="text-slate-500">{c.location}</span>
                            {!c.quoteVerified && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800">
                                quote not verified
                              </span>
                            )}
                          </span>
                          <span className="mt-1.5 block text-slate-600">“{c.snippet}”</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              <p className="text-xs tabular-nums text-slate-400">
                {result.timings.totalMs} ms total · retrieval {result.timings.retrieveMs} ms ·
                generation {result.timings.generateMs} ms
              </p>
            </article>
          )}
        </div>
      </div>
    </Card>
  );
}
