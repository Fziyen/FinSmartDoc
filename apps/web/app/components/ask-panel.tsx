'use client';

import { useState, type SyntheticEvent } from 'react';
import { ApiError, askQuestion } from '../../lib/api';
import { parseAnswer } from '../../lib/highlight';
import type { Citation, QueryResult } from '../../lib/types';

interface Props {
  documentIds: string[];
  activeCitation: Citation | null;
  onCite: (citation: Citation) => void;
}

const EXAMPLES = [
  'Mikä on laskun eräpäivä?',
  'What service credit applies below 99.5% availability?',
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
      const first = res.citations[0];
      if (first) onCite(first);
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
    <section aria-labelledby="ask-heading" className="flex flex-col gap-4">
      <h2 id="ask-heading" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
        Ask
      </h2>

      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="question" className="sr-only">
          Question
        </label>
        <input
          id="question"
          value={question}
          onChange={(e) => {
            setQuestion(e.target.value);
          }}
          placeholder="Ask about your documents, in Finnish or English"
          maxLength={2000}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? 'Thinking…' : 'Ask'}
        </button>
      </form>

      {!result && !error && !loading && (
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setQuestion(ex);
              }}
              className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600 hover:border-slate-300"
            >
              {ex}
            </button>
          ))}
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      <div aria-live="polite">
        {result && (
          <article className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4">
            {!result.found && (
              <p className="text-xs font-medium uppercase tracking-wide text-amber-700">
                Not found in your documents
              </p>
            )}
            <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-slate-900">
              {parseAnswer(result.answer).map((part, i) => {
                if (part.type === 'text') return <span key={i}>{part.text}</span>;
                const citation = byAlias.get(part.alias);
                if (!citation) return null;
                const number = result.citations.indexOf(citation) + 1;
                const active = activeCitation?.chunkId === citation.chunkId;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      onCite(citation);
                    }}
                    aria-label={`Show source ${number}: ${citation.documentTitle}, ${citation.location}`}
                    className={`mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded px-1 align-super text-[11px] font-semibold ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'bg-indigo-100 text-indigo-700 hover:bg-indigo-200'
                    }`}
                  >
                    {number}
                  </button>
                );
              })}
            </p>

            {result.citations.length > 0 && (
              <ol className="flex flex-col gap-2 border-t border-slate-100 pt-3">
                {result.citations.map((c, i) => (
                  <li key={c.alias}>
                    <button
                      type="button"
                      onClick={() => {
                        onCite(c);
                      }}
                      className={`w-full rounded-md p-2 text-left text-sm hover:bg-slate-50 ${
                        activeCitation?.chunkId === c.chunkId
                          ? 'bg-indigo-50 ring-1 ring-indigo-200'
                          : ''
                      }`}
                    >
                      <span className="font-medium text-slate-900">
                        {i + 1}. {c.documentTitle}
                      </span>
                      <span className="text-slate-500"> · {c.location}</span>
                      {!c.quoteVerified && (
                        <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800">
                          quote not verified
                        </span>
                      )}
                      <span className="mt-1 block text-slate-600">“{c.snippet}”</span>
                    </button>
                  </li>
                ))}
              </ol>
            )}

            <p className="text-xs text-slate-400">
              {result.timings.totalMs} ms · retrieve {result.timings.retrieveMs} ms · generate{' '}
              {result.timings.generateMs} ms
            </p>
          </article>
        )}
      </div>
    </section>
  );
}
