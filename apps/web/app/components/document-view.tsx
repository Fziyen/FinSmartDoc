'use client';

import { ChevronDown, Download, ExternalLink, EyeOff, FileText, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { documentFileUrl, getChunk, getDocument, listUnits } from '../../lib/api';
import { fileKind, formatBytes } from '../../lib/format';
import { segmentSource } from '../../lib/highlight';
import type { Citation, DocumentDetail, DocumentSummary, DocumentUnit } from '../../lib/types';
import { Button, IconButton, Panel, StatusBadge } from './ui';

type Mode = 'original' | 'text';

type UnitsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; units: DocumentUnit[] };

interface Props {
  document: DocumentSummary;
  /** A citation in this document: opens the text at the cited passage. */
  citation: Citation | null;
  previewOn: boolean;
  onPreview: (on: boolean) => void;
  onDelete: (doc: DocumentSummary) => void;
}

export function DocumentView({ document: doc, citation, previewOn, onPreview, onDelete }: Props) {
  const kind = fileKind(doc.mimeType);
  const [mode, setMode] = useState<Mode>(kind === 'PDF' ? 'original' : 'text');
  const [detail, setDetail] = useState<DocumentDetail | null>(null);
  const [units, setUnits] = useState<UnitsState>({ status: 'idle' });
  const [range, setRange] = useState<{ unitId: string; charStart: number; charEnd: number } | null>(
    null,
  );
  const markRef = useRef<HTMLElement>(null);

  // A citation always opens the extracted text, where the passage can be highlighted exactly.
  useEffect(() => {
    setMode(citation || kind !== 'PDF' ? 'text' : 'original');
  }, [citation, kind, doc.id]);

  useEffect(() => {
    let cancelled = false;
    getDocument(doc.id).then(
      (d) => {
        if (!cancelled) setDetail(d);
      },
      () => {
        if (!cancelled) setDetail(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.status]);

  useEffect(() => {
    if (doc.status !== 'ready') {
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
        if (!cancelled) {
          setUnits({ status: 'error', message: err instanceof Error ? err.message : String(err) });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.status]);

  useEffect(() => {
    if (!citation) {
      setRange(null);
      return;
    }
    let cancelled = false;
    getChunk(citation.chunkId).then(
      (src) => {
        if (!cancelled) {
          setRange({
            unitId: src.unit.id,
            charStart: src.chunk.charStart,
            charEnd: src.chunk.charEnd,
          });
        }
      },
      () => {
        if (!cancelled) setRange(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [citation]);

  useEffect(() => {
    if (previewOn && mode === 'text' && range && units.status === 'ready') {
      markRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [previewOn, mode, range, units]);

  const pages = doc.pageCount ?? detail?.unitCount ?? null;
  const location =
    citation?.location ?? (pages ? `${pages} ${kind === 'PDF' ? 'pages' : 'sections'}` : null);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="truncate text-xl font-medium text-white" title={doc.filename}>
          {doc.title}
        </h2>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-slate-400">
          {citation?.pageNumber && pages ? (
            <span>
              Page {citation.pageNumber} of {pages}
            </span>
          ) : (
            location && <span>{location}</span>
          )}
          <span className="text-slate-600">|</span>
          <span>Doc ID: {doc.id.slice(0, 8).toUpperCase()}</span>
          <span className="text-slate-600">|</span>
          <span>Uploaded: {doc.createdAt.slice(0, 10)}</span>
        </p>
      </div>

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-ink-850/80 px-4 py-2.5">
          <div className="flex items-center gap-3 text-sm text-slate-300">
            {citation ? (
              <span className="truncate">
                Citation · <span className="text-accent">{citation.location}</span>
              </span>
            ) : (
              <span>{kind === 'PDF' ? 'PDF document' : 'Word document'}</span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <div
              role="tablist"
              aria-label="Viewer mode"
              className="mr-1 inline-flex rounded-lg border border-line bg-ink-950/60 p-0.5"
            >
              {(['original', 'text'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => {
                    setMode(m);
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${mode === m ? 'bg-ink-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  {m === 'original' ? 'Original' : 'Extracted text'}
                </button>
              ))}
            </div>
            <a
              href={documentFileUrl(doc.id)}
              target="_blank"
              rel="noreferrer"
              aria-label="Open in a new tab"
              title="Open in a new tab"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-ink-700 hover:text-slate-100"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
            <a
              href={documentFileUrl(doc.id)}
              download={doc.filename}
              aria-label="Download"
              title="Download"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-ink-700 hover:text-slate-100"
            >
              <Download className="h-4 w-4" />
            </a>
            <IconButton
              aria-label={doc.isOwner ? 'Delete document' : 'Only the owner can delete'}
              className="hover:bg-red-500/10 hover:text-red-300"
              disabled={!doc.isOwner}
              onClick={() => {
                onDelete(doc);
              }}
            >
              <Trash2 className="h-4 w-4" />
            </IconButton>
          </div>
        </div>

        {previewOn ? (
          <div className="h-[58vh] min-h-[360px] overflow-y-auto bg-ink-950/50">
            {mode === 'original' ? (
              kind === 'PDF' ? (
                <iframe
                  key={`${doc.id}-${citation?.chunkId ?? ''}`}
                  title={`Preview of ${doc.title}`}
                  src={documentFileUrl(doc.id, citation?.pageNumber)}
                  className="h-full w-full"
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-sm text-slate-400">
                  <FileText className="h-6 w-6 text-slate-600" />
                  <p>Browsers cannot display Word documents directly.</p>
                  <Button
                    onClick={() => {
                      setMode('text');
                    }}
                  >
                    Show extracted text
                  </Button>
                </div>
              )
            ) : (
              <TextView units={units} citation={citation} range={range} markRef={markRef} />
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 px-5 py-4 text-sm text-slate-400">
            <span className="flex items-center gap-2">
              <EyeOff className="h-4 w-4" /> Preview is off.
            </span>
            <Button
              onClick={() => {
                onPreview(true);
              }}
            >
              Turn preview on
            </Button>
          </div>
        )}
      </Panel>

      <Collapsible title="Document metadata">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 xl:grid-cols-6">
          <Meta label="Size" value={formatBytes(doc.sizeBytes)} />
          <Meta label="Type" value={kind} />
          <Meta label={kind === 'PDF' ? 'Pages' : 'Sections'} value={pages ?? '—'} />
          <Meta label="Language" value={doc.language?.toUpperCase() ?? '—'} />
          <Meta label="Chunks" value={doc.status === 'ready' ? doc.chunkCount : '—'} />
          <div>
            <dt className="text-xs text-slate-500">Status</dt>
            <dd className="mt-1">
              <StatusBadge status={doc.status} />
            </dd>
          </div>
        </dl>
        {doc.error && (
          <p className="mt-4 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {doc.error}
          </p>
        )}
      </Collapsible>

      <Collapsible title="Document processing stats">
        <ProcessingStats
          doc={doc}
          detail={detail}
          unitLengths={units.status === 'ready' ? units.units.map((u) => u.text.length) : []}
        />
      </Collapsible>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-slate-100">{value}</dd>
    </div>
  );
}

function Collapsible({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <Panel>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
        className="flex w-full items-center justify-between px-5 py-4 text-left"
      >
        <span className="text-[15px] font-semibold text-slate-100">{title}</span>
        <ChevronDown className={`h-4 w-4 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="px-5 pb-5">{children}</div>}
    </Panel>
  );
}

/** Real pipeline numbers from the latest ingestion run (ingestion_runs, design rule 6). */
function ProcessingStats({
  doc,
  detail,
  unitLengths,
}: {
  doc: DocumentSummary;
  detail: DocumentDetail | null;
  /** Characters of extracted text per page/section, drawn as bars. */
  unitLengths: number[];
}) {
  const run = detail?.latestRun ?? null;
  const stages = [
    { label: 'Parse', ms: run?.parseMs ?? null, color: 'from-blue-500 to-blue-400' },
    { label: 'Chunk', ms: run?.chunkMs ?? null, color: 'from-cyan-500 to-cyan-400' },
    { label: 'Embed', ms: run?.embedMs ?? null, color: 'from-teal-500 to-emerald-400' },
  ];
  const max = Math.max(1, ...stages.map((s) => s.ms ?? 0));
  const units = detail?.unitCount ?? null;
  const covered = units && doc.chunkCount ? Math.min(1, doc.chunkCount / Math.max(units, 1)) : 0;

  return (
    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
      <div>
        <p className="text-xs text-slate-500">
          {fileKind(doc.mimeType) === 'PDF' ? 'Pages extracted' : 'Sections extracted'}
        </p>
        <p className="mt-1 text-sm font-medium text-cyan-300">
          {units ?? '—'}
          {doc.pageCount ? ` / ${doc.pageCount}` : ''}
        </p>
        {unitLengths.length > 0 && (
          <div
            className="mt-3 flex h-10 items-end gap-1"
            role="img"
            aria-label="Characters of extracted text per page or section"
          >
            {unitLengths.slice(0, 24).map((len, i) => (
              <span
                key={i}
                title={`${len.toLocaleString('en-US')} characters`}
                className="flex-1 rounded-sm bg-gradient-to-t from-blue-600 to-cyan-400 opacity-80"
                style={{ height: `${Math.max(6, (len / Math.max(...unitLengths)) * 100)}%` }}
              />
            ))}
          </div>
        )}
      </div>
      <div>
        <p className="text-xs text-slate-500">Vector status</p>
        <p
          className={`mt-1 text-sm font-medium ${doc.status === 'ready' ? 'text-emerald-300' : 'text-amber-300'}`}
        >
          {doc.status === 'ready' ? 'Complete' : doc.status === 'failed' ? 'Failed' : 'In progress'}
        </p>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-ink-700">
          <div
            className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400"
            style={{ width: `${doc.status === 'ready' ? 100 : Math.round(covered * 100)}%` }}
          />
        </div>
        <p className="mt-2 text-sm text-slate-300">{doc.chunkCount} chunks</p>
      </div>
      <div>
        <p className="text-xs text-slate-500">Embedding</p>
        <p className="mt-1 truncate text-sm font-medium text-slate-100">
          {run?.embeddingModel ?? '—'}
        </p>
        <p className="mt-2 text-sm text-slate-300">
          {run?.embeddingTokens !== null && run?.embeddingTokens !== undefined
            ? `${run.embeddingTokens.toLocaleString('en-US')} tokens`
            : '—'}
        </p>
      </div>
      <div>
        <p className="text-xs text-slate-500">
          Pipeline timing
          {run?.totalMs !== null && run?.totalMs !== undefined ? ` · ${run.totalMs} ms total` : ''}
        </p>
        <div className="mt-2 space-y-1.5">
          {stages.map((s) => (
            <div key={s.label} className="flex items-center gap-2 text-xs">
              <span className="w-11 text-slate-400">{s.label}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-700">
                <div
                  className={`h-full rounded-full bg-gradient-to-r ${s.color}`}
                  style={{ width: `${s.ms === null ? 0 : Math.max(4, (s.ms / max) * 100)}%` }}
                />
              </div>
              <span className="w-14 text-right tabular-nums text-slate-300">
                {s.ms === null ? '—' : `${s.ms} ms`}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function TextView({
  units,
  citation,
  range,
  markRef,
}: {
  units: UnitsState;
  citation: Citation | null;
  range: { unitId: string; charStart: number; charEnd: number } | null;
  markRef: React.RefObject<HTMLElement | null>;
}) {
  if (units.status === 'idle') {
    return (
      <p className="p-6 text-sm text-slate-500">
        Text is available once the document has been processed.
      </p>
    );
  }
  if (units.status === 'loading')
    return <p className="p-6 text-sm text-slate-500">Loading text…</p>;
  if (units.status === 'error') {
    return (
      <p role="alert" className="p-6 text-sm text-red-300">
        {units.message}
      </p>
    );
  }
  return (
    <div className="mx-auto max-w-3xl divide-y divide-line/60 px-2">
      {units.units.map((u) => {
        const cited = citation && range?.unitId === u.id ? { citation, range } : null;
        const label =
          u.kind === 'page'
            ? `Page ${u.pageNumber ?? ''}`
            : u.headingPath && u.headingPath.length > 0
              ? u.headingPath.join(' › ')
              : 'Introduction';
        return (
          <section
            key={u.id}
            className={`px-4 py-5 ${cited ? 'rounded-lg bg-cyan-400/[0.04]' : ''}`}
          >
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {label}
            </h3>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-400">
              {cited
                ? segmentSource(u.text, cited.range, cited.citation.highlight).map((seg, i) =>
                    seg.kind === 'quote' ? (
                      <mark
                        key={i}
                        ref={markRef}
                        className="rounded bg-cyan-300/90 px-0.5 text-ink-950"
                      >
                        {seg.text}
                      </mark>
                    ) : (
                      <span key={i} className={seg.kind === 'chunk' ? 'text-slate-100' : undefined}>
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
