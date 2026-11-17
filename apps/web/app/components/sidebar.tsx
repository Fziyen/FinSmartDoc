'use client';

import { FileSearch, FileText, LayoutDashboard, MessageSquareText, X } from 'lucide-react';
import type { ComponentType } from 'react';

export type View = 'dashboard' | 'documents';

interface Props {
  view: View;
  onNavigate: (view: View) => void;
  chatOpen: boolean;
  onToggleChat: () => void;
  documentCount: number;
  /** Small screens: the sidebar is an overlay drawer. */
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV: { id: View; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'documents', label: 'My Documents', icon: FileText },
];

export function Sidebar({
  view,
  onNavigate,
  chatOpen,
  onToggleChat,
  documentCount,
  mobileOpen,
  onCloseMobile,
}: Props) {
  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close menu"
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-line bg-ink-900 transition-transform md:static md:z-auto md:w-60 md:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex h-16 items-center justify-between gap-2 px-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-400 to-blue-600 text-white shadow-[0_0_18px_-4px_rgba(34,211,238,0.7)]">
              <FileSearch className="h-4 w-4" />
            </span>
            <span className="text-[17px] font-semibold tracking-tight text-white">
              FinSmart<span className="text-accent">Doc</span>
            </span>
          </div>
          <button
            type="button"
            aria-label="Close menu"
            onClick={onCloseMobile}
            className="rounded-md p-1 text-slate-400 hover:text-white md:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Main" className="mt-2 flex flex-1 flex-col gap-1 px-3">
          {NAV.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  onNavigate(item.id);
                  onCloseMobile();
                }}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${active ? 'glow-accent bg-gradient-to-r from-cyan-500/15 to-blue-600/10 text-white' : 'text-slate-400 hover:bg-ink-800 hover:text-slate-100'}`}
              >
                <item.icon className={`h-[18px] w-[18px] ${active ? 'text-accent' : ''}`} />
                <span className="flex-1 text-left">{item.label}</span>
                {item.id === 'documents' && (
                  <span className="rounded-md bg-ink-700 px-1.5 py-0.5 text-[11px] tabular-nums text-slate-300">
                    {documentCount}
                  </span>
                )}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={chatOpen}
            onClick={() => {
              onToggleChat();
              onCloseMobile();
            }}
            className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${chatOpen ? 'text-slate-100' : 'text-slate-400'} hover:bg-ink-800 hover:text-slate-100`}
          >
            <MessageSquareText className="h-[18px] w-[18px]" />
            <span className="flex-1 text-left">Document Intelligence</span>
            <span
              className={`h-1.5 w-1.5 rounded-full ${chatOpen ? 'bg-accent' : 'bg-slate-600'}`}
              aria-hidden="true"
            />
          </button>
        </nav>

        <div className="m-3 rounded-xl border border-line bg-ink-850 p-3 text-xs text-slate-400">
          <p className="font-medium text-slate-300">Local workspace</p>
          <p className="mt-1 leading-relaxed">
            Documents stay on your machine: Postgres + pgvector and S3-compatible storage.
          </p>
        </div>

        <div className="flex items-center gap-3 border-t border-line px-5 py-4">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-slate-600 to-slate-700 text-xs font-semibold text-white">
            D
          </span>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-medium text-slate-200">Dev user</p>
            <p className="text-xs text-slate-500">Owner</p>
          </div>
        </div>
      </aside>
    </>
  );
}
