'use client';

import { useState } from 'react';
import type { Citation } from '../lib/types';
import { AskPanel } from './components/ask-panel';
import { DocumentPanel } from './components/document-panel';
import { SourceViewer } from './components/source-viewer';

export default function HomePage() {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [citation, setCitation] = useState<Citation | null>(null);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:py-8">
      <header className="mb-6">
        <h1 className="text-xl font-semibold text-slate-900">FinSmartDoc</h1>
        <p className="text-sm text-slate-500">
          Ask questions about your business documents. Every answer cites its sources.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)_minmax(0,1fr)]">
        <DocumentPanel selected={selected} onToggle={toggle} />
        <AskPanel documentIds={[...selected]} activeCitation={citation} onCite={setCitation} />
        <SourceViewer
          citation={citation}
          onClose={() => {
            setCitation(null);
          }}
        />
      </div>
    </div>
  );
}
