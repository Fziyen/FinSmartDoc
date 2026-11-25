'use client';

import { ChevronDown, Download, ExternalLink, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { documentFileUrl } from '../../lib/api';
import { fileKind, formatBytes, formatDate } from '../../lib/format';
import { INTL_LOCALE, citationLocation } from '../../lib/i18n';
import type { Citation, DocumentDetail, DocumentSummary } from '../../lib/types';
import {
  DocumentBody,
  ViewModeToggle,
  defaultMode,
  useDocumentContent,
  type ViewMode,
} from './document-body';
import { useI18n } from './i18n';
import { Button, FileTile, IconButton, Panel, StatusBadge } from './ui';

interface Props {
  document: DocumentSummary;
  /** A citation in this document: opens the text at the cited passage. */
  citation: Citation | null;
  previewOn: boolean;
  onPreview: (on: boolean) => void;
  onDelete: (doc: DocumentSummary) => void;
}

/** One document, full width: header, viewer and details. */
export function DocumentView({ document: doc, citation, previewOn, onPreview, onDelete }: Props) {
  const { t, locale } = useI18n();
  const kind = fileKind(doc.mimeType);
  const [mode, setMode] = useState<ViewMode>(defaultMode(doc, citation));
  const content = useDocumentContent(doc, citation);
  const { detail } = content;

  // A citation always opens the extracted text, where the passage can be highlighted exactly.
  useEffect(() => {
    setMode(defaultMode(doc, citation));
  }, [citation, doc]);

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
      <div className="flex items-start gap-3">
        <span className="mt-1">
          <FileTile kind={kind} />
        </span>
        <div className="min-w-0">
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
      </div>

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <div className="flex min-w-0 items-center gap-3">
            <ViewModeToggle mode={mode} onChange={setMode} />
            {citation && (
              <span className="truncate text-xs text-fg-subtle">
                {t.document.showingSource}{' '}
                <span className="text-fg">{citationLocation(t, citation)}</span>
              </span>
            )}
          </div>
          <div className="flex items-center">
            <FileActions doc={doc} />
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
          <div className="h-[64vh] min-h-[380px]">
            <DocumentBody
              doc={doc}
              mode={mode}
              onModeChange={setMode}
              citation={citation}
              content={content}
            />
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

const actionClass =
  'focus-ring inline-flex h-8 w-8 items-center justify-center rounded-md text-fg-subtle hover:bg-subtle hover:text-fg';

/** Open the original in a new tab, and download it. */
export function FileActions({ doc }: { doc: DocumentSummary }) {
  const { t } = useI18n();
  return (
    <>
      <a
        href={documentFileUrl(doc.id)}
        target="_blank"
        rel="noreferrer"
        aria-label={t.document.openNewTab}
        title={t.document.openNewTab}
        className={actionClass}
      >
        <ExternalLink className="h-4 w-4" />
      </a>
      <a
        href={documentFileUrl(doc.id)}
        download={doc.filename}
        aria-label={t.document.download}
        title={t.document.download}
        className={actionClass}
      >
        <Download className="h-4 w-4" />
      </a>
    </>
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
