import {
  BookOpen,
  Film,
  Home,
  Library,
  ListMusic,
  Mic,
  Music,
  Plus,
  Search,
  Settings,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { CategoryFilter, ProgressFilter } from '../../lib/library/filters';
import type { LibraryItem, Playlist } from '../../types/media';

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
  onSelectCategory,
  onSelectTab,
  onOpenImport,
  onOpenBook,
  items = [],
  playlists = [],
  hasActivePlayer = false,
  children,
}: AppShellProps) {
  const quickItems = items.slice(0, 4);
  const quickPlaylists = playlists.slice(0, 2);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-base text-text-primary">
      {/* Desktop / PC Only: Hover-Expandable Floating Sidepanel (never rendered on mobile) */}
      <aside
        aria-label="Primary sidebar"
        className={`group/sidebar hidden w-[68px] shrink-0 flex-col rounded-2xl border border-line bg-dock p-2.5 shadow-xl transition-[width] duration-200 ease-out hover:w-64 focus-within:w-64 md:m-3 md:mr-0 md:flex ${
          hasActivePlayer ? 'md:mb-24' : 'md:mb-3'
        }`}
      >
        <div className="flex h-full flex-col gap-3 overflow-y-auto overflow-x-hidden">
          <div className="flex items-center gap-3 px-1 py-1">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent shadow-md">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="hidden min-w-0 whitespace-nowrap group-hover/sidebar:block group-focus-within/sidebar:block">
              <p className="text-sm font-bold tracking-tight text-text-primary">Books on Port</p>
              <p className="text-[11px] text-text-secondary">v1.0 Offline PWA</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenImport}
            title="Import Files"
            className="flex h-10 w-full items-center gap-3 rounded-xl bg-accent px-3 text-sm font-semibold text-on-accent transition hover:bg-accent-hover"
          >
            <Plus className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="hidden whitespace-nowrap group-hover/sidebar:block group-focus-within/sidebar:block">
              Import Files
            </span>
          </button>

          <nav className="flex flex-col gap-1" aria-label="Main navigation">
            {DESKTOP_NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const isActive = activeTab === id;

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  title={label}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex min-h-11 min-w-0 items-center gap-3 rounded-xl px-3 text-sm font-medium transition ${
                    isActive
                      ? 'bg-surface-hover text-text-primary'
                      : 'text-text-secondary hover:bg-tint hover:text-text-primary'
                  }`}
                >
                  <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span className="hidden flex-1 truncate text-left whitespace-nowrap group-hover/sidebar:block group-focus-within/sidebar:block">
                    {label}
                  </span>
                </button>
              );
            })}
          </nav>

          {quickItems.length > 0 || quickPlaylists.length > 0 ? (
            <div className="mt-auto border-t border-line pt-3">
              <div className="mb-1.5 flex items-center justify-between px-2">
                <span className="hidden text-[11px] font-semibold uppercase tracking-wider text-text-secondary whitespace-nowrap group-hover/sidebar:block group-focus-within/sidebar:block">
                  Quick Access
                </span>
                <button
                  type="button"
                  onClick={onOpenImport}
                  aria-label="Quick import"
                  className="hidden h-6 w-6 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary group-hover/sidebar:flex group-focus-within/sidebar:flex"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-col gap-1">
                {quickItems.map((item) => {
                  const ItemIcon =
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
                      className="flex min-h-10 items-center gap-3 rounded-xl px-3 text-xs font-medium text-text-secondary transition hover:bg-tint hover:text-text-primary"
                    >
                      <ItemIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="hidden truncate whitespace-nowrap group-hover/sidebar:block group-focus-within/sidebar:block">
                        {item.title}
                      </span>
                    </button>
                  );
                })}

                {quickPlaylists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    title={pl.name}
                    onClick={() => onSelectTab('playlists')}
                    className="flex min-h-10 items-center gap-3 rounded-xl px-3 text-xs font-medium text-text-secondary transition hover:bg-tint hover:text-text-primary"
                  >
                    <ListMusic className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                    <span className="hidden truncate whitespace-nowrap group-hover/sidebar:block group-focus-within/sidebar:block">
                      {pl.name}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Global Very-Top Filter Bar Only: All | Music | Podcasts | Audiobooks */}
        <header
          aria-label="Global media filter bar"
          className="sticky top-0 z-20 flex items-center gap-2 overflow-x-auto bg-base/80 px-4 py-3 backdrop-blur-xl md:px-8"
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

        <main className="min-w-0 flex-1 overflow-y-auto px-4 pt-1 pb-36 md:px-8 md:pb-24">
          {children}
        </main>

        {/* Transparent Spotify-Style Mobile Bottom Navigation (No Sidepanel on Mobile) */}
        <nav
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around bg-gradient-to-t from-base via-base/80 to-transparent px-1 pt-5 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden"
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
              activeTab === 'search' ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary'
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
              activeTab === 'library' ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary'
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
              activeTab === 'settings' ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            <Settings className="h-5 w-5" aria-hidden="true" />
            <span>Settings</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
