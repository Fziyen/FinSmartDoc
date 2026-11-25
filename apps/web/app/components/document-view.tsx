'use client';

import { ChevronDown, Download, ExternalLink, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { documentFileUrl, getChunk, getDocument, listUnits } from '../../lib/api';
import { fileKind, formatBytes, formatDate } from '../../lib/format';
import { INTL_LOCALE, citationLocation } from '../../lib/i18n';
import { segmentSource } from '../../lib/highlight';
import type { Citation, DocumentDetail, DocumentSummary, DocumentUnit } from '../../lib/types';
import { useI18n } from './i18n';
import { Button, IconButton, Panel, Segmented, StatusBadge } from './ui';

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

  const { t, locale } = useI18n();
  const pages = doc.pageCount ?? detail?.unitCount ?? null;
  const location = citation
    ? citationLocation(t, citation)
    : pages
      ? kind === 'PDF'
        ? t.document.pages(pages)
        : t.document.sections(pages)
      : null;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="truncate text-lg font-semibold text-fg" title={doc.filename}>
          {doc.title}
        </h2>
        <p className="mt-1 text-sm text-fg-subtle">
          {[
            citation?.pageNumber && pages
              ? t.document.pageOf(citation.pageNumber, pages)
              : location,
            kind === 'PDF' ? t.document.pdf : t.document.word,
            t.document.uploadedOn(formatDate(doc.createdAt, locale)),
          ]
            .filter(Boolean)
            .join(', ')}
        </p>
      </div>

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <div className="flex min-w-0 items-center gap-3">
            <Segmented
              label={t.document.viewerMode}
              value={mode}
              onChange={setMode}
              options={[
                { id: 'original', label: t.document.original },
                { id: 'text', label: t.document.extractedText },
              ]}
            />
            {citation && (
              <span className="truncate text-xs text-fg-subtle">
                {t.document.showingSource}{' '}
                <span className="text-fg">{citationLocation(t, citation)}</span>
              </span>
            )}
          </div>
          <div className="flex items-center">
            <a
              href={documentFileUrl(doc.id)}
              target="_blank"
              rel="noreferrer"
              aria-label={t.document.openNewTab}
              title={t.document.openNewTab}
              className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-md text-fg-subtle hover:bg-subtle hover:text-fg"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
            <a
              href={documentFileUrl(doc.id)}
              download={doc.filename}
              aria-label={t.document.download}
              title={t.document.download}
              className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-md text-fg-subtle hover:bg-subtle hover:text-fg"
            >
              <Download className="h-4 w-4" />
            </a>
            <IconButton
              aria-label={doc.isOwner ? t.document.delete : t.document.ownerOnly}
              className="hover:text-danger"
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
          <div className="h-[58vh] min-h-[360px] overflow-y-auto bg-surface">
            {mode === 'original' ? (
              kind === 'PDF' ? (
                <iframe
                  key={`${doc.id}-${citation?.chunkId ?? ''}`}
                  title={doc.title}
                  src={documentFileUrl(doc.id, citation?.pageNumber)}
                  className="h-full w-full"
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-sm text-fg-subtle">
                  <p>{t.document.wordNoPreview}</p>
                  <Button
                    onClick={() => {
                      setMode('text');
                    }}
                  >
                    {t.document.showText}
                  </Button>
                </div>
              )
            ) : (
              <TextView units={units} citation={citation} range={range} markRef={markRef} />
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-fg-subtle">
            <span>{t.document.previewOff}</span>
            <Button
              onClick={() => {
                onPreview(true);
              }}
            >
              {t.document.previewOn}
            </Button>
          </div>
        )}
      </Panel>

      {doc.error && (
        <p className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
          {t.document.processingFailed(doc.error)}
        </p>
      )}

      <Details doc={doc} detail={detail} pages={pages} />
    </div>
  );
}

