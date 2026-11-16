'use client';

import { useEffect, useRef, useState } from 'react';
import { getChunk } from '../../lib/api';
import { segmentSource } from '../../lib/highlight';
import type { ChunkSource, Citation } from '../../lib/types';

interface Props {
  citation: Citation | null;
  onClose: () => void;
}

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; source: ChunkSource };

export function SourceViewer({ citation, onClose }: Props) {
  const [state, setState] = useState<State>({ status: 'idle' });
  const markRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!citation) {
      setState({ status: 'idle' });
      return;
    }
    let cancelled = false;
    setState({ status: 'loading' });
    getChunk(citation.chunkId).then(
      (source) => {
        if (!cancelled) setState({ status: 'ready', source });
      },
      (err: unknown) => {
        if (!cancelled) {
          setState({ status: 'error', message: err instanceof Error ? err.message : String(err) });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [citation]);

  useEffect(() => {
    if (state.status === 'ready')
      markRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [state]);

  if (!citation) {
    return (
      <aside className="hidden rounded-lg border border-dashed border-slate-300 p-6 text-sm text-slate-500 lg:block">
        Click a citation to see the source text here.
      </aside>
    );
  }

  return (
    <aside
      aria-labelledby="source-heading"
      className="flex max-h-[80vh] flex-col overflow-hidden rounded-lg border border-slate-200 bg-white lg:sticky lg:top-6"
    >
      <header className="flex items-start justify-between gap-2 border-b border-slate-100 p-4">
        <div className="min-w-0">
          <h2 id="source-heading" className="truncate text-sm font-semibold text-slate-900">
            {citation.documentTitle}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {citation.pageNumber !== null
              ? `Page ${citation.pageNumber}`
              : (citation.headingPath?.join(' › ') ?? citation.location)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close source"
          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          ✕
        </button>
      </header>

      <div className="overflow-y-auto p-4">
        {state.status === 'loading' && <p className="text-sm text-slate-500">Loading source…</p>}
        {state.status === 'error' && (
          <p role="alert" className="text-sm text-red-700">
            {state.message}
          </p>
        )}
        {state.status === 'ready' && (
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-500">
            {segmentSource(state.source.unit.text, state.source.chunk, citation.highlight).map(
              (seg, i) =>
                seg.kind === 'plain' ? (
                  <span key={i}>{seg.text}</span>
                ) : seg.kind === 'chunk' ? (
                  <span key={i} className="text-slate-900">
                    {seg.text}
                  </span>
                ) : (
                  <mark
                    key={i}
                    ref={markRef}
                    className="rounded bg-yellow-200 px-0.5 text-slate-900"
                  >
                    {seg.text}
                  </mark>
                ),
            )}
          </p>
        )}
      </div>
      <footer className="border-t border-slate-100 px-4 py-2 text-xs text-slate-400">
        Highlighted: the cited passage. Dark text: the retrieved chunk.
      </footer>
    </aside>
  );
}
