import { BookOpen, Home, Library, ListMusic, Plus, Search } from 'lucide-react';
import type { ReactNode } from 'react';

export type NavTab = 'home' | 'search' | 'library' | 'playlists';

interface AppShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenImport: () => void;
  children: ReactNode;
}

const NAV_ITEMS: ReadonlyArray<{ id: NavTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
];

export function AppShell({ activeTab, onSelectTab, onOpenImport, children }: AppShellProps) {
  return (
    <div className="flex h-dvh w-full overflow-hidden bg-base text-text-primary">
      <aside
        aria-label="Primary sidebar"
        className="hidden w-64 shrink-0 flex-col gap-4 border-r border-white/10 bg-bar p-4 md:flex"
      >
        <div className="flex items-center gap-3 px-2 py-1">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-black">
            <BookOpen className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-base font-bold tracking-tight">Books on Port</p>
            <p className="text-xs text-text-secondary">Offline Audio &amp; Podcasts</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenImport}
          className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-accent px-4 text-sm font-semibold text-black transition hover:bg-accent-hover"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Import Files</span>
        </button>

        <nav className="flex flex-col gap-1" aria-label="Main navigation">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition ${
                  isActive
                    ? 'bg-surface-hover text-text-primary'
                    : 'text-text-secondary hover:bg-surface hover:text-text-primary'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-white/10 bg-base/95 px-4 py-3 md:hidden">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-black">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="text-base font-bold tracking-tight">Books on Port</span>
          </div>
          <button
            type="button"
            onClick={onOpenImport}
            className="flex min-h-11 items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-black transition hover:bg-accent-hover"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Import</span>
          </button>
        </header>

        <main className="min-w-0 flex-1 overflow-y-auto px-4 py-5 pb-36 md:px-8 md:py-6 md:pb-28">
          {children}
        </main>

        <nav
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-white/10 bg-bar/95 px-2 pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          {NAV_ITEMS.slice(0, 3).map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-12 min-w-16 flex-col items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium transition ${
                  isActive ? 'text-text-primary' : 'text-text-secondary'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
