'use client';

import { Columns2, Eye, Trash2, Upload } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { fileKind, formatBytes, formatRelativeTime } from '../../lib/format';
import type { Messages } from '../../lib/i18n';
import type { DocumentStatus, DocumentSummary } from '../../lib/types';
import { useI18n } from './i18n';
import { Button, FileTile, IconButton, Panel, PanelHeader, Segmented, StatusBadge } from './ui';

const ACCEPT = [
  '.pdf',
  '.docx',
  '.xlsx',
  '.csv',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
].join(',');

type Filter = 'all' | 'ready' | 'in-progress' | 'failed';

const FILTERS: {
  id: Filter;
  label: (t: Messages) => string;
  match: (s: DocumentStatus) => boolean;
}[] = [
  { id: 'all', label: (t) => t.table.filterAll, match: () => true },
  { id: 'ready', label: (t) => t.status.ready, match: (s) => s === 'ready' },
  {
    id: 'in-progress',
    label: (t) => t.status.processing,
    match: (s) => s === 'queued' || s === 'processing',
  },
  { id: 'failed', label: (t) => t.status.failed, match: (s) => s === 'failed' },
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
  /** Floating preview of one document; the list is what arrow keys flip through. */
  onQuickLook: (doc: DocumentSummary, list: DocumentSummary[]) => void;
  /** Open the ticked documents next to each other. */
  onCompare: (ids: string[]) => void;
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
  onQuickLook,
  onCompare,
}: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const { t, locale } = useI18n();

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
        subtitle={subtitle ?? (scope.size ? t.table.limitedTo(scope.size) : t.table.tickToLimit)}
        actions={
          <>
            {scope.size >= 2 && (
              <Button
                onClick={() => {
                  onCompare(
                    documents
                      .filter((d) => scope.has(d.id))
                      .map((d) => d.id)
                      .slice(0, 3),
                  );
                }}
              >
                <Columns2 className="h-3.5 w-3.5" />
                {t.table.sideBySide(Math.min(scope.size, 3))}
              </Button>
            )}
            {onShowAll && documents.length > (limit ?? Infinity) && (
              <Button variant="ghost" onClick={onShowAll}>
                {t.table.viewAll(documents.length)}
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
              {uploading ? t.table.uploading : t.table.upload}
            </Button>
          </>
        }
      />

      {!limit && (
        <div className="px-4 pb-3">
          <Segmented
            label={t.table.filterByStatus}
            value={filter}
            onChange={setFilter}
            options={FILTERS.map((f) => ({
              id: f.id,
              label: (
                <>
                  {f.label(t)}{' '}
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
            {t.table.dropFiles}
          </div>
        )}

        {documents.length === 0 ? (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="focus-ring flex w-full flex-col items-center gap-1 px-6 py-12 text-center hover:bg-subtle/50"
          >
            <span className="text-sm font-medium text-fg">
              {loading ? t.table.loading : t.table.empty}
            </span>
            {!loading && <span className="text-xs text-fg-subtle">{t.table.emptyHint}</span>}
          </button>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-left text-sm">
              <thead className="text-xs font-medium text-fg-subtle">
                <tr className="border-b border-line bg-subtle/40">
                  <th scope="col" className="w-10 py-2 pl-4">
                    <span className="sr-only">{t.table.limitQuestions}</span>
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t.table.name}
                  </th>
                  <th scope="col" className="hidden w-28 py-2 pr-3 font-medium sm:table-cell">
                    {t.table.status}
                  </th>
                  <th
                    scope="col"
                    className="hidden w-20 py-2 pr-3 text-right font-medium md:table-cell"
                  >
                    {t.table.passages}
                  </th>
                  <th
                    scope="col"
                    className="hidden w-20 py-2 pr-3 text-right font-medium md:table-cell"
                  >
                    {t.table.size}
                  </th>
                  <th scope="col" className="hidden w-28 py-2 pr-3 font-medium xl:table-cell">
                    {t.table.uploadedAt}
                  </th>
                  <th scope="col" className="w-20 py-2 pr-3">
                    <span className="sr-only">{t.table.actions}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {visible.map((d) => (
                  <tr key={d.id} className="hover:bg-subtle/50">
                    <td className="py-2.5 pl-4 align-middle">
                      <input
                        type="checkbox"
                        aria-label={t.table.limitQuestionsTo(d.title)}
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
                        onKeyDown={(e) => {
                          // Space previews, as in a desktop file browser; Enter opens.
                          if (e.key === ' ') {
                            e.preventDefault();
                            onQuickLook(d, visible);
                          }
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
                              <span className="ml-1.5 text-xs text-fg-subtle">
                                {t.table.sample}
                              </span>
                            )}
                          </span>
                          <span className="block truncate text-xs text-fg-subtle">
                            {[
                              d.language?.toUpperCase(),
                              d.pageCount ? t.table.pages(d.pageCount) : null,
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
                      {formatBytes(d.sizeBytes, locale)}
                    </td>
                    <td className="hidden whitespace-nowrap py-2.5 pr-3 text-fg-subtle xl:table-cell">
                      {formatRelativeTime(d.createdAt, t.time, locale)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex justify-end">
                        <IconButton
                          aria-label={t.table.quickLook(d.title)}
                          onClick={() => {
                            onQuickLook(d, visible);
                          }}
                        >
                          <Eye className="h-4 w-4" />
                        </IconButton>
                        <IconButton
                          aria-label={
                            d.isOwner
                              ? t.table.deleteDoc(d.title)
                              : d.isSample
                                ? t.table.sampleCannotDelete(d.title)
                                : t.table.ownerOnly(d.title)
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
                      {t.table.noMatch}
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
