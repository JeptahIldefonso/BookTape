import {
  Globe,
  LayoutGrid,
  PanelRight,
  Plus,
  PlusCircle,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { CategoryFilter } from '../../lib/library/filters';
import { usePlayerStore } from '../../stores/player-store';
import type { LibraryItem } from '../../types/media';
import { BookCover } from '../library/BookCover';
import { ThemeToggle } from '../theme/ThemeToggle';

export type NavTab = 'home' | 'discover' | 'search' | 'settings';

const GLOBAL_CATEGORY_CHIPS: ReadonlyArray<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'audiobook', label: 'Audiobooks' },
  { id: 'video_knowledge', label: 'Video Knowledge' },
];

interface AppShellProps {
  activeTab: NavTab;
  activeCategory?: CategoryFilter;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  onSelectCategory?: (category: CategoryFilter) => void;
  onSelectTab: (tab: NavTab) => void;
  onOpenImport: () => void;
  onOpenBook?: (itemId: string) => void;
  items?: LibraryItem[];
  hasActivePlayer?: boolean;
  children: ReactNode;
}

const DESKTOP_NAV_ITEMS: ReadonlyArray<{ id: NavTab; label: string; icon: typeof LayoutGrid }> = [
  { id: 'home', label: 'Home', icon: LayoutGrid },
  { id: 'discover', label: 'Discover', icon: Globe },
  { id: 'settings', label: 'Settings', icon: SlidersHorizontal },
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
  hasActivePlayer = false,
  children,
}: AppShellProps) {
  const [rightDrawerOpen, setRightDrawerOpen] = useState(true);

  const activeItem = usePlayerStore((s) => s.activeItem);
  const queue = usePlayerStore((s) => s.queue);
  const activeChapterIndex = usePlayerStore((s) => s.activeChapterIndex);
  const playerActions = usePlayerStore((s) => s.actions);

  const currentChapter = queue[activeChapterIndex];
  const nextChapterIndex = activeChapterIndex + 1 < queue.length ? activeChapterIndex + 1 : null;
  const nextChapter = nextChapterIndex !== null ? queue[nextChapterIndex] : undefined;
  const nextItem = nextChapter
    ? (items.find((i) => i.id === nextChapter.itemId) ?? activeItem)
    : activeItem;

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-x-clip overflow-y-hidden bg-canvas pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] text-text-primary">
      {/* Signature single 1px Compass Arc (decorative, zero pointer events) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 900"
        preserveAspectRatio="none"
        className="pointer-events-none fixed inset-0 z-0 h-full w-full"
        fill="none"
      >
        <path
          d="M -120 760 A 980 980 0 0 1 1180 -140"
          stroke="var(--border-hairline)"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      {/* Desktop Top Global Header (PC >= 768px only) */}
      <header
        aria-label="Desktop top header"
        className="relative z-10 hidden h-16 shrink-0 items-center justify-between gap-4 border-b border-line bg-canvas px-4 md:flex"
      >
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          className="flex min-h-11 shrink-0 items-center gap-2.5 rounded-full px-2 py-1 text-left transition-colors duration-150 hover:bg-tint"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-full border border-line-interactive bg-contrast text-on-contrast">
            <svg
              viewBox="0 0 192 192"
              className="h-5 w-5"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="67" cy="122" r="15" stroke="currentColor" strokeWidth="10" />
              <rect x="77" y="64" width="10" height="58" rx="5" fill="currentColor" />
              <rect x="93" y="59" width="9" height="41" rx="4.5" fill="currentColor" />
              <rect x="108" y="65" width="9" height="29" rx="4.5" fill="currentColor" />
              <rect x="123" y="54" width="9" height="49" rx="4.5" fill="currentColor" />
              <rect x="138" y="69" width="9" height="21" rx="4.5" fill="currentColor" />
            </svg>
          </div>
          <span className="font-display text-2xl italic leading-none tracking-[-0.02em] text-text-primary">
            BookTape
          </span>
        </button>

        {/* Centered Global Home + Search Input + Import Shortcut */}
        <div className="flex max-w-xl flex-1 items-center gap-2">
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            aria-label="Home"
            title="Home"
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-colors duration-150 ${
              activeTab === 'home'
                ? 'border-contrast bg-contrast text-on-contrast'
                : 'border-line-interactive bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary'
            }`}
          >
            <LayoutGrid className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>

          <div className="relative flex flex-1 items-center">
            <Search
              className="pointer-events-none absolute left-3.5 h-4 w-4 text-text-muted"
              strokeWidth={1.75}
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
              className="h-11 w-full rounded-[6px] border border-line-interactive bg-surface pl-10 pr-11 text-sm text-text-primary placeholder:text-text-muted transition-colors duration-150 focus:border-text-primary focus:outline-none"
            />
            <button
              type="button"
              onClick={onOpenImport}
              title="Import Files"
              aria-label="Import from top bar"
              className="absolute right-1.5 flex h-8 w-8 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-tint hover:text-text-primary"
            >
              <PlusCircle className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Right Utility Actions */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex h-11 items-center gap-1.5 rounded-full bg-accent px-4 text-sm font-medium text-on-accent transition-colors duration-150 hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            <span>Import Files</span>
          </button>

          {activeItem ? (
            <button
              type="button"
              onClick={() => setRightDrawerOpen((v) => !v)}
              aria-label={rightDrawerOpen ? 'Hide Now Playing panel' : 'Show Now Playing panel'}
              title={rightDrawerOpen ? 'Hide Now Playing panel' : 'Show Now Playing panel'}
              className={`hidden h-11 w-11 items-center justify-center rounded-full border transition-colors duration-150 xl:flex ${
                rightDrawerOpen
                  ? 'border-text-primary bg-surface-hover text-text-primary'
                  : 'border-line-interactive bg-surface text-text-secondary hover:text-text-primary'
              }`}
            >
              <PanelRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : null}

          <ThemeToggle circular />

          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            aria-label="Open Settings"
            title="Settings"
            className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors duration-150 ${
              activeTab === 'settings'
                ? 'border-contrast bg-contrast text-on-contrast'
                : 'border-line-interactive bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Main Workspace: 3-Panel Row on Desktop, Full Canvas on Mobile */}
      <div
        className={`relative z-10 flex min-h-0 flex-1 gap-3 md:p-3 ${
          hasActivePlayer ? 'md:pb-24' : 'md:pb-3'
        }`}
      >
        {/* PC Desktop Only Left Rail: Hover-to-Expand Navigation */}
        <aside
          aria-label="Primary sidebar"
          className="group/sidebar editorial-card hidden w-[64px] shrink-0 flex-col p-2 transition-[width] duration-200 ease-out hover:w-60 focus-within:w-60 md:flex"
        >
          <div className="no-scrollbar flex h-full flex-col gap-2.5 overflow-x-hidden overflow-y-auto">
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
                    className={`flex h-11 min-w-0 items-center gap-3 rounded-full px-3.5 text-sm font-medium transition-colors duration-150 ${
                      isActive
                        ? 'bg-contrast text-on-contrast'
                        : 'text-text-secondary hover:bg-tint hover:text-text-primary'
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.7} aria-hidden="true" />
                    <span className="hidden flex-1 truncate text-left whitespace-nowrap group-hover/sidebar:block group-focus-within/sidebar:block">
                      {label}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>
        </aside>

        {/* Center Main Workspace (Independently Scrollable Panel) */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-transparent md:rounded-[12px]">
          {/* Global Top Filter Bar: All | Audiobooks | Video Knowledge */}
          <header
            aria-label="Global media filter bar"
            className="no-scrollbar sticky top-0 z-20 flex shrink-0 items-center gap-2 overflow-x-auto border-b border-line bg-canvas px-3 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 md:bg-transparent md:px-4 md:pt-1 md:pb-3"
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
                    className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors duration-150 md:min-h-9 md:text-xs ${
                      active
                        ? 'bg-contrast text-on-contrast'
                        : 'border border-line-interactive bg-surface text-text-primary hover:bg-surface-hover'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </header>

          <main
            className={`min-w-0 flex-1 overflow-y-auto px-3 pt-4 sm:px-4 md:px-4 md:pb-6 ${
              hasActivePlayer
                ? 'pb-[calc(9.75rem+env(safe-area-inset-bottom))]'
                : 'pb-[calc(5.75rem+env(safe-area-inset-bottom))]'
            }`}
          >
            {children}
          </main>
        </div>

        {/* Desktop Right Now-Playing & Next Queue Panel (xl >= 1280px when activeItem loaded) */}
        {activeItem && rightDrawerOpen ? (
          <aside
            aria-label="Now Playing queue panel"
            className="editorial-card hidden w-72 shrink-0 flex-col gap-3 overflow-y-auto p-4 xl:flex"
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onOpenBook?.(activeItem.id)}
                className="min-w-0 truncate text-xs font-medium text-text-primary hover:underline"
              >
                {activeItem.title}
              </button>
              <button
                type="button"
                onClick={() => setRightDrawerOpen(false)}
                aria-label="Close Now Playing panel"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-tint hover:text-text-primary"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <BookCover
              coverSource={activeItem.coverSource}
              coverMimeType={activeItem.coverMimeType}
              mediaCategory={activeItem.mediaCategory}
              title={activeItem.title}
              className="aspect-square w-full rounded-[12px]"
            />

            <div className="space-y-0.5">
              <p className="truncate font-display text-xl leading-tight text-text-primary">
                {currentChapter?.title ?? activeItem.title}
              </p>
              <p className="truncate text-xs text-text-secondary">{activeItem.author}</p>
            </div>

            {nextChapter && nextItem && nextChapterIndex !== null ? (
              <div className="mt-1 border-t border-line pt-3">
                <p className="mb-2 text-xs font-medium text-text-muted">Next chapter</p>
                <button
                  type="button"
                  onClick={() => void playerActions?.selectChapterIndex(nextChapterIndex)}
                  className="flex w-full items-center gap-2.5 rounded-[8px] p-1.5 text-left transition-colors duration-150 hover:bg-tint"
                >
                  <BookCover
                    coverSource={nextItem.coverSource}
                    coverMimeType={nextItem.coverMimeType}
                    mediaCategory={nextItem.mediaCategory}
                    title={nextItem.title}
                    className="h-10 w-10 shrink-0 rounded-[6px]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-text-primary">
                      {nextChapter.title}
                    </p>
                    <p className="truncate text-[11px] text-text-muted">{nextItem.title}</p>
                  </div>
                </button>
              </div>
            ) : null}
          </aside>
        ) : null}
      </div>

      {/* Flat Mobile Bottom Navigation ONLY (< 768px, Zero Sidepanel on Phone) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-line bg-canvas px-1 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden"
      >
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          aria-current={activeTab === 'home' ? 'page' : undefined}
          className={`flex min-h-11 min-w-0 flex-1 max-w-[5.25rem] flex-col items-center justify-center gap-0.5 px-1 py-1 text-[10px] font-medium transition-colors sm:text-[11px] ${
            activeTab === 'home' ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <LayoutGrid className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">Home</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('search')}
          aria-current={activeTab === 'search' ? 'page' : undefined}
          className={`flex min-h-11 min-w-0 flex-1 max-w-[5.25rem] flex-col items-center justify-center gap-0.5 px-1 py-1 text-[10px] font-medium transition-colors sm:text-[11px] ${
            activeTab === 'search'
              ? 'text-text-primary'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <Search className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">Search</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('discover')}
          aria-current={activeTab === 'discover' ? 'page' : undefined}
          className={`flex min-h-11 min-w-0 flex-1 max-w-[5.25rem] flex-col items-center justify-center gap-0.5 px-1 py-1 text-[10px] font-medium transition-colors sm:text-[11px] ${
            activeTab === 'discover'
              ? 'text-text-primary'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <Globe className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">Discover</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('settings')}
          aria-current={activeTab === 'settings' ? 'page' : undefined}
          className={`flex min-h-11 min-w-0 flex-1 max-w-[5.25rem] flex-col items-center justify-center gap-0.5 px-1 py-1 text-[10px] font-medium transition-colors sm:text-[11px] ${
            activeTab === 'settings'
              ? 'text-text-primary'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          <SlidersHorizontal className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          <span className="truncate">Settings</span>
        </button>
      </nav>
    </div>
  );
}
