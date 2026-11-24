'use client';

import { Eye, FileText, Trash2, Upload } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { fileKind, formatBytes, formatRelativeTime } from '../../lib/format';
import type { DocumentStatus, DocumentSummary } from '../../lib/types';
import { Button, FileTile, IconButton, Panel, PanelHeader, StatusBadge } from './ui';

const ACCEPT =
  '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

type Filter = 'all' | 'ready' | 'in-progress' | 'failed';

const FILTERS: { id: Filter; label: string; match: (s: DocumentStatus) => boolean }[] = [
  { id: 'all', label: 'All', match: () => true },
  { id: 'ready', label: 'Indexed', match: (s) => s === 'ready' },
  { id: 'in-progress', label: 'Processing', match: (s) => s === 'queued' || s === 'processing' },
  { id: 'failed', label: 'Failed', match: (s) => s === 'failed' },
];

interface Props {
  title: string;
  subtitle?: string;
  documents: DocumentSummary[];
  query: string;
  loading: boolean;
  uploading: boolean;
  scope: ReadonlySet<string>;
  /** Limit the number of rows (dashboard shows the most recent ones). */
  limit?: number;
  onUpload: (files: File[]) => void;
  onOpen: (doc: DocumentSummary) => void;
  onDelete: (doc: DocumentSummary) => void;
  onToggleScope: (id: string) => void;
  onShowAll?: () => void;
}

