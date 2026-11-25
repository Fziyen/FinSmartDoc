'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { documentFileUrl, getChunk, getDocument, listUnits } from '../../lib/api';
import { fileKind } from '../../lib/format';
import { segmentSource } from '../../lib/highlight';
import { rowMarks } from '../../lib/sheet';
import type {
  Citation,
  DocumentDetail,
  DocumentSummary,
  DocumentUnit,
  SheetTable,
} from '../../lib/types';
import { useI18n } from './i18n';
import { Button, Segmented } from './ui';

/**
 * The parts every document viewer shares: the single view, side-by-side panes and
 * Quick Look all load content and render it the same way.
 */

export type ViewMode = 'original' | 'text';

export type UnitsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; units: DocumentUnit[] };

type Range = { unitId: string; charStart: number; charEnd: number };

export interface DocumentContent {
  detail: DocumentDetail | null;
  units: UnitsState;
  range: Range | null;
  markRef: RefObject<HTMLElement | null>;
}

/** The mode a document opens in: PDFs show the original unless a citation needs the text. */
export function defaultMode(doc: DocumentSummary, citation: Citation | null): ViewMode {
  return citation || fileKind(doc.mimeType) !== 'PDF' ? 'text' : 'original';
}

/** Loads a document's details, extracted text and (for a citation) the cited range. */
export function useDocumentContent(
  doc: DocumentSummary,
  citation: Citation | null,
): DocumentContent {
  const [detail, setDetail] = useState<DocumentDetail | null>(null);
  const [units, setUnits] = useState<UnitsState>({ status: 'idle' });
  const [range, setRange] = useState<Range | null>(null);
  const markRef = useRef<HTMLElement>(null);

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

  return { detail, units, range, markRef };
}

export function ViewModeToggle({
  mode,
  onChange,
}: {
  mode: ViewMode;
  onChange: (mode: ViewMode) => void;
}) {
  const { t } = useI18n();
  return (
    <Segmented
      label={t.document.viewerMode}
      value={mode}
      onChange={onChange}
      options={[
        { id: 'original', label: t.document.original },
        { id: 'text', label: t.document.extractedText },
      ]}
    />
  );
}

/**
 * The document itself: the browser's PDF viewer for originals, or the extracted text
 * laid out as paper sheets on a grey desk, like a desktop preview app. Spreadsheets
 * show their rows as a table instead.
 */
