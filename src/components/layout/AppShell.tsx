import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Film,
  Home,
  Library,
  ListMusic,
  Mic,
  PanelLeft,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { CategoryFilter, ProgressFilter } from '../../lib/library/filters';
import type { LibraryItem, Playlist } from '../../types/media';
import { ThemeToggle } from '../theme/ThemeToggle';

export type NavTab = 'home' | 'search' | 'library' | 'playlists';

export interface LibraryPreset {
  category?: CategoryFilter;
  progress?: ProgressFilter;
  nonce: number;
}

interface AppShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onSelectLibraryPreset?: (preset: Omit<LibraryPreset, 'nonce'>) => void;
  onOpenImport: () => void;
  onOpenBook?: (itemId: string) => void;
  items?: LibraryItem[];
  playlists?: Playlist[];
  hasActivePlayer?: boolean;
  children: ReactNode;
}

const NAV_ITEMS: ReadonlyArray<{ id: NavTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
];

const LIBRARY_SUB_ITEMS: ReadonlyArray<{
  label: string;
  preset: Omit<LibraryPreset, 'nonce'>;
}> = [
  { label: 'All Media', preset: { category: 'all', progress: 'all' } },
  { label: 'Audiobooks', preset: { category: 'audiobook', progress: 'all' } },
  { label: 'Video Podcasts', preset: { category: 'podcasts', progress: 'all' } },
  { label: 'Unfinished', preset: { category: 'all', progress: 'in_progress' } },
  { label: 'Completed', preset: { category: 'all', progress: 'completed' } },
];

