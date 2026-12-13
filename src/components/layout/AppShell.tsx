import {
  BookOpen,
  Film,
  Home,
  Library,
  ListMusic,
  Mic,
  Music,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Plus,
  Search,
  Settings,
  Volume2,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { CategoryFilter, ProgressFilter } from '../../lib/library/filters';
import { usePlayerStore } from '../../stores/player-store';
import type { LibraryItem, Playlist } from '../../types/media';
import { BookCover } from '../library/BookCover';

export type NavTab = 'home' | 'search' | 'library' | 'playlists' | 'settings';

export interface LibraryPreset {
  category?: CategoryFilter;
  progress?: ProgressFilter;
  nonce: number;
}

const GLOBAL_CATEGORY_CHIPS: ReadonlyArray<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'music', label: 'Music' },
  { id: 'podcasts', label: 'Podcasts' },
  { id: 'audiobook', label: 'Audiobooks' },
];

interface AppShellProps {
  activeTab: NavTab;
  activeCategory?: CategoryFilter;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  onSelectCategory?: (category: CategoryFilter) => void;
  onSelectTab: (tab: NavTab) => void;
  onSelectLibraryPreset?: (preset: Omit<LibraryPreset, 'nonce'>) => void;
  onOpenImport: () => void;
  onOpenBook?: (itemId: string) => void;
  items?: LibraryItem[];
  playlists?: Playlist[];
  hasActivePlayer?: boolean;
  children: ReactNode;
}