export function DocumentBody({
  doc,
  mode,
  onModeChange,
  citation,
  content,
}: {
  doc: DocumentSummary;
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
  citation: Citation | null;
  content: DocumentContent;
}) {
  const { t } = useI18n();
  const { units, range, markRef } = content;

  // Bring the cited passage into view once its text is on screen.
  useEffect(() => {
    if (mode === 'text' && range && units.status === 'ready') {
      markRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [mode, range, units, markRef]);

  if (mode === 'original') {
    if (fileKind(doc.mimeType) === 'PDF') {
      return (
        <iframe
          key={`${doc.id}-${citation?.chunkId ?? ''}`}
          title={doc.title}
          src={documentFileUrl(doc.id, citation?.pageNumber)}
          className="h-full w-full bg-subtle"
        />
      );
    }
    const isSheet = isSpreadsheet(doc);
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-subtle p-8 text-center text-sm text-fg-subtle">
        <p>{isSheet ? t.document.sheetNoPreview : t.document.wordNoPreview}</p>
        <Button
          onClick={() => {
            onModeChange('text');
          }}
        >
          {isSheet ? t.document.showTable : t.document.showText}
        </Button>
      </div>
    );
  }
  return (
    <div className="h-full overflow-y-auto bg-subtle">
      <PaperText doc={doc} units={units} citation={citation} range={range} markRef={markRef} />
    </div>
  );
}

function isSpreadsheet(doc: DocumentSummary): boolean {
  const kind = fileKind(doc.mimeType);
  return kind === 'XLSX' || kind === 'CSV';
}

const paper =
  'mx-auto w-full max-w-[72ch] rounded-[3px] border border-line bg-surface px-6 py-7 shadow-[0_1px_3px_rgb(20_30_50/0.08)] sm:px-10 sm:py-9';

function PaperText({
  doc,
  units,
  citation,
  range,
  markRef,
}: {
  doc: DocumentSummary;
  units: UnitsState;
  citation: Citation | null;
  range: Range | null;
  markRef: RefObject<HTMLElement | null>;
}) {
  const { t } = useI18n();
  if (units.status !== 'ready') {
    const text =
      units.status === 'idle'
        ? t.document.textLater
        : units.status === 'loading'
          ? t.document.loadingText
          : units.message;
    return (
      <p
        role={units.status === 'error' ? 'alert' : undefined}
        className={`p-6 text-sm ${units.status === 'error' ? 'text-danger' : 'text-fg-subtle'}`}
      >
        {text}
      </p>
    );
  }

  const render = (u: DocumentUnit) => {
    const cited = citation && range?.unitId === u.id ? { citation, range } : null;
    if (!cited) return u.text;
    return segmentSource(u.text, cited.range, cited.citation.highlight).map((seg, i) =>
      seg.kind === 'quote' ? (
        <mark key={i} ref={markRef} className="bg-mark px-0.5 text-on-mark">
          {seg.text}
        </mark>
      ) : (
        <span key={i} className={seg.kind === 'chunk' ? 'text-fg' : undefined}>
          {seg.text}
        </span>
      ),
    );
  };

  // Spreadsheets: one table per sheet, with the cited rows shaded.
  if (units.units.some((u) => u.sheet)) {
    return (
      <div className="space-y-6 px-3 py-5 sm:px-6">
        {units.units.map((u) =>
          u.sheet ? (
            <SheetView
              key={u.id}
              table={u.sheet}
              textLength={u.text.length}
              cited={citation && range?.unitId === u.id ? { citation, range } : null}
              markRef={markRef}
            />
          ) : null,
        )}
      </div>
    );
  }

  // PDFs: one sheet per page, numbered underneath. Word: one continuous sheet with its
  // section headings, as the document reads.
  if (fileKind(doc.mimeType) === 'PDF') {
    return (
      <div className="space-y-2 px-3 py-5 sm:px-6">
        {units.units.map((u) => (
          <figure key={u.id} className="pb-3">
            <div className={paper}>
              <p className="whitespace-pre-wrap text-[13px] leading-[1.75] text-fg-muted">
                {render(u)}
              </p>
            </div>
            <figcaption className="mt-2 text-center text-[11px] text-fg-subtle">
              {t.document.page(u.pageNumber ?? '')}
            </figcaption>
          </figure>
        ))}
      </div>
    );
  }
  return (
    <div className="px-3 py-5 sm:px-6">
      <div className={paper}>
        {units.units.map((u) => (
          <section key={u.id} className="mb-6 last:mb-0">
            {u.headingPath && u.headingPath.length > 0 && (
              <h3 className="mb-2 text-sm font-semibold text-fg">{u.headingPath.at(-1)}</h3>
            )}
            <p className="whitespace-pre-wrap text-[13px] leading-[1.75] text-fg-muted">
              {render(u)}
            </p>
          </section>
        ))}
      </div>
    </div>
  );
}

/**
 * One sheet as a table: spreadsheet row numbers on the left, the header labels on
 * top. Rows in the cited chunk are shaded and rows holding the quote are marked.
 */
function SheetView({
  table,
  textLength,
  cited,
  markRef,
}: {
  table: SheetTable;
  textLength: number;
  cited: { citation: Citation; range: Range } | null;
  markRef: RefObject<HTMLElement | null>;
}) {
  const { t } = useI18n();
  const marks = rowMarks(
    table,
    textLength,
    cited?.range ?? null,
    cited?.citation.highlight ?? null,
  );
  const quoteRow = marks.indexOf('quote');
  const scrollTo = quoteRow !== -1 ? quoteRow : marks.indexOf('chunk');

  return (
    <figure>
      {table.name !== null && (
        <figcaption className="mb-2 text-xs font-medium text-fg-subtle">{table.name}</figcaption>
      )}
      <div className="overflow-x-auto rounded-[3px] border border-line bg-surface shadow-[0_1px_3px_rgb(20_30_50/0.08)]">
        <table className="w-full border-collapse text-left text-[12.5px] leading-snug">
          <thead className="bg-subtle text-fg">
            <tr>
              <th
                scope="col"
                className="w-12 border-b border-line px-2 py-1.5 text-right font-medium text-fg-subtle"
              >
                {t.document.rowHeader}
              </th>
              {table.columns.map((column, i) => (
                <th
                  key={i}
                  scope="col"
                  className="border-b border-l border-line px-2 py-1.5 font-semibold"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((cells, i) => {
              const mark = marks[i] ?? null;
              const tone =
                mark === 'quote'
                  ? 'bg-mark text-on-mark'
                  : mark === 'chunk'
                    ? 'bg-accent-soft text-fg'
                    : 'text-fg-muted';
              return (
                <tr
                  key={i}
                  ref={
                    i === scrollTo
                      ? (el) => {
                          markRef.current = el;
                        }
                      : undefined
                  }
                  className={`border-b border-line last:border-b-0 ${tone}`}
                >
                  <th
                    scope="row"
                    className={`px-2 py-1 text-right font-normal tabular-nums ${mark ? '' : 'text-fg-faint'}`}
                  >
                    {table.rowNumbers[i]}
                  </th>
                  {cells.map((cell, j) => (
                    <td key={j} className="border-l border-line px-2 py-1 align-top">
                      {cell}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
