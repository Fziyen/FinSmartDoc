'use client';

import { ArrowLeft, Menu, MessageSquareText, Search } from 'lucide-react';
import { IconButton, Switch } from './ui';

interface Props {
  title: string;
  onBack: (() => void) | null;
  query: string;
  onQuery: (q: string) => void;
  previewOn: boolean;
  onPreview: (on: boolean) => void;
  chatOpen: boolean;
  onToggleChat: () => void;
  onOpenMenu: () => void;
}

export function Topbar({
  title,
  onBack,
  query,
  onQuery,
  previewOn,
  onPreview,
  chatOpen,
  onToggleChat,
  onOpenMenu,
}: Props) {
  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line bg-ink-950/80 px-4 backdrop-blur sm:px-6">
      <IconButton aria-label="Open menu" className="md:hidden" onClick={onOpenMenu}>
        <Menu className="h-5 w-5" />
      </IconButton>
      {onBack && (
        <button
          type="button"
          aria-label="Back to overview"
          onClick={onBack}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line text-slate-300 hover:border-line-strong hover:bg-ink-800"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
      )}
      <h1 className="min-w-0 truncate text-lg font-medium text-slate-100">{title}</h1>

      <div className="ml-auto flex items-center gap-2">
        <label className="relative hidden lg:block">
          <span className="sr-only">Search documents</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={query}
            onChange={(e) => {
              onQuery(e.target.value);
            }}
            placeholder="Search documents"
            className="w-64 rounded-lg border border-line bg-ink-900 py-2 pl-9 pr-3 text-sm text-slate-200 placeholder:text-slate-500 focus:border-accent/60 focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
        </label>
        <Switch checked={previewOn} onChange={onPreview} label="Preview" />
        <IconButton
          aria-label={chatOpen ? 'Hide Document Intelligence' : 'Show Document Intelligence'}
          aria-pressed={chatOpen}
          onClick={onToggleChat}
          className={chatOpen ? 'text-accent' : ''}
        >
          <MessageSquareText className="h-[18px] w-[18px]" />
        </IconButton>
      </div>
    </header>
  );
}