/**
 * File facts and the real pipeline numbers from the latest ingestion run
 * (ingestion_runs, design rule 6), as a plain two-column list.
 */
function Details({
  doc,
  detail,
  pages,
}: {
  doc: DocumentSummary;
  detail: DocumentDetail | null;
  pages: number | null;
}) {
  const [open, setOpen] = useState(false);
  const { t, locale } = useI18n();
  const kind = fileKind(doc.mimeType);
  const run = detail?.latestRun ?? null;
  const num = (v: number) => v.toLocaleString(INTL_LOCALE[locale]);
  const ms = (v: number | null | undefined) =>
    v === null || v === undefined ? '–' : `${num(v)} ms`;

  const rows: [string, ReactNode][] = [
    [t.document.fileName, doc.filename],
    [t.document.size, formatBytes(doc.sizeBytes, locale)],
    [kind === 'PDF' ? t.document.pagesLabel : t.document.sectionsLabel, pages ?? '–'],
    [t.document.language, doc.language?.toUpperCase() ?? '–'],
    [t.document.status, <StatusBadge key="s" status={doc.status} />],
    [t.document.indexedPassages, doc.status === 'ready' ? doc.chunkCount : '–'],
    [t.document.embeddingModel, run?.embeddingModel ?? '–'],
    [
      t.document.embeddingTokens,
      run?.embeddingTokens !== null && run?.embeddingTokens !== undefined
        ? num(run.embeddingTokens)
        : '–',
    ],
    [
      t.document.processingTime,
      run
        ? t.document.processingBreakdown(
            ms(run.totalMs),
            ms(run.parseMs),
            ms(run.chunkMs),
            ms(run.embedMs),
          )
        : '–',
    ],
    [
      t.document.documentId,
      <span key="id" className="font-mono text-xs">
        {doc.id}
      </span>,
    ],
  ];

  return (
    <Panel>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
        className="focus-ring flex w-full items-center justify-between rounded-lg px-4 py-3 text-left"
      >
        <span className="text-sm font-semibold text-fg">{t.document.details}</span>
        <ChevronDown className={`h-4 w-4 text-fg-subtle transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <dl className="divide-y divide-line border-t border-line text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="grid grid-cols-[10rem_1fr] gap-4 px-4 py-2">
              <dt className="text-fg-subtle">{label}</dt>
              <dd className="min-w-0 break-words text-fg">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Panel>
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
  const { t } = useI18n();
  if (units.status === 'idle') {
    return <p className="p-6 text-sm text-fg-subtle">{t.document.textLater}</p>;
  }
  if (units.status === 'loading')
    return <p className="p-6 text-sm text-fg-subtle">{t.document.loadingText}</p>;
  if (units.status === 'error') {
    return (
      <p role="alert" className="p-6 text-sm text-danger">
        {units.message}
      </p>
    );
  }
  return (
    <div className="mx-auto max-w-[68ch] px-6 py-2">
      {units.units.map((u) => {
        const cited = citation && range?.unitId === u.id ? { citation, range } : null;
        const label =
          u.kind === 'page'
            ? t.document.page(u.pageNumber ?? '')
            : u.headingPath && u.headingPath.length > 0
              ? u.headingPath.join(' › ')
              : t.document.introduction;
        return (
          <section key={u.id} className="border-b border-line py-5 last:border-b-0">
            <h3 className="mb-2 text-xs font-medium text-fg-subtle">{label}</h3>
            <p className="whitespace-pre-wrap text-sm leading-[1.7] text-fg-muted">
              {cited
                ? segmentSource(u.text, cited.range, cited.citation.highlight).map((seg, i) =>
                    seg.kind === 'quote' ? (
                      <mark key={i} ref={markRef} className="bg-mark px-0.5 text-on-mark">
                        {seg.text}
                      </mark>
                    ) : (
                      <span key={i} className={seg.kind === 'chunk' ? 'text-fg' : undefined}>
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