export function AppShell({
  activeTab,
  onSelectTab,
  onSelectLibraryPreset,
  onOpenImport,
  onOpenBook,
  items = [],
  playlists = [],
  hasActivePlayer = false,
  children,
}: AppShellProps) {
  const [libraryTreeOpen, setLibraryTreeOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const quickItems = items.slice(0, 4);
  const quickPlaylists = playlists.slice(0, 2);

  function pickTab(tab: NavTab) {
    onSelectTab(tab);
    setMobileDrawerOpen(false);
  }

  function pickLibrarySub(preset: Omit<LibraryPreset, 'nonce'>) {
    if (onSelectLibraryPreset) {
      onSelectLibraryPreset(preset);
    } else {
      onSelectTab('library');
    }
    setMobileDrawerOpen(false);
  }

  function renderPanelBody(isMobileDrawer: boolean) {
    const labelVisibility = isMobileDrawer
      ? 'block'
      : 'hidden group-hover/sidebar:block group-focus-within/sidebar:block';

    return (
      <div className="flex h-full flex-col gap-3 overflow-y-auto overflow-x-hidden">
        {/* Brand Header (No user account switcher, no search input) */}
        <div className="flex items-center justify-between gap-2 px-1 py-1">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent shadow-md">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className={`min-w-0 whitespace-nowrap ${labelVisibility}`}>
              <p className="text-sm font-bold tracking-tight text-text-primary">Books on Port</p>
              <p className="text-[11px] text-text-secondary">v1.0 Offline PWA</p>
            </div>
          </div>
          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(false)}
              aria-label="Close sidepanel"
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-text-secondary hover:bg-tint-strong hover:text-text-primary"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Primary Import Action */}
        <button
          type="button"
          onClick={() => {
            setMobileDrawerOpen(false);
            onOpenImport();
          }}
          title="Import Files"
          className="flex min-h-11 w-full items-center gap-3 rounded-xl bg-accent px-3 text-sm font-semibold text-on-accent transition hover:bg-accent-hover"
        >
          <Plus className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className={`whitespace-nowrap ${labelVisibility}`}>Import Files</span>
        </button>

        {/* Main Navigation + Expandable Library Tree */}
        <nav className="flex flex-col gap-1" aria-label="Main navigation">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            const isLibrary = id === 'library';

            return (
              <div key={id} className="space-y-1">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (isLibrary && activeTab === 'library') {
                        setLibraryTreeOpen((v) => !v);
                      } else {
                        pickTab(id);
                      }
                    }}
                    title={label}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl px-3 text-sm font-medium transition ${
                      isActive
                        ? 'bg-surface-hover text-text-primary'
                        : 'text-text-secondary hover:bg-tint hover:text-text-primary'
                    }`}
                  >
                    <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span className={`flex-1 truncate text-left whitespace-nowrap ${labelVisibility}`}>
                      {label}
                    </span>
                    {isLibrary ? (
                      <span className={`shrink-0 ${labelVisibility}`}>
                        {libraryTreeOpen ? (
                          <ChevronDown className="h-4 w-4 text-text-secondary" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-text-secondary" aria-hidden="true" />
                        )}
                      </span>
                    ) : null}
                  </button>
                </div>

                {isLibrary && libraryTreeOpen ? (
                  <div
                    className={`ml-5 flex flex-col gap-0.5 border-l border-line pl-3 ${
                      isMobileDrawer
                        ? 'flex'
                        : 'hidden group-hover/sidebar:flex group-focus-within/sidebar:flex'
                    }`}
                  >
                    {LIBRARY_SUB_ITEMS.map((sub) => (
                      <button
                        key={sub.label}
                        type="button"
                        onClick={() => pickLibrarySub(sub.preset)}
                        className="flex min-h-9 items-center rounded-lg px-2.5 text-left text-xs font-medium text-text-secondary transition hover:bg-tint hover:text-text-primary"
                      >
                        <span className="truncate whitespace-nowrap">{sub.label}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </nav>

        {/* Bottom Collections / Quick Access Section (replaces user switcher slot) */}
        {(quickItems.length > 0 || quickPlaylists.length > 0) ? (
          <div className="mt-auto border-t border-line pt-3">
            <div className="mb-1.5 flex items-center justify-between px-2">
              <span
                className={`text-[11px] font-semibold uppercase tracking-wider text-text-secondary whitespace-nowrap ${labelVisibility}`}
              >
                Quick Access
              </span>
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  onOpenImport();
                }}
                aria-label="Quick import"
                className={`flex h-6 w-6 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary ${labelVisibility}`}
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
                      : BookOpen;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.title}
                    onClick={() => {
                      onOpenBook?.(item.id);
                      setMobileDrawerOpen(false);
                    }}
                    className="flex min-h-10 items-center gap-3 rounded-xl px-3 text-xs font-medium text-text-secondary transition hover:bg-tint hover:text-text-primary"
                  >
                    <ItemIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className={`truncate whitespace-nowrap ${labelVisibility}`}>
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
                  onClick={() => pickTab('playlists')}
                  className="flex min-h-10 items-center gap-3 rounded-xl px-3 text-xs font-medium text-text-secondary transition hover:bg-tint hover:text-text-primary"
                >
                  <ListMusic className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                  <span className={`truncate whitespace-nowrap ${labelVisibility}`}>
                    {pl.name}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-base text-text-primary">
      {/* Desktop Hover-Expandable Floating Sidepanel */}
      <aside
        aria-label="Primary sidebar"
        className={`group/sidebar hidden w-[68px] shrink-0 flex-col rounded-2xl border border-line bg-dock p-2.5 shadow-xl transition-[width] duration-200 ease-out hover:w-64 focus-within:w-64 md:m-3 md:mr-0 md:flex ${
          hasActivePlayer ? 'md:mb-24' : 'md:mb-3'
        }`}
      >
        {renderPanelBody(false)}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Translucent Mobile Top Bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-line bg-base/80 px-3 py-2.5 backdrop-blur-xl md:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open sidepanel"
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-surface/80 text-text-primary hover:bg-surface-hover"
            >
              <PanelLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-on-accent">
                <BookOpen className="h-4 w-4" aria-hidden="true" />
              </div>
              <span className="truncate text-sm font-bold tracking-tight">Books on Port</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <ThemeToggle compact />
            <button
              type="button"
              onClick={onOpenImport}
              className="flex min-h-11 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Import</span>
            </button>
          </div>
        </header>

        <main className="min-w-0 flex-1 overflow-y-auto px-4 py-5 pb-40 md:px-8 md:py-5 md:pb-28">
          <div className="mb-3 hidden items-center justify-end md:flex">
            <ThemeToggle />
          </div>
          {children}
        </main>

        {/* Mobile Translucent Floating Bottom Pill Dock */}
        <nav
          aria-label="Mobile navigation"
          className="fixed inset-x-3 bottom-[max(0.6rem,env(safe-area-inset-bottom))] z-30 flex items-center justify-around rounded-2xl border border-line bg-dock/80 px-2 py-1 shadow-xl backdrop-blur-xl md:hidden"
        >
          {NAV_ITEMS.slice(0, 3).map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => pickTab(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-12 min-w-16 flex-col items-center justify-center gap-1 rounded-xl px-3 py-1 text-xs font-medium transition ${
                  isActive ? 'bg-surface-hover text-text-primary' : 'text-text-secondary'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Open sidepanel menu"
            className="flex min-h-12 min-w-16 flex-col items-center justify-center gap-1 rounded-xl px-3 py-1 text-xs font-medium text-text-secondary transition hover:text-text-primary"
          >
            <ListMusic className="h-5 w-5" aria-hidden="true" />
            <span>More</span>
          </button>
        </nav>
      </div>

      {/* Mobile Translucent Floating Sidepanel Drawer */}
      {mobileDrawerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation sidepanel"
          className="fixed inset-0 z-50 md:hidden"
        >
          <button
            type="button"
            aria-label="Close sidepanel backdrop"
            onClick={() => setMobileDrawerOpen(false)}
            className="absolute inset-0 bg-overlay backdrop-blur-xs"
          />
          <aside className="relative z-10 m-3 flex h-[calc(100dvh-1.5rem)] w-72 max-w-[82vw] flex-col rounded-2xl border border-line bg-dock/88 p-3 shadow-2xl backdrop-blur-2xl">
            {renderPanelBody(true)}
          </aside>
        </div>
      ) : null}
    </div>
  );
}
