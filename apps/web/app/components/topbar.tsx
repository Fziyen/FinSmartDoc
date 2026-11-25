'use client';

import { ArrowLeft, Menu, MessageSquare, Search } from 'lucide-react';
import { useI18n } from './i18n';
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
  const { t } = useI18n();
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 sm:px-5">
      <IconButton aria-label={t.nav.openMenu} className="md:hidden" onClick={onOpenMenu}>
        <Menu className="h-4 w-4" />
      </IconButton>
      {onBack && (
        <IconButton aria-label={t.nav.back} onClick={onBack}>
          <ArrowLeft className="h-4 w-4" />
        </IconButton>
      )}
      <h1 className="min-w-0 truncate text-sm font-medium text-fg">{title}</h1>

      <div className="ml-auto flex items-center gap-1">
        <label className="relative mr-1 hidden lg:block">
          <span className="sr-only">{t.nav.filterDocuments}</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-faint" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              onQuery(e.target.value);
            }}
            placeholder={t.nav.filterByName}
            className="focus-ring h-8 w-56 rounded-md border border-line-strong bg-surface pl-8 pr-2.5 text-sm text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none"
          />
        </label>
        <Switch checked={previewOn} onChange={onPreview} label={t.nav.preview} />
        <IconButton
          aria-label={chatOpen ? t.nav.hideQuestionsPanel : t.nav.showQuestionsPanel}
          aria-pressed={chatOpen}
          onClick={onToggleChat}
          className={chatOpen ? 'bg-subtle text-fg' : ''}
        >
          <MessageSquare className="h-4 w-4" />
        </IconButton>
      </div>
    </header>
  );
}
