'use client';

import {
  FileSearch,
  FileText,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  MonitorX,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type { AuthUser } from '../../lib/types';

export type View = 'dashboard' | 'documents' | 'security';

interface Props {
  view: View;
  onNavigate: (view: View) => void;
  chatOpen: boolean;
  onToggleChat: () => void;
  documentCount: number;
  /** Small screens: the sidebar is an overlay drawer. */
  mobileOpen: boolean;
  onCloseMobile: () => void;
  user: AuthUser | null;
  onLogout: () => void;
  onLogoutEverywhere: () => void;
}

const NAV: { id: View; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'documents', label: 'My Documents', icon: FileText },
  { id: 'security', label: 'Security', icon: ShieldCheck },
];

export function Sidebar({
  view,
  onNavigate,
  chatOpen,
  onToggleChat,
  documentCount,
  mobileOpen,
  onCloseMobile,
  user,
  onLogout,
  onLogoutEverywhere,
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

        <div className="border-t border-line px-3 py-3">
          <div className="flex items-center gap-3 px-2 py-1">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan-500 to-blue-600 text-xs font-semibold text-white"
              aria-hidden="true"
            >
              {initials(user?.displayName ?? '')}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-sm font-medium text-slate-200">
                {user?.displayName ?? '…'}
              </p>
              <p className="truncate text-xs text-slate-500" title={user?.email}>
                {user?.kind === 'guest' ? guestExpiry(user.expiresAt) : (user?.email ?? '')}
              </p>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onLogout}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-line px-2 py-1.5 text-xs font-medium text-slate-300 transition hover:border-line-strong hover:bg-ink-800 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
            {user?.kind === 'guest' ? (
              <a
                href="/signup"
                className="flex items-center justify-center gap-1.5 rounded-lg border border-accent/40 px-2 py-1.5 text-xs font-medium text-accent transition hover:bg-cyan-400/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Sign up
              </a>
            ) : (
              <button
                type="button"
                onClick={onLogoutEverywhere}
                title="End your sessions on every device"
                className="flex items-center justify-center gap-1.5 rounded-lg border border-line px-2 py-1.5 text-xs font-medium text-slate-400 transition hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                <MonitorX className="h-3.5 w-3.5" />
                All devices
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0], parts.at(-1)] : [parts[0]];
  return (
    letters
      .map((p) => (p ? Array.from(p)[0] : ''))
      .join('')
      .toUpperCase() || '?'
  );
}

function guestExpiry(expiresAt: string | null): string {
  if (!expiresAt) return 'Guest session';
  const hours = Math.max(0, Math.round((new Date(expiresAt).getTime() - Date.now()) / 3_600_000));
  return `Guest · deleted in ${hours <= 1 ? 'under an hour' : `${String(hours)} h`}`;
}
