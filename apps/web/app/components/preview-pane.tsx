'use client';

import { Download, ExternalLink, FileText, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { documentFileUrl, getChunk, listUnits } from '../../lib/api';
import { fileKind, formatBytes } from '../../lib/format';
import { segmentSource } from '../../lib/highlight';
import type { Citation, DocumentSummary, DocumentUnit } from '../../lib/types';
import { Button, StatusBadge } from './ui';

type Tab = 'original' | 'text';

interface Props {
  document: DocumentSummary | null;
  /** When set, the pane shows this citation's passage highlighted in the extracted text. */
  citation: Citation | null;
  onClose: () => void;
}

type UnitsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; units: DocumentUnit[] };

export function PreviewPane({ document: doc, citation, onClose }: Props) {
  const [tab, setTab] = useState<Tab>('original');
  const [units, setUnits] = useState<UnitsState>({ status: 'idle' });
  const [chunkRange, setChunkRange] = useState<{
    unitId: string;
    charStart: number;
    charEnd: number;
  } | null>(null);
  const markRef = useRef<HTMLElement>(null);
  const isPdf = doc ? fileKind(doc.mimeType) === 'PDF' : false;

  // Citations open the text tab (exact highlight); PDFs otherwise default to the original.
  useEffect(() => {
    setTab(citation || !isPdf ? 'text' : 'original');
  }, [citation, isPdf, doc?.id]);

  useEffect(() => {
    if (!doc || doc.status !== 'ready') {
      setUnits({ status: 'idle' });
      return;
    }
    let cancelled = false;
    setUnits({ status: 'loading' });
    listUnits(doc.id).then(
      (r) => {
        if (!cancelled) setUnits({ status: 'ready', units: r.units });
      },
      (err: unknown) => {
        if (!cancelled)
          setUnits({ status: 'error', message: err instanceof Error ? err.message : String(err) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [doc]);

  useEffect(() => {
    if (!citation) {
      setChunkRange(null);
      return;
    }
    let cancelled = false;
    getChunk(citation.chunkId).then(
      (src) => {
        if (!cancelled) {
          setChunkRange({
            unitId: src.unit.id,
            charStart: src.chunk.charStart,
            charEnd: src.chunk.charEnd,
          });
        }
      },
      () => {
        if (!cancelled) setChunkRange(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [citation]);

  useEffect(() => {
    if (tab === 'text' && chunkRange && units.status === 'ready') {
      markRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [tab, chunkRange, units]);

  if (!doc) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <span className="rounded-full bg-slate-100 p-3 text-slate-400">
          <FileText className="h-5 w-5" />
        </span>
        <p className="text-sm font-medium text-slate-700">Nothing to preview yet</p>
        <p className="max-w-xs text-xs text-slate-500">
          Select a document in the table, or click a citation in an answer to see its source.
        </p>
      </div>
    );
  }

  const fileUrl = documentFileUrl(doc.id);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold ${isPdf ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-600'}`}
        >
          {fileKind(doc.mimeType)}
        </span>
        <div className="min-w-0 flex-1">
          <h2
            id="preview-heading"
            className="truncate text-sm font-semibold text-slate-900"
            title={doc.filename}
          >
            {doc.title}
          </h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <StatusBadge status={doc.status} />
            <span>{formatBytes(doc.sizeBytes)}</span>
            {doc.pageCount && <span>{doc.pageCount} pages</span>}
            {doc.language && <span>{doc.language.toUpperCase()}</span>}
          </p>
        </div>
        <Button variant="ghost" className="px-2" aria-label="Close preview" onClick={onClose}>
          <X className="h-4 w-4" />
        </Button>
      </header>

      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-2">
        <div
          role="tablist"
          aria-label="Preview mode"
          className="flex rounded-lg bg-slate-100 p-0.5"
        >
          {(['original', 'text'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => {
                setTab(t);
              }}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${tab === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
            >
              {t === 'original' ? 'Original' : 'Extracted text'}
            </button>
          ))}
        </div>
        <a
          href={fileUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          {isPdf ? <ExternalLink className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
          {isPdf ? 'Open' : 'Download'}
        </a>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'original' ? (
          isPdf ? (
            <iframe
              key={`${doc.id}-${citation?.chunkId ?? ''}`}
              title={`Preview of ${doc.title}`}
              src={documentFileUrl(doc.id, citation?.pageNumber)}
              className="h-full min-h-[60vh] w-full bg-slate-100"
            />
          ) : (
            <div className="flex flex-col items-center gap-3 p-8 text-center text-sm text-slate-600">
              <p>Browsers cannot display Word documents directly.</p>
              <div className="flex gap-2">
                <Button
                  onClick={() => {
                    setTab('text');
                  }}
                >
                  Show extracted text
                </Button>
                <a
                  href={fileUrl}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700"
                >
                  <Download className="h-4 w-4" /> Download
                </a>
              </div>
            </div>
          )
        ) : (
          <TextView units={units} citation={citation} chunkRange={chunkRange} markRef={markRef} />
        )}
      </div>
    </div>
  );
}

function TextView({
  units,
  citation,
  chunkRange,
  markRef,
}: {
  units: UnitsState;
  citation: Citation | null;
  chunkRange: { unitId: string; charStart: number; charEnd: number } | null;
  markRef: React.RefObject<HTMLElement | null>;
}) {
  if (units.status === 'idle') {
    return (
      <p className="p-5 text-sm text-slate-500">
        Text is available once the document has been processed.
      </p>
    );
  }
  if (units.status === 'loading')
    return <p className="p-5 text-sm text-slate-500">Loading text…</p>;
  if (units.status === 'error') {
    return (
      <p role="alert" className="p-5 text-sm text-red-700">
        {units.message}
      </p>
    );
  }
  return (
    <div className="divide-y divide-slate-100">
      {units.units.map((u) => {
        const cited =
          citation && chunkRange?.unitId === u.id ? { citation, range: chunkRange } : null;
        const label =
          u.kind === 'page'
            ? `Page ${u.pageNumber ?? ''}`
            : u.headingPath && u.headingPath.length > 0
              ? u.headingPath.join(' › ')
              : 'Introduction';
        return (
          <section key={u.id} className={`px-5 py-4 ${cited ? 'bg-amber-50/40' : ''}`}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
              {label}
            </h3>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
              {cited
                ? segmentSource(u.text, cited.range, cited.citation.highlight).map((seg, i) =>
                    seg.kind === 'quote' ? (
                      <mark
                        key={i}
                        ref={markRef}
                        className="rounded bg-yellow-200 px-0.5 text-slate-900"
                      >
                        {seg.text}
                      </mark>
                    ) : (
                      <span key={i} className={seg.kind === 'chunk' ? 'text-slate-900' : undefined}>
                        {seg.text}
                      </span>
                    ),
                  )
                : u.text}
            </p>
          </section>
        );
      })}
    </div>
  );
}
