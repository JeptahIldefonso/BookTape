import { useEffect, useState } from 'react';
import { AppShell, type NavTab } from './components/layout/AppShell';
import { PwaUpdateToast } from './components/pwa/PwaUpdateToast';
import { StorageWarningBanner } from './components/storage/StorageWarningBanner';
import {
  detectStorageCapabilities,
  type StorageCapabilities,
} from './lib/storage/capabilities';

function PlaceholderSection({ tab, onOpenImport }: { tab: NavTab; onOpenImport: () => void }) {
  if (tab === 'search') {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Search</h1>
        <p className="max-w-xl text-sm text-text-secondary">
          Instant local search across titles, authors, release years, and chapters arrives in Slice 3.
        </p>
      </section>
    );
  }

  if (tab === 'library') {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Your Library</h1>
        <p className="max-w-xl text-sm text-text-secondary">
          Filter by audiobooks, video podcasts, author, release year, completed, or unfinished progress.
        </p>
      </section>
    );
  }

  if (tab === 'playlists') {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Playlists</h1>
        <p className="max-w-xl text-sm text-text-secondary">
          Create custom playlists across audiobooks and podcast episodes in Slice 3.
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Books on Port</h1>
        <p className="max-w-xl text-sm text-text-secondary">
          Import your `.zip` audiobooks, chapter `.mp3`/`.m4a`/`.m4b` files, or `.mp4` video podcasts
          for fast offline playback on phone and desktop.
        </p>
      </div>

      <div className="rounded-2xl border border-white/10 bg-surface p-6">
        <h2 className="text-lg font-semibold">No audiobooks imported yet</h2>
        <p className="mt-1 text-sm text-text-secondary">
          Slice 0 shell is active. Zero-drop ZIP &amp; media import lands in Slice 2.
        </p>
        <button
          type="button"
          onClick={onOpenImport}
          className="mt-4 min-h-11 rounded-full bg-accent px-5 text-sm font-semibold text-black transition hover:bg-accent-hover"
        >
          Import Audiobooks
        </button>
      </div>
    </section>
  );
}

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [importNoticeOpen, setImportNoticeOpen] = useState(false);
  const [capabilities, setCapabilities] = useState<StorageCapabilities | null>(null);

  useEffect(() => {
    let cancelled = false;
    void detectStorageCapabilities().then((caps) => {
      if (!cancelled) setCapabilities(caps);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenImport={() => setImportNoticeOpen(true)}
      >
        {capabilities ? <StorageWarningBanner capabilities={capabilities} /> : null}
        <PlaceholderSection tab={activeTab} onOpenImport={() => setImportNoticeOpen(true)} />
        {importNoticeOpen ? (
          <div
            role="dialog"
            aria-label="Import preview notice"
            className="mt-6 max-w-lg rounded-xl border border-accent/40 bg-surface-hover p-4 text-sm"
          >
            <p className="font-semibold text-text-primary">Import Pipeline Ready in Slice 2</p>
            <p className="mt-1 text-text-secondary">
              Worker OPFS storage (`Slice 1`) and streaming `.zip` / media ingestion (`Slice 2`) will
              connect here.
            </p>
            <button
              type="button"
              onClick={() => setImportNoticeOpen(false)}
              className="mt-3 min-h-11 rounded-full border border-white/15 px-4 text-xs font-medium text-text-primary hover:bg-white/10"
            >
              Close
            </button>
          </div>
        ) : null}
      </AppShell>
      <PwaUpdateToast />
    </>
  );
}

export default App;
