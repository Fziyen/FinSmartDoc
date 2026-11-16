'use client';

import { FileSearch, PanelRight } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, deleteDocument, listDocuments, uploadDocument } from '../lib/api';
import type { Citation, DocumentSummary } from '../lib/types';
import { AskPanel } from './components/ask-panel';
import { ConfirmDialog } from './components/confirm-dialog';
import { DocumentsTable } from './components/documents-table';
import { PreviewPane } from './components/preview-pane';
import { StatCards } from './components/stat-cards';
import { Toasts, type Toast } from './components/toasts';
import { Switch } from './components/ui';

const POLL_MS = 1500;
const PREVIEW_KEY = 'finsmartdoc.preview';

function readPreviewPreference(): boolean {
  try {
    return localStorage.getItem(PREVIEW_KEY) !== 'off';
  } catch {
    return true;
  }
}

export default function DashboardPage() {
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [citation, setCitation] = useState<Citation | null>(null);
  const [previewOpen, setPreviewOpen] = useState(true);
  const [scope, setScope] = useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<DocumentSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  const notify = useCallback((tone: Toast['tone'], message: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, tone, message }]);
    setTimeout(() => {
      setToasts((t) => t.filter((x) => x.id !== id));
    }, 5000);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const { documents: docs } = await listDocuments();
      setDocuments(docs);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    setPreviewOpen(readPreviewPreference());
    void refresh();
  }, [refresh]);

  const pending = documents.some((d) => d.status === 'queued' || d.status === 'processing');
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [pending, refresh]);

  // Pick up changes made elsewhere (another tab, the API) when the user comes back.
  useEffect(() => {
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  function setPreview(open: boolean) {
    setPreviewOpen(open);
    try {
      localStorage.setItem(PREVIEW_KEY, open ? 'on' : 'off');
    } catch {
      // Storage may be unavailable (private mode); the toggle still works for this visit.
    }
  }

  async function upload(files: File[]) {
    setUploading(true);
    let ok = 0;
    for (const file of files) {
      try {
        await uploadDocument(file);
        ok++;
      } catch (err) {
        notify(
          'error',
          err instanceof ApiError && err.code === 'conflict'
            ? `${file.name} is already in your library`
            : `${file.name}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    setUploading(false);
    if (ok)
      notify('success', `${ok} document${ok > 1 ? 's' : ''} uploaded and queued for processing`);
    await refresh();
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleting(true);
    try {
      await deleteDocument(target.id);
      setDocuments((docs) => docs.filter((d) => d.id !== target.id));
      setScope((s) => {
        const next = new Set(s);
        next.delete(target.id);
        return next;
      });
      if (selectedId === target.id) {
        setSelectedId(null);
        setCitation(null);
      }
      notify('success', `Deleted ${target.title}`);
    } catch (err) {
      notify(
        'error',
        `Could not delete ${target.title}: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  }

  const selected = documents.find((d) => d.id === selectedId) ?? null;
  const showPane = previewOpen;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <FileSearch className="h-4 w-4" />
            </span>
            <div className="leading-tight">
              <p className="text-sm font-semibold text-slate-900">FinSmartDoc</p>
              <p className="hidden text-xs text-slate-500 sm:block">
                Document intelligence · FI / EN
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Switch
              checked={previewOpen}
              onChange={setPreview}
              label={previewOpen ? 'Preview on' : 'Preview off'}
            />
            <span className="hidden items-center gap-2 rounded-full border border-slate-200 py-1 pl-1 pr-3 text-xs text-slate-600 sm:flex">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 font-semibold text-slate-600">
                D
              </span>
              Dev user
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] space-y-6 px-4 py-6 sm:px-6">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Overview</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Upload business documents, ask questions in Finnish or English, and check every answer
            against its source.
          </p>
        </div>

        <StatCards documents={documents} />

        <div
          className={`grid gap-6 ${showPane ? 'lg:grid-cols-[minmax(0,1fr)_minmax(380px,44%)]' : 'grid-cols-1'}`}
        >
          <div className="min-w-0 space-y-6">
            <DocumentsTable
              documents={documents}
              loading={loading}
              uploading={uploading}
              selectedId={showPane ? selectedId : null}
              scope={scope}
              onUpload={(files) => void upload(files)}
              onPreview={(doc) => {
                setSelectedId(doc.id);
                setCitation(null);
                setPreview(true);
              }}
              onDelete={setDeleteTarget}
              onToggleScope={(id) => {
                setScope((s) => {
                  const next = new Set(s);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  return next;
                });
              }}
            />
            <AskPanel
              documentIds={[...scope]}
              activeCitation={citation}
              onCite={(c) => {
                setSelectedId(c.documentId);
                setCitation(c);
                setPreview(true);
              }}
            />
          </div>

          {showPane && (
            <aside
              aria-labelledby="preview-heading"
              className={`fixed inset-x-0 bottom-0 top-14 z-40 bg-white lg:sticky lg:top-20 lg:z-auto lg:h-[calc(100vh-6.5rem)] lg:rounded-xl lg:border lg:border-slate-200 lg:shadow-sm ${selected ? '' : 'hidden lg:block'}`}
            >
              <PreviewPane
                document={selected}
                citation={citation?.documentId === selectedId ? citation : null}
                onClose={() => {
                  setSelectedId(null);
                  setCitation(null);
                }}
              />
            </aside>
          )}
        </div>

        {!showPane && (
          <p className="flex items-center gap-1.5 text-xs text-slate-400">
            <PanelRight className="h-3.5 w-3.5" /> Preview is off. Turn it on in the header to see
            documents and citations side by side.
          </p>
        )}
      </main>

      <ConfirmDialog
        open={deleteTarget !== null}
        title={`Delete ${deleteTarget?.title ?? 'document'}?`}
        description="The file, its extracted text and its search index are removed permanently. This cannot be undone."
        confirmLabel="Delete document"
        busy={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          setDeleteTarget(null);
        }}
      />
      <Toasts
        toasts={toasts}
        onDismiss={(id) => {
          setToasts((t) => t.filter((x) => x.id !== id));
        }}
      />
    </div>
  );
}
