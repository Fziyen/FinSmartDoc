'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  deleteDocument,
  getMe,
  listDocuments,
  logOut,
  logOutEverywhere,
  uploadDocument,
} from '../../lib/api';
import { errorMessage } from '../../lib/i18n';
import type { AuthUser, Citation, DocumentSummary } from '../../lib/types';
import { ChatPanel } from '../components/chat-panel';
import { ConfirmDialog } from '../components/confirm-dialog';
import { DocumentCompare, MAX_SIDE_BY_SIDE } from '../components/document-compare';
import { DocumentView } from '../components/document-view';
import { QuickLook } from '../components/quick-look';
import { DocumentsTable } from '../components/documents-table';
import { useI18n } from '../components/i18n';
import { SecurityView } from '../components/security-view';
import { Sidebar, type View } from '../components/sidebar';
import { StatCards } from '../components/stat-cards';
import { Toasts, type Toast } from '../components/toasts';
import { Topbar } from '../components/topbar';

const POLL_MS = 1500;
const PREVIEW_KEY = 'finsmartdoc.preview';
const CHAT_KEY = 'finsmartdoc.chat';

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === 'on';
  } catch {
    return fallback;
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? 'on' : 'off');
  } catch {
    // Storage can be unavailable (private mode); the setting still applies to this visit.
  }
}

