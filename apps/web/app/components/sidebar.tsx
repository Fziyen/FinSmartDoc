'use client';

import { FileText, Home, MessageSquare, Shield, X } from 'lucide-react';
import type { ComponentType } from 'react';
import type { Messages } from '../../lib/i18n';
import type { AuthUser } from '../../lib/types';
import { useI18n } from './i18n';
import { LanguagePicker } from './language-picker';
import { Wordmark } from './logo';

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

const NAV: {
  id: View;
  label: 'overview' | 'documents' | 'security';
  icon: ComponentType<{ className?: string }>;
}[] = [
  { id: 'dashboard', label: 'overview', icon: Home },
  { id: 'documents', label: 'documents', icon: FileText },
  { id: 'security', label: 'security', icon: Shield },
];

const itemClass =
  'focus-ring flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-left';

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
  const { t } = useI18n();
  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          aria-label={t.nav.closeMenu}
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-line bg-canvas transition-transform md:static md:z-auto md:w-56 md:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex h-12 items-center justify-between px-4">
          <Wordmark className="text-[15px]" />
          <button
            type="button"
            aria-label={t.nav.closeMenu}
            onClick={onCloseMobile}
            className="focus-ring rounded p-1 text-fg-subtle hover:text-fg md:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label={t.nav.main} className="mt-2 flex flex-1 flex-col gap-px px-2">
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
                className={`${itemClass} ${active ? 'bg-accent-soft font-medium text-accent' : 'text-fg-muted hover:bg-subtle hover:text-fg'}`}
              >
                <item.icon
                  className={`h-4 w-4 shrink-0 ${active ? 'text-accent' : 'text-fg-subtle'}`}
                />
                <span className="flex-1">{t.nav[item.label]}</span>
                {item.id === 'documents' && (
                  <span className="text-xs tabular-nums text-fg-subtle">{documentCount}</span>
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
            className={`${itemClass} mt-3 text-fg-muted hover:bg-subtle hover:text-fg`}
          >
            <MessageSquare className="h-4 w-4 shrink-0 text-fg-subtle" />
            <span className="flex-1">{chatOpen ? t.nav.hideQuestions : t.nav.askQuestion}</span>
          </button>
        </nav>

        <div className="border-t border-line px-4 py-3 text-sm">
          <p className="truncate font-medium text-fg">{user?.displayName ?? '…'}</p>
          <p className="truncate text-xs text-fg-subtle" title={user?.email}>
            {user?.kind === 'guest' ? guestExpiry(t, user.expiresAt) : (user?.email ?? '')}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs">
            <button
              type="button"
              onClick={onLogout}
              className="focus-ring rounded text-fg-muted hover:text-fg hover:underline"
            >
              {t.nav.signOut}
            </button>
            {user?.kind === 'guest' ? (
              <a
                href="/signup"
                className="focus-ring rounded font-medium text-accent hover:underline"
              >
                {t.auth.createAccountLink}
              </a>
            ) : (
              <button
                type="button"
                onClick={onLogoutEverywhere}
                title={t.nav.signOutEverywhereTitle}
                className="focus-ring rounded text-fg-muted hover:text-fg hover:underline"
              >
                {t.nav.signOutEverywhere}
              </button>
            )}
          </div>
          <LanguagePicker className="mt-3" />
        </div>
      </aside>
    </>
  );
}

function guestExpiry(t: Messages, expiresAt: string | null): string {
  if (!expiresAt) return t.nav.guestAccount;
  const hours = Math.max(0, Math.round((new Date(expiresAt).getTime() - Date.now()) / 3_600_000));
  return t.nav.guestDeletedIn(hours);
}
