import { useEffect, useState } from 'react';
import { ImportModal } from './components/import/ImportModal';
import { AppShell, type NavTab } from './components/layout/AppShell';
import { PlayerChrome } from './components/player/PlayerChrome';
import { PlayerProvider } from './components/player/PlayerProvider';
import { PwaUpdateToast } from './components/pwa/PwaUpdateToast';
import { StorageWarningBanner } from './components/storage/StorageWarningBanner';
import {
  detectStorageCapabilities,
  type StorageCapabilities,
} from './lib/storage/capabilities';
import { BookDetailPage } from './pages/BookDetailPage';
import { HomePage } from './pages/HomePage';
import { LibraryPage } from './pages/LibraryPage';
import { PlaylistsPage } from './pages/PlaylistsPage';
import { SearchPage } from './pages/SearchPage';
import { useLibraryStore } from './stores/library-store';
import { usePlayerStore } from './stores/player-store';
import type { LibraryItem, TrackChapter } from './types/media';

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [capabilities, setCapabilities] = useState<StorageCapabilities | null>(null);

  const loadLibrary = useLibraryStore((s) => s.loadLibrary);
  const items = useLibraryStore((s) => s.items);
  const chaptersByItem = useLibraryStore((s) => s.chaptersByItem);

  useEffect(() => {
    let cancelled = false;
    void loadLibrary();
    void detectStorageCapabilities().then((caps) => {
      if (!cancelled) setCapabilities(caps);
    });
    return () => {
      cancelled = true;
    };
  }, [loadLibrary]);

  function handleSelectTab(tab: NavTab) {
    setSelectedBookId(null);
    setActiveTab(tab);
  }

  function handlePlayBookById(itemId: string) {
    const item = items.find((i) => i.id === itemId);
    const chapters = chaptersByItem.get(itemId) ?? [];
    if (!item || chapters.length === 0) return;
    void usePlayerStore.getState().actions?.playBook(item, chapters);
  }

  function handlePlayBook(item: LibraryItem, chapter?: TrackChapter) {
    const chapters = chaptersByItem.get(item.id) ?? [];
    if (chapters.length === 0) return;
    void usePlayerStore.getState().actions?.playBook(item, chapters, chapter);
  }

  function handlePlayPlaylistChapter(
    item: LibraryItem,
    chapter: TrackChapter,
    queueChapters?: TrackChapter[],
  ) {
    const queue = queueChapters && queueChapters.length > 0 ? queueChapters : [chapter];
    void usePlayerStore.getState().actions?.playBook(item, queue, chapter);
  }

  return (
    <PlayerProvider>
      <AppShell
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onOpenImport={() => setImportOpen(true)}
      >
        {capabilities ? <StorageWarningBanner capabilities={capabilities} /> : null}

        {selectedBookId ? (
          <BookDetailPage
            itemId={selectedBookId}
            onBack={() => setSelectedBookId(null)}
            onPlayBook={handlePlayBook}
          />
        ) : activeTab === 'search' ? (
          <SearchPage onOpenBook={setSelectedBookId} onPlayBook={handlePlayBookById} />
        ) : activeTab === 'library' ? (
          <LibraryPage
            onOpenBook={setSelectedBookId}
            onOpenImport={() => setImportOpen(true)}
            onOpenPlaylists={() => handleSelectTab('playlists')}
            onPlayBook={handlePlayBookById}
          />
        ) : activeTab === 'playlists' ? (
          <PlaylistsPage
            onOpenBook={setSelectedBookId}
            onPlayChapter={handlePlayPlaylistChapter}
          />
        ) : (
          <HomePage
            onOpenBook={setSelectedBookId}
            onOpenImport={() => setImportOpen(true)}
            onPlayBook={handlePlayBookById}
          />
        )}
      </AppShell>

      <PlayerChrome />

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={(item) => {
          setImportOpen(false);
          void loadLibrary().then(() => {
            setSelectedBookId(item.id);
          });
        }}
      />
      <PwaUpdateToast />
    </PlayerProvider>
  );
}

export default App;
