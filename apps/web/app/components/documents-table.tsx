'use client';

import { Trash2, Upload } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { fileKind, formatBytes, formatRelativeTime } from '../../lib/format';
import type { DocumentStatus, DocumentSummary } from '../../lib/types';
import { Button, FileTile, IconButton, Panel, PanelHeader, Segmented, StatusBadge } from './ui';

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
  /** Limit the number of rows (the overview shows the most recent ones). */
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
            ? `Questions are limited to the ${String(scope.size)} ticked document${scope.size > 1 ? 's' : ''}`
            : 'Tick documents to ask about only those')
        }
        actions={
          <>
            {onShowAll && documents.length > (limit ?? Infinity) && (
              <Button variant="ghost" onClick={onShowAll}>
                View all {documents.length}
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
              <Upload className="h-3.5 w-3.5" />
              {uploading ? 'Uploading…' : 'Upload'}
            </Button>
          </>
        }
      />

      {!limit && (
        <div className="px-4 pb-3">
          <Segmented
            label="Filter by status"
            value={filter}
            onChange={setFilter}
            options={FILTERS.map((f) => ({
              id: f.id,
              label: (
                <>
                  {f.label}{' '}
                  <span className="tabular-nums text-fg-faint">
                    {documents.filter((d) => f.match(d.status)).length}
                  </span>
                </>
              ),
            }))}
          />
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
          <div className="absolute inset-0 z-10 flex items-center justify-center border border-dashed border-accent bg-surface/95 text-sm font-medium text-accent">
            Drop PDF or Word files to upload
          </div>
        )}

        {documents.length === 0 ? (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="focus-ring flex w-full flex-col items-center gap-1 px-6 py-12 text-center hover:bg-subtle/50"
          >
            <span className="text-sm font-medium text-fg">
              {loading ? 'Loading documents…' : 'No documents yet'}
            </span>
            {!loading && (
              <span className="text-xs text-fg-subtle">
                Upload a PDF or Word (.docx) file up to 25 MB, or drop files here.
              </span>
            )}
          </button>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-left text-sm">
              <thead className="text-xs font-medium text-fg-subtle">
                <tr className="border-b border-line bg-subtle/40">
                  <th scope="col" className="w-10 py-2 pl-4">
                    <span className="sr-only">Limit questions</span>
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Name
                  </th>
                  <th scope="col" className="hidden w-28 py-2 pr-3 font-medium sm:table-cell">
                    Status
                  </th>
                  <th
                    scope="col"
                    className="hidden w-20 py-2 pr-3 text-right font-medium md:table-cell"
                  >
                    Passages
                  </th>
                  <th
                    scope="col"
                    className="hidden w-20 py-2 pr-3 text-right font-medium md:table-cell"
                  >
                    Size
                  </th>
                  <th scope="col" className="hidden w-28 py-2 pr-3 font-medium xl:table-cell">
                    Uploaded
                  </th>
                  <th scope="col" className="w-12 py-2 pr-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {visible.map((d) => (
                  <tr key={d.id} className="hover:bg-subtle/50">
                    <td className="py-2.5 pl-4 align-middle">
                      <input
                        type="checkbox"
                        aria-label={`Limit questions to ${d.title}`}
                        className="h-3.5 w-3.5 accent-accent disabled:opacity-30"
                        checked={scope.has(d.id)}
                        disabled={d.status !== 'ready'}
                        onChange={() => {
                          onToggleScope(d.id);
                        }}
                      />
                    </td>
                    <td className="py-2.5 pr-3">
                      <button
                        type="button"
                        onClick={() => {
                          onOpen(d);
                        }}
                        className="focus-ring group flex w-full min-w-0 items-center gap-3 rounded text-left"
                      >
                        <FileTile kind={fileKind(d.mimeType)} />
                        <span className="min-w-0">
                          <span className="block truncate" title={d.filename}>
                            <span className="font-medium text-fg group-hover:underline">
                              {d.title}
                            </span>
                            {d.isSample && (
                              <span className="ml-1.5 text-xs text-fg-subtle">sample</span>
                            )}
                          </span>
                          <span className="block truncate text-xs text-fg-subtle">
                            {[
                              d.language?.toUpperCase(),
                              d.pageCount ? `${String(d.pageCount)} pages` : null,
                            ]
                              .filter(Boolean)
                              .join(', ') || d.filename}
                            {d.error && <span className="text-danger"> · {d.error}</span>}
                          </span>
                          <span className="mt-1 block sm:hidden">
                            <StatusBadge status={d.status} />
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="hidden py-2.5 pr-3 sm:table-cell">
                      <StatusBadge status={d.status} />
                    </td>
                    <td className="hidden py-2.5 pr-3 text-right tabular-nums text-fg-muted md:table-cell">
                      {d.status === 'ready' ? d.chunkCount : '–'}
                    </td>
                    <td className="hidden py-2.5 pr-3 text-right tabular-nums text-fg-muted md:table-cell">
                      {formatBytes(d.sizeBytes)}
                    </td>
                    <td className="hidden whitespace-nowrap py-2.5 pr-3 text-fg-subtle xl:table-cell">
                      {formatRelativeTime(d.createdAt)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex justify-end">
                        <IconButton
                          aria-label={
                            d.isOwner
                              ? `Delete ${d.title}`
                              : d.isSample
                                ? `${d.title} is a shared sample and cannot be deleted`
                                : `Only the owner can delete ${d.title}`
                          }
                          className="hover:text-danger"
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
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-fg-subtle">
                      No documents match the filter.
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
