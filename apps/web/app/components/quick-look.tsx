'use client';

import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { fileKind } from '../../lib/format';
import type { DocumentSummary } from '../../lib/types';
import {
  DocumentBody,
  ViewModeToggle,
  defaultMode,
  useDocumentContent,
  type ViewMode,
} from './document-body';
import { FileActions } from './document-view';
import { useI18n } from './i18n';
import { FileTile, IconButton } from './ui';

interface Props {
  /** The documents that can be flipped through, in list order. */
  documents: DocumentSummary[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  /** Open the current document in the full viewer. */
  onOpen: (doc: DocumentSummary) => void;
}

/**
 * A floating preview window over the list, in the spirit of a desktop Quick Look:
 * Space or Esc closes it, the arrow keys move between documents. Built on <dialog>, so
 * focus stays inside while it is open and returns to the list afterwards.
 */
export function QuickLook({ documents, index, onIndex, onClose, onOpen }: Props) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  const doc = documents[index];
  const count = documents.length;

  useEffect(() => {
    const dialog = ref.current;
    // Return focus to whatever opened the preview (the row or its eye button).
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      dialog?.close();
      opener?.focus();
    };
  }, []);

  if (!doc) return null;
  const go = (delta: number) => {
    onIndex((index + delta + count) % count);
  };

  function onKeyDown(e: KeyboardEvent<HTMLDialogElement>) {
    const target = e.target as HTMLElement;
    const typing = target.closest('button, select, input, textarea, a, [role="tab"]');
    if (e.key === 'ArrowRight' && count > 1) {
      e.preventDefault();
      go(1);
    } else if (e.key === 'ArrowLeft' && count > 1) {
      e.preventDefault();
      go(-1);
    } else if (e.key === ' ' && !typing) {
      e.preventDefault();
      onClose();
    }
  }

  return (
    <dialog
      ref={ref}
      aria-label={t.quickLook.label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={onKeyDown}
      onClick={(e) => {
        // A click on the dimmed backdrop (the dialog element itself) closes it.
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-auto h-[min(88vh,60rem)] w-[min(68rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-line-strong bg-surface p-0 text-fg shadow-2xl backdrop:bg-black/45"
    >
      <div className="flex h-full flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-canvas px-2 sm:px-3">
          <IconButton aria-label={t.common.close} onClick={onClose}>
            <X className="h-4 w-4" />
          </IconButton>
          <div className="flex min-w-0 flex-1 items-center justify-center gap-2.5">
            <FileTile kind={fileKind(doc.mimeType)} />
            <span className="truncate text-sm font-medium" title={doc.filename}>
              {doc.title}
            </span>
          </div>
          {count > 1 && (
            <div className="flex items-center">
              <IconButton
                aria-label={t.quickLook.previous}
                onClick={() => {
                  go(-1);
                }}
              >
                <ChevronLeft className="h-4 w-4" />
              </IconButton>
              <span className="w-14 text-center text-xs tabular-nums text-fg-subtle">
                {t.quickLook.position(index + 1, count)}
              </span>
              <IconButton
                aria-label={t.quickLook.next}
                onClick={() => {
                  go(1);
                }}
              >
                <ChevronRight className="h-4 w-4" />
              </IconButton>
            </div>
          )}
        </header>
        <QuickLookBody key={doc.id} doc={doc} onOpen={onOpen} />
        <p className="hidden shrink-0 border-t border-line bg-canvas px-4 py-1.5 text-center text-[11px] text-fg-faint sm:block">
          {t.quickLook.hint}
        </p>
      </div>
    </dialog>
  );
}

/** Keyed by document, so mode and loaded text reset when flipping to the next one. */
function QuickLookBody({
  doc,
  onOpen,
}: {
  doc: DocumentSummary;
  onOpen: (doc: DocumentSummary) => void;
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState<ViewMode>(defaultMode(doc, null));
  const content = useDocumentContent(doc, null);
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-1.5">
        <ViewModeToggle mode={mode} onChange={setMode} />
        <div className="flex items-center gap-1">
          <FileActions doc={doc} />
          <button
            type="button"
            onClick={() => {
              onOpen(doc);
            }}
            className="focus-ring ml-1 inline-flex h-8 items-center rounded-md bg-accent px-3 text-sm font-medium text-on-accent hover:bg-accent-hover"
          >
            {t.quickLook.open}
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <DocumentBody
          doc={doc}
          mode={mode}
          onModeChange={setMode}
          citation={null}
          content={content}
        />
      </div>
    </>
  );
}
