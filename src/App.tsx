import { useEffect, useRef, useState } from 'react';
import { ImportModal } from './components/import/ImportModal';
import { AppShell, type LibraryPreset, type NavTab } from './components/layout/AppShell';
import { PlayerChrome } from './components/player/PlayerChrome';
import { PlayerProvider } from './components/player/PlayerProvider';
import { PwaUpdateToast } from './components/pwa/PwaUpdateToast';
import { StorageWarningBanner } from './components/storage/StorageWarningBanner';
import {
  deliverFileToDevice,
  exportChapterToDevice,
  exportTrackAndCoverToDownloads,
  hasAndroidPublicDownloadsExport,
} from './lib/export/device-export';
import { acquireScreenWakeLock } from './lib/import/wake-lock';
import {
  detectStorageCapabilities,
  type StorageCapabilities,
} from './lib/storage/capabilities';
import { exportBookZipInWorker } from './lib/storage/opfs-client';
import { BookDetailPage } from './pages/BookDetailPage';
import { DiscoverPage } from './pages/DiscoverPage';
import { HomePage } from './pages/HomePage';
import { LibraryPage } from './pages/LibraryPage';
import { PlaylistsPage } from './pages/PlaylistsPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import type { CategoryFilter } from './lib/library/filters';
import { useLibraryStore } from './stores/library-store';
import { usePlayerStore } from './stores/player-store';
import type { LibraryItem, TrackChapter } from './types/media';

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'video-knowledge' || tabParam === 'discover') {
        return 'discover';
      }
    }
    return 'home';
  });
  const [globalCategory, setGlobalCategory] = useState<CategoryFilter>(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'video-knowledge') {
        return 'video_knowledge';
      }
    }
    return 'all';
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [libraryPreset, setLibraryPreset] = useState<LibraryPreset>({
    category: 'all',
    progress: 'all',
    nonce: 0,
  });
  const [importOpen, setImportOpen] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [readyExportFile, setReadyExportFile] = useState<File | null>(null);
  const [capabilities, setCapabilities] = useState<StorageCapabilities | null>(null);
  const exportingRef = useRef(false);

  const loadLibrary = useLibraryStore((s) => s.loadLibrary);
  const items = useLibraryStore((s) => s.items);
  const chaptersByItem = useLibraryStore((s) => s.chaptersByItem);
  const progressByItem = useLibraryStore((s) => s.progressByItem);
  const playlists = useLibraryStore((s) => s.playlists);
  const hasActivePlayer = usePlayerStore((s) => Boolean(s.activeItem));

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
    setSelectedPlaylistId(null);
    if (tab === 'discover') {
      setGlobalCategory('video_knowledge');
    }
    setActiveTab(tab);
  }

  function handleSelectGlobalCategory(category: CategoryFilter) {
    setGlobalCategory(category);
    setLibraryPreset((prev) => ({ ...prev, category }));
    if (selectedBookId) {
      setSelectedBookId(null);
    }
    if (activeTab === 'settings' || activeTab === 'playlists') {
      setActiveTab('home');
    }
  }

  function handleGlobalSearchChange(nextQuery: string) {
    setSearchQuery(nextQuery);
    if (nextQuery.trim().length > 0 && globalCategory !== 'all') {
      setGlobalCategory('all');
    }
  }

  function handleSelectLibraryPreset(preset: Omit<LibraryPreset, 'nonce'>) {
    setSelectedBookId(null);
    setLibraryPreset((prev) => ({ ...preset, nonce: prev.nonce + 1 }));
    setActiveTab('library');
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
    shuffled?: boolean,
  ) {
    const queue = queueChapters && queueChapters.length > 0 ? queueChapters : [chapter];
    if (shuffled) {
      void usePlayerStore.getState().actions?.playShuffled(item, queue);
      return;
    }
    void usePlayerStore.getState().actions?.playBook(item, queue, chapter);
  }

  function handleShuffleMusic() {
    const musicItems = items.filter((i) => i.mediaCategory === 'music');
    const allSongs = musicItems.flatMap((i) => chaptersByItem.get(i.id) ?? []);
    const firstItem = musicItems[0];
    if (!firstItem || allSongs.length === 0) return;
    void usePlayerStore.getState().actions?.playShuffled(firstItem, allSongs);
  }

  async function handleExportBookZip(item: LibraryItem) {
    if (exportingRef.current) return;
    const chapters = chaptersByItem.get(item.id) ?? [];
    if (chapters.length === 0) return;

    exportingRef.current = true;
    setReadyExportFile(null);
    setExportNotice(`Packing ${item.title}.zip — keep screen open…`);
    const releaseWakeLock = await acquireScreenWakeLock();
    try {
      const zipFile = await exportBookZipInWorker(
        item,
        chapters,
        progressByItem.get(item.id) ?? null,
      );
      const method = await deliverFileToDevice(zipFile);
      if (method === 'needs_tap') {
        setReadyExportFile(zipFile);
        setExportNotice(`${zipFile.name} is ready — tap Save / Share below.`);
      } else {
        setExportNotice(null);
      }
    } catch (err) {
      setExportNotice(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      exportingRef.current = false;
      await releaseWakeLock();
    }
  }

  async function handleExportChapter(item: LibraryItem, chapter: TrackChapter) {
    if (exportingRef.current) return;
    exportingRef.current = true;
    setReadyExportFile(null);
    setExportNotice(`Preparing ${chapter.title}…`);
    try {
      const isIos =
        typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);
      if (hasAndroidPublicDownloadsExport() || !isIos) {
        const { audioLocation, savedCover } = await exportTrackAndCoverToDownloads({
          item,
          chapter,
        });
        setExportNotice(
          `Saved ${chapter.title}${savedCover ? ' + cover' : ''} to ${audioLocation}.`,
        );
        return;
      }

      const { method, file } = await exportChapterToDevice(chapter);
      if (method === 'needs_tap') {
        setReadyExportFile(file);
        setExportNotice(`${file.name} is ready — tap Save / Share below.`);
      } else {
        setExportNotice(null);
      }
    } catch (err) {
      setExportNotice(err instanceof Error ? err.message : 'Chapter export failed.');
    } finally {
      exportingRef.current = false;
    }
  }

  return (
    <PlayerProvider>
      <AppShell
        activeTab={activeTab}
        activeCategory={globalCategory}
        searchQuery={searchQuery}
        onSearchChange={handleGlobalSearchChange}
        onSelectCategory={handleSelectGlobalCategory}
        onSelectTab={handleSelectTab}
        onSelectLibraryPreset={handleSelectLibraryPreset}
        onOpenImport={() => setImportOpen(true)}
        onOpenBook={(id) => setSelectedBookId(id)}
        items={items}
        playlists={playlists}
        hasActivePlayer={hasActivePlayer}
      >
        {capabilities ? <StorageWarningBanner capabilities={capabilities} /> : null}
        {exportNotice ? (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/40 bg-surface px-4 py-3 text-xs text-text-primary"
          >
            <span>{exportNotice}</span>
            <div className="flex items-center gap-2">
              {readyExportFile ? (
                <button
                  type="button"
                  onClick={() => {
                    const file = readyExportFile;
                    setReadyExportFile(null);
                    setExportNotice(null);
                    void deliverFileToDevice(file);
                  }}
                  className="min-h-11 rounded-full bg-accent px-4 font-semibold text-on-accent hover:bg-accent-hover"
                >
                  Save / Share File
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setReadyExportFile(null);
                  setExportNotice(null);
                }}
                className="min-h-11 px-2 font-semibold text-accent"
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : null}

        {selectedBookId ? (
          <BookDetailPage
            itemId={selectedBookId}
            onBack={() => setSelectedBookId(null)}
            onPlayBook={handlePlayBook}
            onExportBookZip={(item) => void handleExportBookZip(item)}
            onExportChapter={(item, ch) => void handleExportChapter(item, ch)}
          />
        ) : activeTab === 'discover' ? (
          <DiscoverPage
            category={globalCategory}
            onOpenBook={setSelectedBookId}
            onOpenImport={() => setImportOpen(true)}
          />
        ) : activeTab === 'search' ? (
          <SearchPage
            category={globalCategory}
            query={searchQuery}
            onQueryChange={setSearchQuery}
            onSelectCategory={handleSelectGlobalCategory}
            onOpenBook={setSelectedBookId}
            onPlayBook={handlePlayBookById}
          />
        ) : activeTab === 'library' ? (
          <LibraryPage
            key={libraryPreset.nonce}
            initialCategory={globalCategory}
            initialProgress={libraryPreset.progress}
            onOpenBook={setSelectedBookId}
            onOpenImport={() => setImportOpen(true)}
            onOpenDiscover={() => handleSelectTab('discover')}
            onOpenPlaylists={() => handleSelectTab('playlists')}
            onPlayBook={handlePlayBookById}
            onShuffleMusic={handleShuffleMusic}
          />
        ) : activeTab === 'playlists' ? (
          <PlaylistsPage
            key={selectedPlaylistId ?? 'playlists'}
            initialPlaylistId={selectedPlaylistId}
            onOpenBook={setSelectedBookId}
            onPlayChapter={handlePlayPlaylistChapter}
          />
        ) : activeTab === 'settings' ? (
          <SettingsPage
            onOpenImport={() => setImportOpen(true)}
            onOpenMusic={() => {
              setGlobalCategory('music');
              setLibraryPreset((prev) => ({
                category: 'music',
                progress: 'all',
                nonce: prev.nonce + 1,
              }));
              setActiveTab('library');
            }}
          />
        ) : (
          <HomePage
            category={globalCategory}
            onOpenBook={setSelectedBookId}
            onOpenImport={() => setImportOpen(true)}
            onPlayBook={handlePlayBookById}
            onOpenPlaylists={() => handleSelectTab('playlists')}
            onOpenPlaylistDetail={(playlistId) => {
              setSelectedBookId(null);
              setSelectedPlaylistId(playlistId);
              setActiveTab('playlists');
            }}
            onPlayPlaylist={handlePlayPlaylistChapter}
            onShowAllLibrary={(progress, categoryOverride) =>
              handleSelectLibraryPreset({
                category: categoryOverride ?? globalCategory,
                progress,
              })
            }
            onShuffleMusic={handleShuffleMusic}
          />
        )}
      </AppShell>

      <PlayerChrome />

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={(imported) => {
          setImportOpen(false);
          void loadLibrary().then(() => {
            if (Array.isArray(imported)) {
              setSelectedBookId(null);
              if (imported.length === 1 && imported[0]) {
                setSelectedBookId(imported[0].id);
              } else if (imported.length > 1) {
                setActiveTab('library');
              }
            } else {
              setSelectedBookId(imported.id);
            }
          });
        }}
      />
      <PwaUpdateToast />
    </PlayerProvider>
  );
}

export default App;
