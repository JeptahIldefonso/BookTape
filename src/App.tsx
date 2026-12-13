import { useEffect, useState } from 'react';
import { ImportModal } from './components/import/ImportModal';
import { AppShell, type NavTab } from './components/layout/AppShell';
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

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [capabilities, setCapabilities] = useState<StorageCapabilities | null>(null);

  const loadLibrary = useLibraryStore((s) => s.loadLibrary);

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

  return (
    <>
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
          />
        ) : activeTab === 'search' ? (
          <SearchPage onOpenBook={setSelectedBookId} />
        ) : activeTab === 'library' ? (
          <LibraryPage
            onOpenBook={setSelectedBookId}
            onOpenImport={() => setImportOpen(true)}
            onOpenPlaylists={() => handleSelectTab('playlists')}
          />
        ) : activeTab === 'playlists' ? (
          <PlaylistsPage onOpenBook={setSelectedBookId} />
        ) : (
          <HomePage
            onOpenBook={setSelectedBookId}
            onOpenImport={() => setImportOpen(true)}
          />
        )}
      </AppShell>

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
    </>
  );
}

export default App;