const DESKTOP_NAV_ITEMS: ReadonlyArray<{ id: NavTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function AppShell({
  activeTab,
  activeCategory = 'all',
  searchQuery = '',
  onSearchChange,
  onSelectCategory,
  onSelectTab,
  onOpenImport,
  onOpenBook,
  items = [],
  playlists = [],
  hasActivePlayer = false,
  children,
}: AppShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(true);

  const activeItem = usePlayerStore((s) => s.activeItem);
  const queue = usePlayerStore((s) => s.queue);
  const activeChapterIndex = usePlayerStore((s) => s.activeChapterIndex);
  const playerActions = usePlayerStore((s) => s.actions);

  const currentChapter = queue[activeChapterIndex];
  const nextChapter = queue[activeChapterIndex + 1];

  const quickItems = items.slice(0, 5);
  const quickPlaylists = playlists.slice(0, 3);

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-base text-text-primary">
      {/* Desktop Top Global Header (PC >= 768px only) */}
      <header
        aria-label="Desktop top header"
        className="hidden h-14 shrink-0 items-center justify-between gap-4 px-3 pt-1.5 md:flex"
      >
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          className="flex shrink-0 items-center gap-2.5 rounded-lg px-2 py-1 text-left transition-colors hover:bg-tint"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-on-accent">
            <BookOpen className="h-4 w-4" aria-hidden="true" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-text-primary">Books on Port</span>
        </button>

        {/* Centered Global Home + Search Pill + Import Shortcut */}
        <div className="flex max-w-xl flex-1 items-center gap-2">
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            aria-label="Home"
            title="Home"
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line transition-colors ${
              activeTab === 'home'
                ? 'bg-contrast text-on-contrast'
                : 'bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary'
            }`}
          >
            <Home className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="relative flex flex-1 items-center">
            <Search
              className="pointer-events-none absolute left-3.5 h-4 w-4 text-text-secondary"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onFocus={() => {
                if (activeTab !== 'search') onSelectTab('search');
              }}
              onChange={(e) => {
                onSearchChange?.(e.target.value);
                if (activeTab !== 'search') onSelectTab('search');
              }}
              placeholder="What do you want to listen to?"
              aria-label="Global desktop search"
              className="h-9 w-full rounded-full border border-line bg-surface pl-10 pr-10 text-xs text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none"
            />
            <button
              type="button"
              onClick={onOpenImport}
              title="Import Files"
              aria-label="Import from top bar"
              className="absolute right-1.5 flex h-7 w-7 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-tint hover:text-text-primary"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Right Utility Actions */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-semibold text-on-accent transition-colors hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Import Files</span>
          </button>

          {activeItem ? (
            <button
              type="button"
              onClick={() => setRightDrawerOpen((v) => !v)}
              aria-label={rightDrawerOpen ? 'Hide Now Playing panel' : 'Show Now Playing panel'}
              title={rightDrawerOpen ? 'Hide Now Playing panel' : 'Show Now Playing panel'}
              className={`hidden h-9 w-9 items-center justify-center rounded-full border border-line transition-colors xl:flex ${
                rightDrawerOpen
                  ? 'bg-surface-hover text-accent'
                  : 'bg-surface text-text-secondary hover:text-text-primary'
              }`}
            >
              <PanelRight className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            aria-label="Open Settings"
            title="Settings"
            className={`flex h-9 w-9 items-center justify-center rounded-full border border-line transition-colors ${
              activeTab === 'settings'
                ? 'bg-contrast text-on-contrast'
                : 'bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary'
            }`}
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Main Workspace: 3-Panel Row on Desktop, Full Canvas on Mobile */}
      <div
        className={`flex min-h-0 flex-1 gap-2 md:p-2 ${
          hasActivePlayer ? 'md:pb-22' : 'md:pb-2'
        }`}
      >
        {/* Desktop Only Left Panel: Your Library (Collapsible between 68px rail and 240px list) */}
        <aside
          aria-label="Primary sidebar"
          className={`hidden shrink-0 flex-col rounded-xl border border-line bg-dock p-2.5 md:flex ${
            sidebarCollapsed ? 'w-[68px]' : 'w-60'
          }`}
        >
          <div className="mb-2 flex items-center justify-between gap-2 px-1">
            {!sidebarCollapsed ? (
              <span className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                Your Library
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-tint hover:text-text-primary"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <nav className="flex flex-col gap-1" aria-label="Main navigation">
            {DESKTOP_NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const isActive = activeTab === id;

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  title={label}
                  aria-label={label}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex min-h-10 min-w-0 items-center gap-3 rounded-lg px-2.5 text-sm font-medium transition-colors ${
                    sidebarCollapsed ? 'justify-center' : ''
                  } ${
                    isActive
                      ? 'bg-surface-hover text-text-primary'
                      : 'text-text-secondary hover:bg-tint hover:text-text-primary'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed ? (
                    <span className="flex-1 truncate text-left">{label}</span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          {quickItems.length > 0 || quickPlaylists.length > 0 ? (
            <div className="mt-3 flex min-h-0 flex-1 flex-col border-t border-line pt-3">
              {!sidebarCollapsed ? (
                <div className="mb-1.5 flex items-center justify-between px-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                    Quick Access
                  </span>
                  <button
                    type="button"
                    onClick={onOpenImport}
                    aria-label="Quick import"
                    className="flex h-6 w-6 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : null}

              <div className="no-scrollbar flex-1 space-y-1 overflow-y-auto">
                {quickItems.map((item) => {
                  const isPlayingThis = activeItem?.id === item.id;
                  const FallbackIcon =
                    item.mediaCategory === 'podcast_video'
                      ? Film
                      : item.mediaCategory === 'podcast_audio'
                        ? Mic
                        : item.mediaCategory === 'music'
                          ? Music
                          : BookOpen;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.title}
                      onClick={() => onOpenBook?.(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-tint ${
                        sidebarCollapsed ? 'justify-center' : ''
                      } ${isPlayingThis ? 'bg-tint' : ''}`}
                    >
                      {item.coverSource ? (
                        <BookCover
                          coverSource={item.coverSource}
                          coverMimeType={item.coverMimeType}
                          mediaCategory={item.mediaCategory}
                          title={item.title}
                          className="h-9 w-9 shrink-0 rounded-md"
                        />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-surface text-text-secondary">
                          <FallbackIcon className="h-4 w-4" aria-hidden="true" />
                        </div>
                      )}
                      {!sidebarCollapsed ? (
                        <div className="min-w-0 flex-1">
                          <p
                            className={`truncate text-xs font-medium ${
                              isPlayingThis ? 'text-accent' : 'text-text-primary'
                            }`}
                          >
                            {item.title}
                          </p>
                          <p className="truncate text-[11px] text-text-secondary">{item.author}</p>
                        </div>
                      ) : null}
                      {!sidebarCollapsed && isPlayingThis ? (
                        <Volume2 className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })}

                {quickPlaylists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    title={pl.name}
                    onClick={() => onSelectTab('playlists')}
                    className={`flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-tint ${
                      sidebarCollapsed ? 'justify-center' : ''
                    }`}
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-surface text-accent">
                      <ListMusic className="h-4 w-4" aria-hidden="true" />
                    </div>
                    {!sidebarCollapsed ? (
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-text-primary">{pl.name}</p>
                        <p className="truncate text-[11px] text-text-secondary">
                          Playlist · {pl.chapterIds.length} tracks
                        </p>
                      </div>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </aside>

        {/* Center Main Workspace (Independently Scrollable Panel) */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden md:rounded-xl md:border md:border-line md:bg-surface/35">
          {/* Global Top Filter Bar: All | Music | Podcasts | Audiobooks ONLY */}
          <header
            aria-label="Global media filter bar"
            className="sticky top-0 z-20 flex shrink-0 items-center gap-2 overflow-x-auto no-scrollbar bg-base/95 px-4 py-2.5 md:bg-transparent md:px-6 md:pt-3 md:pb-2"
          >
            <div role="tablist" aria-label="Global media filter" className="flex items-center gap-2">
              {GLOBAL_CATEGORY_CHIPS.map((chip) => {
                const active = activeCategory === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onSelectCategory?.(chip.id)}
                    className={`h-8 shrink-0 rounded-full px-3.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-accent text-on-accent'
                        : 'border border-line bg-surface text-text-primary hover:bg-surface-hover'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </header>

          <main className="min-w-0 flex-1 overflow-y-auto px-4 pt-2 pb-36 md:px-6 md:pb-6">
            {children}
          </main>
        </div>

        {/* Desktop Right Now-Playing & Next Queue Panel (xl >= 1280px when activeItem loaded) */}
        {activeItem && rightDrawerOpen ? (
          <aside
            aria-label="Now Playing queue panel"
            className="hidden w-72 shrink-0 flex-col gap-3 overflow-y-auto rounded-xl border border-line bg-dock p-3.5 xl:flex"
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onOpenBook?.(activeItem.id)}
                className="min-w-0 truncate text-xs font-semibold text-text-primary hover:underline"
              >
                {activeItem.title}
              </button>
              <button
                type="button"
                onClick={() => setRightDrawerOpen(false)}
                aria-label="Close Now Playing panel"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-text-secondary hover:bg-tint hover:text-text-primary"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <BookCover
              coverSource={activeItem.coverSource}
              coverMimeType={activeItem.coverMimeType}
              mediaCategory={activeItem.mediaCategory}
              title={activeItem.title}
              className="aspect-square w-full rounded-xl shadow-md"
            />

            <div className="space-y-0.5">
              <p className="truncate text-sm font-bold text-text-primary">
                {currentChapter?.title ?? activeItem.title}
              </p>
              <p className="truncate text-xs text-text-secondary">{activeItem.author}</p>
            </div>

            {nextChapter ? (
              <div className="mt-1 rounded-xl border border-line bg-surface p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                    Next in queue
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void playerActions?.selectChapterIndex(activeChapterIndex + 1)}
                  className="flex w-full items-center gap-2.5 rounded-lg p-1 text-left transition-colors hover:bg-tint"
                >
                  <BookCover
                    coverSource={activeItem.coverSource}
                    coverMimeType={activeItem.coverMimeType}
                    mediaCategory={activeItem.mediaCategory}
                    title={activeItem.title}
                    className="h-10 w-10 shrink-0 rounded-md"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-text-primary">
                      {nextChapter.title}
                    </p>
                    <p className="truncate text-[11px] text-text-secondary">{activeItem.title}</p>
                  </div>
                </button>
              </div>
            ) : null}
          </aside>
        ) : null}
      </div>

      {/* Transparent Mobile Bottom Navigation ONLY (< 768px, Zero Sidepanel on Phone) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around bg-gradient-to-t from-base via-base/95 to-transparent px-1 pt-5 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden"
      >
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          aria-current={activeTab === 'home' ? 'page' : undefined}
          className={`flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 px-2 py-1 text-[11px] font-medium transition-colors ${
            activeTab === 'home' ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <Home className="h-5 w-5" aria-hidden="true" />
          <span>Home</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('search')}
          aria-current={activeTab === 'search' ? 'page' : undefined}
          className={`flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 px-2 py-1 text-[11px] font-medium transition-colors ${
            activeTab === 'search'
              ? 'text-text-primary'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <Search className="h-5 w-5" aria-hidden="true" />
          <span>Search</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('library')}
          aria-current={activeTab === 'library' ? 'page' : undefined}
          className={`flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 px-2 py-1 text-[11px] font-medium transition-colors ${
            activeTab === 'library'
              ? 'text-text-primary'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <Library className="h-5 w-5" aria-hidden="true" />
          <span>Library</span>
        </button>

        <button
          type="button"
          onClick={onOpenImport}
          className="flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 px-2 py-1 text-[11px] font-medium text-text-secondary transition-colors hover:text-text-primary"
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
          <span>Import</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('settings')}
          aria-current={activeTab === 'settings' ? 'page' : undefined}
          className={`flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 px-2 py-1 text-[11px] font-medium transition-colors ${
            activeTab === 'settings'
              ? 'text-text-primary'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <Settings className="h-5 w-5" aria-hidden="true" />
          <span>Settings</span>
        </button>
      </nav>
    </div>
  );
}
