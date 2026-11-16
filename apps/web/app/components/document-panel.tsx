'use client';

import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { ApiError, listDocuments, uploadDocument } from '../../lib/api';
import type { DocumentStatus, DocumentSummary } from '../../lib/types';

const ACCEPT =
  '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const POLL_MS = 1500;

const STATUS_STYLE: Record<DocumentStatus, string> = {
  queued: 'bg-slate-100 text-slate-700',
  processing: 'bg-amber-100 text-amber-800',
  ready: 'bg-emerald-100 text-emerald-800',
  failed: 'bg-red-100 text-red-800',
};

interface Props {
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
}

export function DocumentPanel({ selected, onToggle }: Props) {
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      const { documents: docs } = await listDocuments();
      setDocuments(docs);
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Poll while anything is still being processed.
  const pending = documents.some((d) => d.status === 'queued' || d.status === 'processing');
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [pending, refresh]);

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setMessage(null);
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      try {
        await uploadDocument(file);
      } catch (err) {
        if (err instanceof ApiError && err.code === 'conflict') {
          errors.push(`${file.name}: already uploaded`);
        } else {
          errors.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    setUploading(false);
    if (errors.length > 0) setMessage({ tone: 'error', text: errors.join(' · ') });
    if (inputRef.current) inputRef.current.value = '';
    await refresh();
  }

  function onDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    setDragging(false);
    void upload(e.dataTransfer.files);
  }

  return (
    <section aria-labelledby="documents-heading" className="flex flex-col gap-4">
      <h2
        id="documents-heading"
        className="text-sm font-semibold uppercase tracking-wide text-slate-500"
      >
        Documents
      </h2>

      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => {
          setDragging(false);
        }}
        onDrop={onDrop}
        className={`flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed px-4 py-6 text-center text-sm transition ${
          dragging
            ? 'border-indigo-500 bg-indigo-50'
            : 'border-slate-300 bg-white hover:border-slate-400'
        }`}
      >
        <span className="font-medium text-slate-700">
          {uploading ? 'Uploading…' : 'Drop PDF or DOCX files here'}
        </span>
        <span className="text-slate-500">or click to choose</span>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          className="sr-only"
          disabled={uploading}
          onChange={(e) => void upload(e.target.files)}
        />
      </label>

      {message && (
        <p
          role={message.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-md px-3 py-2 text-sm ${
            message.tone === 'error' ? 'bg-red-50 text-red-800' : 'bg-slate-100 text-slate-700'
          }`}
        >
          {message.text}
        </p>
      )}

      {documents.length === 0 ? (
        <p className="text-sm text-slate-500">No documents yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {documents.map((doc) => (
            <li key={doc.id} className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  aria-label={`Limit questions to ${doc.title}`}
                  className="mt-1"
                  checked={selected.has(doc.id)}
                  disabled={doc.status !== 'ready'}
                  onChange={() => {
                    onToggle(doc.id);
                  }}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900" title={doc.filename}>
                    {doc.title}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {doc.mimeType === 'application/pdf' ? 'PDF' : 'DOCX'}
                    {doc.pageCount ? ` · ${doc.pageCount} pages` : ''}
                    {doc.language ? ` · ${doc.language.toUpperCase()}` : ''}
                  </p>
                  {doc.error && <p className="mt-1 text-xs text-red-700">{doc.error}</p>}
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[doc.status]}`}
                >
                  {doc.status}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {selected.size > 0 && (
        <p className="text-xs text-slate-500">
          Questions are limited to {selected.size} selected document{selected.size > 1 ? 's' : ''}.
        </p>
      )}
    </section>
  );
}