export function DocumentsTable({
  title,
  subtitle,
  documents,
  query,
  loading,
  uploading,
  scope,
  limit,
  onUpload,
  onOpen,
  onDelete,
  onToggleScope,
  onShowAll,
}: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const match = FILTERS.find((f) => f.id === filter)?.match ?? (() => true);
  const q = query.trim().toLowerCase();
  const filtered = documents.filter(
    (d) =>
      match(d.status) &&
      (!q || d.title.toLowerCase().includes(q) || d.filename.toLowerCase().includes(q)),
  );
  const visible = limit ? filtered.slice(0, limit) : filtered;

  function onDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) onUpload(Array.from(e.dataTransfer.files));
  }

  return (
    <Panel className="relative overflow-hidden">
      <PanelHeader
        title={title}
        subtitle={
          subtitle ??
          (scope.size
            ? `Questions are limited to ${scope.size} selected document${scope.size > 1 ? 's' : ''}`
            : 'Tick documents to limit questions to them')
        }
        actions={
          <>
            {onShowAll && documents.length > (limit ?? Infinity) && (
              <Button variant="ghost" onClick={onShowAll}>
                View all
              </Button>
            )}
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT}
              multiple
              className="sr-only"
              onChange={(e) => {
                if (e.target.files?.length) onUpload(Array.from(e.target.files));
                e.target.value = '';
              }}
            />
            <Button
              variant="primary"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
            >
              <Upload className="h-4 w-4" />
              {uploading ? 'Uploading…' : 'Upload'}
            </Button>
          </>
        }
      />

      {!limit && (
        <div className="px-5 pb-3">
          <div
            role="tablist"
            aria-label="Filter by status"
            className="inline-flex rounded-lg border border-line bg-ink-950/60 p-0.5"
          >
            {FILTERS.map((f) => {
              const n = documents.filter((d) => f.match(d.status)).length;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === f.id}
                  onClick={() => {
                    setFilter(f.id);
                  }}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition ${filter === f.id ? 'bg-ink-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  {f.label} <span className="tabular-nums text-slate-500">{n}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => {
          setDragging(false);
        }}
        onDrop={onDrop}
        className="relative border-t border-line"
      >
        {dragging && (
          <div className="absolute inset-0 z-10 flex items-center justify-center border-2 border-dashed border-accent/70 bg-ink-950/90 text-sm font-medium text-accent">
            Drop PDF or DOCX files to upload
          </div>
        )}

        {documents.length === 0 ? (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex w-full flex-col items-center gap-2 px-6 py-14 text-center"
          >
            <span className="rounded-full bg-cyan-400/10 p-3 text-accent ring-1 ring-accent/20">
              <Upload className="h-5 w-5" />
            </span>
            <span className="text-sm font-medium text-slate-100">
              {loading ? 'Loading documents…' : 'Upload your first document'}
            </span>
            <span className="text-xs text-slate-500">
              PDF or DOCX, up to 25 MB. Drag and drop works too.
            </span>
          </button>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-left text-sm">
              <thead className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                <tr className="border-b border-line">
                  <th scope="col" className="w-12 py-2.5 pl-5">
                    <span className="sr-only">Limit questions</span>
                  </th>
                  <th scope="col" className="py-2.5 pr-3">
                    Name
                  </th>
                  <th scope="col" className="hidden w-32 py-2.5 pr-3 sm:table-cell">
                    Status
                  </th>
                  <th scope="col" className="hidden w-20 py-2.5 pr-3 text-right md:table-cell">
                    Chunks
                  </th>
                  <th scope="col" className="hidden w-24 py-2.5 pr-3 text-right md:table-cell">
                    Size
                  </th>
                  <th scope="col" className="hidden w-28 py-2.5 pr-3 xl:table-cell">
                    Uploaded
                  </th>
                  <th scope="col" className="w-24 py-2.5 pr-5 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {visible.map((d) => (
                  <tr key={d.id} className="transition hover:bg-ink-800/60">
                    <td className="py-3 pl-5 align-middle">
                      <input
                        type="checkbox"
                        aria-label={`Limit questions to ${d.title}`}
                        className="h-4 w-4 rounded border-line-strong bg-ink-800 accent-cyan-500 disabled:opacity-30"
                        checked={scope.has(d.id)}
                        disabled={d.status !== 'ready'}
                        onChange={() => {
                          onToggleScope(d.id);
                        }}
                      />
                    </td>
                    <td className="py-3 pr-3">
                      <button
                        type="button"
                        onClick={() => {
                          onOpen(d);
                        }}
                        className="flex w-full min-w-0 items-center gap-3 text-left"
                      >
                        <FileTile kind={fileKind(d.mimeType)} />
                        <span className="min-w-0">
                          <span
                            className="block truncate font-medium text-slate-100 hover:text-accent"
                            title={d.filename}
                          >
                            {d.title}
                            {d.isSample && (
                              <span className="ml-2 rounded bg-violet-500/15 px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wider text-violet-300">
                                Sample
                              </span>
                            )}
                          </span>
                          <span className="block truncate text-xs text-slate-500">
                            {[
                              d.language?.toUpperCase(),
                              d.pageCount ? `${d.pageCount} pages` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ') || d.filename}
                            {d.error && <span className="text-red-400"> · {d.error}</span>}
                          </span>
                          <span className="mt-1 block sm:hidden">
                            <StatusBadge status={d.status} />
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="hidden py-3 pr-3 sm:table-cell">
                      <StatusBadge status={d.status} />
                    </td>
                    <td className="hidden py-3 pr-3 text-right tabular-nums text-slate-300 md:table-cell">
                      {d.status === 'ready' ? d.chunkCount : '—'}
                    </td>
                    <td className="hidden py-3 pr-3 text-right tabular-nums text-slate-400 md:table-cell">
                      {formatBytes(d.sizeBytes)}
                    </td>
                    <td className="hidden whitespace-nowrap py-3 pr-3 text-slate-500 xl:table-cell">
                      {formatRelativeTime(d.createdAt)}
                    </td>
                    <td className="py-3 pr-5">
                      <div className="flex justify-end gap-1">
                        <IconButton
                          aria-label={`Open ${d.title}`}
                          onClick={() => {
                            onOpen(d);
                          }}
                        >
                          <Eye className="h-4 w-4" />
                        </IconButton>
                        <IconButton
                          aria-label={
                            d.isOwner
                              ? `Delete ${d.title}`
                              : d.isSample
                                ? `${d.title} is a shared sample and cannot be deleted`
                                : `Only the owner can delete ${d.title}`
                          }
                          className="hover:bg-red-500/10 hover:text-red-300"
                          disabled={!d.isOwner}
                          onClick={() => {
                            onDelete(d);
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </IconButton>
                      </div>
                    </td>
                  </tr>
                ))}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-500">
                      <FileText className="mx-auto mb-2 h-5 w-5 text-slate-600" />
                      No documents match your search.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Panel>
  );
}