export default function DashboardPage() {
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [view, setView] = useState<View>('dashboard');
  /** Open documents: one is the full viewer, several are shown side by side. */
  const [openIds, setOpenIds] = useState<string[]>([]);
  const [quickLook, setQuickLook] = useState<{ ids: string[]; index: number } | null>(null);
  const [citation, setCitation] = useState<Citation | null>(null);
  const [previewOn, setPreviewOn] = useState(true);
  const [chatOpen, setChatOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<DocumentSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [user, setUser] = useState<AuthUser | null>(null);
  const toastId = useRef(0);
  const { t } = useI18n();

  const notify = useCallback((tone: Toast['tone'], message: string) => {
    const id = ++toastId.current;
    setToasts((list) => [...list, { id, tone, message }]);
    setTimeout(() => {
      setToasts((list) => list.filter((x) => x.id !== id));
    }, 5000);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const { documents: docs } = await listDocuments();
      setDocuments(docs);
    } catch (err) {
      notify('error', errorMessage(t, err));
    } finally {
      setLoading(false);
    }
  }, [notify, t]);

  useEffect(() => {
    setPreviewOn(readFlag(PREVIEW_KEY, true));
    // The chat starts closed on small screens, where it covers the page.
    setChatOpen(readFlag(CHAT_KEY, window.matchMedia('(min-width: 1280px)').matches));
    void refresh();
    void getMe().then(
      (me) => {
        if (me) setUser(me);
        else window.location.replace('/login');
      },
      (err: unknown) => {
        notify('error', err instanceof Error ? err.message : String(err));
      },
    );
  }, [refresh, notify]);

  async function signOut(everywhere: boolean) {
    try {
      await (everywhere ? logOutEverywhere() : logOut());
    } finally {
      // Full navigation drops every document and answer held in memory.
      window.location.replace('/login');
    }
  }

  const pending = documents.some((d) => d.status === 'queued' || d.status === 'processing');
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [pending, refresh]);

  useEffect(() => {
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  function setPreview(on: boolean) {
    setPreviewOn(on);
    writeFlag(PREVIEW_KEY, on);
  }

  function setChat(open: boolean) {
    setChatOpen(open);
    writeFlag(CHAT_KEY, open);
  }

  function openDocument(doc: DocumentSummary, cite: Citation | null = null) {
    // A citation into a document already open side by side keeps the comparison.
    setOpenIds((ids) => (ids.length > 1 && ids.includes(doc.id) ? ids : [doc.id]));
    setCitation(cite);
  }

  function closeDocuments() {
    setOpenIds([]);
    setCitation(null);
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
            ? t.dashboard.alreadyInLibrary(file.name)
            : `${file.name}: ${errorMessage(t, err)}`,
        );
      }
    }
    setUploading(false);
    if (ok) notify('success', t.dashboard.uploaded(ok));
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
      setOpenIds((ids) => ids.filter((id) => id !== target.id));
      if (citation?.documentId === target.id) setCitation(null);
      notify('success', t.dashboard.deleted(target.title));
    } catch (err) {
      notify('error', t.dashboard.deleteFailed(target.title, errorMessage(t, err)));
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  }

  const openDocs = openIds.flatMap((id) => documents.find((d) => d.id === id) ?? []);
  const openDoc = openDocs.length === 1 ? (openDocs[0] ?? null) : null;
  const comparing = openDocs.length > 1;
  const quickLookDocs = quickLook
    ? quickLook.ids.flatMap((id) => documents.find((d) => d.id === id) ?? [])
    : [];
  const title = comparing
    ? t.compare.title
    : openDoc
      ? t.nav.pageDocument
      : view === 'dashboard'
        ? t.nav.overview
        : view === 'security'
          ? t.nav.security
          : t.nav.documents;
  const isGuest = user?.kind === 'guest';
  const tableProps = {
    documents,
    query,
    loading,
    uploading,
    scope,
    onUpload: (files: File[]) => void upload(files),
    onOpen: (doc: DocumentSummary) => {
      openDocument(doc);
    },
    onDelete: setDeleteTarget,
    onQuickLook: (doc: DocumentSummary, list: DocumentSummary[]) => {
      const ids = list.map((d) => d.id);
      setQuickLook({ ids, index: Math.max(0, ids.indexOf(doc.id)) });
    },
    onCompare: (ids: string[]) => {
      setOpenIds(ids);
      setCitation(null);
    },
    onToggleScope: (id: string) => {
      setScope((s) => {
        const next = new Set(s);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
  };

  return (
    <div className="flex h-full overflow-hidden">
      <Sidebar
        view={view}
        onNavigate={(v) => {
          setView(v);
          closeDocuments();
        }}
        chatOpen={chatOpen}
        onToggleChat={() => {
          setChat(!chatOpen);
        }}
        documentCount={documents.length}
        mobileOpen={menuOpen}
        onCloseMobile={() => {
          setMenuOpen(false);
        }}
        user={user}
        onLogout={() => void signOut(false)}
        onLogoutEverywhere={() => void signOut(true)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          title={title}
          onBack={openDocs.length ? closeDocuments : null}
          query={query}
          onQuery={setQuery}
          previewOn={previewOn}
          onPreview={setPreview}
          chatOpen={chatOpen}
          onToggleChat={() => {
            setChat(!chatOpen);
          }}
          onOpenMenu={() => {
            setMenuOpen(true);
          }}
        />

        <div className="flex min-h-0 flex-1">
          <main className="min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
            <div className={`mx-auto space-y-4 ${comparing ? 'max-w-none' : 'max-w-5xl'}`}>
              {isGuest && (
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-accent/15 bg-accent-soft px-4 py-2.5 text-sm text-fg-muted">
                  <p>{t.dashboard.guestBanner}</p>
                  <a
                    href="/signup"
                    className="focus-ring shrink-0 rounded font-medium text-accent hover:underline"
                  >
                    {t.auth.createAccountLink}
                  </a>
                </div>
              )}
              {view === 'security' && !openDocs.length ? (
                <SecurityView
                  user={user}
                  isGuest={isGuest}
                  onLogoutEverywhere={() => void signOut(true)}
                  notify={notify}
                />
              ) : comparing ? (
                <DocumentCompare
                  documents={openDocs}
                  library={documents}
                  citation={citation}
                  onAdd={(id) => {
                    setOpenIds((ids) => [...ids, id].slice(0, MAX_SIDE_BY_SIDE));
                  }}
                  onClose={(id) => {
                    setOpenIds((ids) => ids.filter((x) => x !== id));
                  }}
                  onOpenSingle={(doc) => {
                    setOpenIds([doc.id]);
                  }}
                />
              ) : openDoc ? (
                <DocumentView
                  document={openDoc}
                  citation={citation?.documentId === openDoc.id ? citation : null}
                  previewOn={previewOn}
                  onPreview={setPreview}
                  onDelete={setDeleteTarget}
                />
              ) : view === 'dashboard' ? (
                <>
                  <p className="text-sm text-fg-muted">{t.dashboard.intro}</p>
                  <StatCards documents={documents} />
                  <DocumentsTable
                    {...tableProps}
                    title={t.dashboard.recentDocuments}
                    limit={6}
                    onShowAll={() => {
                      setView('documents');
                    }}
                  />
                </>
              ) : (
                <DocumentsTable {...tableProps} title={t.dashboard.allDocuments} />
              )}
            </div>
          </main>

          {chatOpen && (
            <>
              <button
                type="button"
                aria-label={t.nav.closeQuestionsPanel}
                onClick={() => {
                  setChat(false);
                }}
                className="fixed inset-0 z-30 bg-black/40 xl:hidden"
              />
              <aside
                aria-labelledby="chat-heading"
                className="fixed inset-y-0 right-0 z-40 w-[min(26rem,100vw)] border-l border-line xl:static xl:z-auto xl:w-[24rem] 2xl:w-[26rem]"
              >
                <ChatPanel
                  scopeCount={scope.size}
                  documentIds={[...scope]}
                  activeCitation={citation}
                  onCite={(c) => {
                    const doc = documents.find((d) => d.id === c.documentId);
                    if (doc) openDocument(doc, c);
                    if (!window.matchMedia('(min-width: 1280px)').matches) setChat(false);
                  }}
                  onClose={() => {
                    setChat(false);
                  }}
                />
              </aside>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t.dashboard.deleteTitle(deleteTarget?.title ?? '')}
        description={t.dashboard.deleteBody}
        confirmLabel={t.dashboard.deleteConfirm}
        busy={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          setDeleteTarget(null);
        }}
      />
      {quickLook && quickLookDocs.length > 0 && (
        <QuickLook
          documents={quickLookDocs}
          index={Math.min(quickLook.index, quickLookDocs.length - 1)}
          onIndex={(index) => {
            setQuickLook({ ...quickLook, index });
          }}
          onClose={() => {
            setQuickLook(null);
          }}
          onOpen={(doc) => {
            setQuickLook(null);
            openDocument(doc);
          }}
        />
      )}
      <Toasts
        toasts={toasts}
        onDismiss={(id) => {
          setToasts((list) => list.filter((x) => x.id !== id));
        }}
      />
    </div>
  );
}
