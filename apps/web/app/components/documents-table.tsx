'use client';

import { Eye, FileText, Search, Trash2, Upload } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { fileKind, formatBytes, formatRelativeTime } from '../../lib/format';
import type { DocumentStatus, DocumentSummary } from '../../lib/types';
import { Button, Card, CardHeader, StatusBadge } from './ui';

const ACCEPT =
  '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

type Filter = 'all' | 'ready' | 'in-progress' | 'failed';

const FILTERS: { id: Filter; label: string; match: (s: DocumentStatus) => boolean }[] = [
  { id: 'all', label: 'All', match: () => true },
  { id: 'ready', label: 'Ready', match: (s) => s === 'ready' },
  { id: 'in-progress', label: 'Processing', match: (s) => s === 'queued' || s === 'processing' },
  { id: 'failed', label: 'Failed', match: (s) => s === 'failed' },
];

interface Props {
  documents: DocumentSummary[];
  loading: boolean;
  uploading: boolean;
  selectedId: string | null;
  scope: ReadonlySet<string>;
  onUpload: (files: File[]) => void;
  onPreview: (doc: DocumentSummary) => void;
  onDelete: (doc: DocumentSummary) => void;
  onToggleScope: (id: string) => void;
}

export function DocumentsTable({
  documents,
  loading,
  uploading,
  selectedId,
  scope,
  onUpload,
  onPreview,
  onDelete,
  onToggleScope,
}: Props) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const match = FILTERS.find((f) => f.id === filter)?.match ?? (() => true);
  const q = query.trim().toLowerCase();
  const visible = documents.filter(
    (d) =>
      match(d.status) &&
      (!q || d.title.toLowerCase().includes(q) || d.filename.toLowerCase().includes(q)),
  );

  function onDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) onUpload(Array.from(e.dataTransfer.files));
  }

  return (
    <Card className="relative">
      <CardHeader
        id="documents-heading"
        title="Documents"
        subtitle={
          scope.size
            ? `Questions are limited to ${scope.size} selected document${scope.size > 1 ? 's' : ''}`
            : 'Select documents to limit questions to them'
        }
        actions={
          <>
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

      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3">
        <label className="relative min-w-0 flex-1 basis-48">
          <span className="sr-only">Search documents</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
            placeholder="Search by name"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-sm placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <div
          role="tablist"
          aria-label="Filter by status"
          className="flex rounded-lg bg-slate-100 p-0.5"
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
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${filter === f.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
              >
                {f.label} <span className="tabular-nums text-slate-400">{n}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => {
          setDragging(false);
        }}
        onDrop={onDrop}
        className="relative"
      >
        {dragging && (
          <div className="absolute inset-0 z-10 flex items-center justify-center rounded-b-xl border-2 border-dashed border-indigo-400 bg-indigo-50/90 text-sm font-medium text-indigo-700">
            Drop PDF or DOCX files to upload
          </div>
        )}

        {documents.length === 0 ? (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex w-full flex-col items-center gap-2 px-6 py-14 text-center"
          >
            <span className="rounded-full bg-indigo-50 p-3 text-indigo-600">
              <Upload className="h-5 w-5" />
            </span>
            <span className="text-sm font-medium text-slate-900">
              {loading ? 'Loading documents…' : 'Upload your first document'}
            </span>
            <span className="text-xs text-slate-500">
              PDF or DOCX, up to 25 MB. Drag and drop works too.
            </span>
          </button>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-left text-sm">
              <thead className="text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr className="border-b border-slate-100">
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
              <tbody className="divide-y divide-slate-100">
                {visible.map((d) => (
                  <tr
                    key={d.id}
                    className={`group transition ${selectedId === d.id ? 'bg-indigo-50/60' : 'hover:bg-slate-50'}`}
                  >
                    <td className="py-3 pl-5 align-middle">
                      <input
                        type="checkbox"
                        aria-label={`Limit questions to ${d.title}`}
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-40"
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
                          onPreview(d);
                        }}
                        className="flex w-full min-w-0 items-center gap-3 text-left"
                      >
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold ${fileKind(d.mimeType) === 'PDF' ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-600'}`}
                        >
                          {fileKind(d.mimeType)}
                        </span>
                        <span className="min-w-0">
                          <span
                            className="block truncate font-medium text-slate-900"
                            title={d.filename}
                          >
                            {d.title}
                          </span>
                          <span className="block truncate text-xs text-slate-500">
                            {[
                              d.language?.toUpperCase(),
                              d.pageCount ? `${d.pageCount} pages` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ') || d.filename}
                            {d.error && <span className="text-red-600"> · {d.error}</span>}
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
                    <td className="hidden py-3 pr-3 text-right tabular-nums text-slate-600 md:table-cell">
                      {d.status === 'ready' ? d.chunkCount : '—'}
                    </td>
                    <td className="hidden py-3 pr-3 text-right tabular-nums text-slate-600 md:table-cell">
                      {formatBytes(d.sizeBytes)}
                    </td>
                    <td className="hidden whitespace-nowrap py-3 pr-3 text-slate-500 xl:table-cell">
                      {formatRelativeTime(d.createdAt)}
                    </td>
                    <td className="py-3 pr-5">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          className="px-2"
                          aria-label={`Preview ${d.title}`}
                          title="Preview"
                          onClick={() => {
                            onPreview(d);
                          }}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          className="px-2 hover:bg-red-50 hover:text-red-600"
                          aria-label={`Delete ${d.title}`}
                          title={d.isOwner ? 'Delete' : 'Only the owner can delete'}
                          disabled={!d.isOwner}
                          onClick={() => {
                            onDelete(d);
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-500">
                      <FileText className="mx-auto mb-2 h-5 w-5 text-slate-300" />
                      No documents match your search.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Card>
  );
}
