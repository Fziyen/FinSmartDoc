'use client';

import { Maximize2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fileKind } from '../../lib/format';
import type { Citation, DocumentSummary } from '../../lib/types';
import {
  DocumentBody,
  ViewModeToggle,
  defaultMode,
  useDocumentContent,
  type ViewMode,
} from './document-body';
import { useI18n } from './i18n';
import { FileTile, IconButton } from './ui';

/** More panes than this get too narrow to read on a laptop screen. */
export const MAX_SIDE_BY_SIDE = 3;

interface Props {
  documents: DocumentSummary[];
  /** Every document the user can open, for the "add a document" picker. */
  library: DocumentSummary[];
  citation: Citation | null;
  onAdd: (id: string) => void;
  onClose: (id: string) => void;
  onOpenSingle: (doc: DocumentSummary) => void;
}

/** Several documents next to each other, each with its own viewer and mode. */
export function DocumentCompare({
  documents,
  library,
  citation,
  onAdd,
  onClose,
  onOpenSingle,
}: Props) {
  const { t } = useI18n();
  const open = new Set(documents.map((d) => d.id));
  const addable = library.filter((d) => !open.has(d.id));
  const cols = documents.length >= 3 ? 'lg:grid-cols-2 xl:grid-cols-3' : 'lg:grid-cols-2';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-fg">{t.compare.title}</h2>
          <p className="text-sm text-fg-subtle">{t.compare.subtitle(documents.length)}</p>
        </div>
        {documents.length < MAX_SIDE_BY_SIDE && addable.length > 0 && (
          <label className="text-sm">
            <span className="sr-only">{t.compare.add}</span>
            <select
              value=""
              onChange={(e) => {
                if (e.target.value) onAdd(e.target.value);
              }}
              className="focus-ring h-8 max-w-[16rem] rounded-md border border-line-strong bg-surface px-2 text-sm text-fg focus:outline-none"
            >
              <option value="">{t.compare.add}</option>
              {addable.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className={`grid gap-3 ${cols}`}>
        {documents.map((doc) => (
          <ComparePane
            key={doc.id}
            doc={doc}
            citation={citation?.documentId === doc.id ? citation : null}
            onClose={() => {
              onClose(doc.id);
            }}
            onOpenSingle={() => {
              onOpenSingle(doc);
            }}
          />
        ))}
      </div>
    </div>
  );
}

function ComparePane({
  doc,
  citation,
  onClose,
  onOpenSingle,
}: {
  doc: DocumentSummary;
  citation: Citation | null;
  onClose: () => void;
  onOpenSingle: () => void;
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState<ViewMode>(defaultMode(doc, citation));
  const content = useDocumentContent(doc, citation);

  useEffect(() => {
    setMode(defaultMode(doc, citation));
  }, [citation, doc]);

  return (
    <section
      aria-label={doc.title}
      className="flex h-[72vh] min-h-[420px] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-soft"
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
        <FileTile kind={fileKind(doc.mimeType)} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg" title={doc.filename}>
          {doc.title}
        </span>
        <IconButton aria-label={t.compare.openSingle(doc.title)} onClick={onOpenSingle}>
          <Maximize2 className="h-3.5 w-3.5" />
        </IconButton>
        <IconButton aria-label={t.compare.close(doc.title)} onClick={onClose}>
          <X className="h-4 w-4" />
        </IconButton>
      </header>
      <div className="shrink-0 border-b border-line px-3 py-1.5">
        <ViewModeToggle mode={mode} onChange={setMode} />
      </div>
      <div className="min-h-0 flex-1">
        <DocumentBody
          doc={doc}
          mode={mode}
          onModeChange={setMode}
          citation={citation}
          content={content}
        />
      </div>
    </section>
  );
}
