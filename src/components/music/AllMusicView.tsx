import {
  ArrowLeft,
  ArrowUpDown,
  ListPlus,
  MoreVertical,
  Pencil,
  Play,
  Plus,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { deleteBookAndPhysicalFiles } from '../../lib/import/device-delete';
import { formatTimestamp } from '../../lib/library/filters';
import { useLibraryStore } from '../../stores/library-store';
import { usePlayerStore } from '../../stores/player-store';
import type { LibraryItem, TrackChapter } from '../../types/media';
import { BookCover } from '../library/BookCover';

type MusicSortMode = 'recent' | 'title' | 'artist' | 'duration';

const SORT_LABELS: Record<MusicSortMode, string> = {
  recent: 'Sort: Recent',
  title: 'Sort: A–Z',
  artist: 'Sort: Artist',
  duration: 'Sort: Duration',
};

const SORT_ORDER: ReadonlyArray<MusicSortMode> = ['recent', 'title', 'artist', 'duration'];

interface AllMusicViewProps {
  onBack: () => void;
  onOpenBook: (itemId: string) => void;
  onOpenImport: () => void;
  onShuffleMusic?: () => void;
}

export function AllMusicView({
  onBack,
  onOpenBook,
  onOpenImport,
  onShuffleMusic,
}: AllMusicViewProps) {
  const items = useLibraryStore((s) => s.items);
  const chaptersByItem = useLibraryStore((s) => s.chaptersByItem);
  const playlists = useLibraryStore((s) => s.playlists);
  const addChapterToPlaylist = useLibraryStore((s) => s.addChapterToPlaylist);

  const activeChapterId = usePlayerStore((s) => s.queue[s.activeChapterIndex]?.id ?? null);
  const activeItemId = usePlayerStore((s) => s.activeItem?.id ?? null);

  const [sortMode, setSortMode] = useState<MusicSortMode>('recent');
  const [editMode, setEditMode] = useState(false);
  const [menuItemId, setMenuItemId] = useState<string | null>(null);
  const [playlistPickerItemId, setPlaylistPickerItemId] = useState<string | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<LibraryItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const musicItems = useMemo(() => {
    const base = items.filter((item) => item.mediaCategory === 'music');
    if (sortMode === 'title') {
      return [...base].sort((a, b) => a.title.localeCompare(b.title));
    }
    if (sortMode === 'artist') {
      return [...base].sort((a, b) => a.author.localeCompare(b.author));
    }
    if (sortMode === 'duration') {
      return [...base].sort((a, b) => b.totalDurationSec - a.totalDurationSec);
    }
    return base;
  }, [items, sortMode]);

  const allMusicQueue = useMemo(
    () => musicItems.flatMap((it) => chaptersByItem.get(it.id) ?? []),
    [chaptersByItem, musicItems],
  );

  function playMusicItem(item: LibraryItem) {
    const itemChapters = chaptersByItem.get(item.id) ?? [];
    const targetChapter = itemChapters[0];
    if (!targetChapter) {
      onOpenBook(item.id);
      return;
    }
    const queue = allMusicQueue.length > 0 ? allMusicQueue : itemChapters;
    void usePlayerStore.getState().actions?.playBook(item, queue, targetChapter);
  }

  function cycleSortMode() {
    const idx = SORT_ORDER.indexOf(sortMode);
    const next = SORT_ORDER[(idx + 1) % SORT_ORDER.length] ?? 'recent';
    setSortMode(next);
  }

  async function handleConfirmDelete() {
    if (!confirmDeleteItem || deletingId) return;
    const target = confirmDeleteItem;
    const chapters = chaptersByItem.get(target.id) ?? [];
    setDeletingId(target.id);
    setDeleteError(null);
    try {
      await deleteBookAndPhysicalFiles(target, chapters);
      setConfirmDeleteItem(null);
      setMenuItemId(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : 'Unable to delete this audio file from phone storage.',
      );
      setConfirmDeleteItem(null);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section aria-label="All Music" className="space-y-4">
      {/* Compact Spotify-Style Header */}
      <div className="rounded-2xl bg-gradient-to-b from-tint-strong/75 via-surface/50 to-transparent px-3.5 py-3 sm:px-5 sm:py-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Music"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-text-primary transition-colors hover:bg-tint-strong"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold tracking-tight text-text-primary sm:text-xl">
                Imported Music
              </h1>
              <p className="text-[11px] text-text-secondary tabular-nums">
                {musicItems.length} {musicItems.length === 1 ? 'track' : 'tracks'}
              </p>
            </div>
          </div>

          {musicItems.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                const first = musicItems[0];
                if (first) playMusicItem(first);
              }}
              aria-label="Play All Music"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent shadow-md transition hover:scale-105 hover:bg-accent-hover"
            >
              <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Simple Action Pills Row */}
        <div className="no-scrollbar mt-3 flex items-center gap-2 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-tint px-3 text-xs font-semibold text-text-primary transition-colors hover:bg-tint-strong"
          >
            <Plus className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            <span>Add</span>
          </button>

          <button
            type="button"
            onClick={() => setEditMode((v) => !v)}
            aria-pressed={editMode}
            className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold transition-colors ${
              editMode
                ? 'bg-contrast text-on-contrast'
                : 'bg-tint text-text-primary hover:bg-tint-strong'
            }`}
          >
            <Pencil className="h-3 w-3" aria-hidden="true" />
            <span>{editMode ? 'Done' : 'Edit'}</span>
          </button>

          {musicItems.length > 1 && onShuffleMusic ? (
            <button
              type="button"
              onClick={onShuffleMusic}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-tint px-3 text-xs font-semibold text-text-primary transition-colors hover:bg-tint-strong"
            >
              <Shuffle className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              <span>Shuffle</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={cycleSortMode}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-tint px-3 text-xs font-semibold text-text-primary transition-colors hover:bg-tint-strong"
          >
            <ArrowUpDown className="h-3 w-3 text-accent" aria-hidden="true" />
            <span>{SORT_LABELS[sortMode]}</span>
          </button>
        </div>
      </div>

      {deleteError ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-xl border border-warn-border bg-warn-bg px-3.5 py-2.5 text-xs text-warn-text"
        >
          <span>{deleteError}</span>
          <button
            type="button"
            onClick={() => setDeleteError(null)}
            className="shrink-0 font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {confirmDeleteItem ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm delete audio"
          className="rounded-xl border border-warn-border bg-surface p-3.5 text-xs shadow-lg"
        >
          <p className="font-semibold text-text-primary">
            Delete &ldquo;{confirmDeleteItem.title}&rdquo; from phone?
          </p>
          <p className="mt-0.5 text-text-secondary">
            This requests Android permission to delete the audio file from device storage and
            removes it from BookTape.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              disabled={Boolean(deletingId)}
              onClick={() => void handleConfirmDelete()}
              className="min-h-9 rounded-full bg-red-600 px-4 font-semibold text-white hover:bg-red-500 disabled:opacity-50"
            >
              {deletingId ? 'Deleting…' : 'Confirm Delete'}
            </button>
            <button
              type="button"
              disabled={Boolean(deletingId)}
              onClick={() => setConfirmDeleteItem(null)}
              className="min-h-9 rounded-full border border-line bg-canvas px-4 font-medium text-text-primary hover:bg-tint"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {musicItems.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-6 text-center">
          <p className="text-sm font-semibold text-text-primary">No music tracks yet</p>
          <p className="mt-1 text-xs text-text-secondary">
            Import local tracks or scan phone audio in Settings.
          </p>
          <button
            type="button"
            onClick={onOpenImport}
            className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-on-accent hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Import Music</span>
          </button>
        </div>
      ) : (
        <div className="space-y-0.5">
          {musicItems.map((item) => {
            const chapters = chaptersByItem.get(item.id) ?? [];
            const firstChapter: TrackChapter | undefined = chapters[0];
            const isPlayingThis =
              activeItemId === item.id ||
              (firstChapter !== undefined && activeChapterId === firstChapter.id);
            const menuOpen = menuItemId === item.id;
            const pickerOpen = playlistPickerItemId === item.id;

            return (
              <div key={item.id} className="space-y-1">
                <div
                  className={`flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors ${
                    isPlayingThis ? 'bg-accent/10' : 'hover:bg-tint'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => playMusicItem(item)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <BookCover
                      coverSource={item.coverSource}
                      coverMimeType={item.coverMimeType}
                      mediaCategory={item.mediaCategory}
                      title={item.title}
                      className="h-11 w-11 shrink-0 rounded-md"
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-sm font-semibold ${
                          isPlayingThis ? 'text-accent' : 'text-text-primary'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="truncate text-xs text-text-secondary">
                        {item.author}
                        {item.totalDurationSec > 0
                          ? ` · ${formatTimestamp(item.totalDurationSec)}`
                          : ''}
                      </p>
                    </div>
                  </button>

                  {editMode ? (
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteError(null);
                        setConfirmDeleteItem(item);
                      }}
                      aria-label={`Delete ${item.title}`}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-danger-icon hover:bg-tint-strong"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setPlaylistPickerItemId(null);
                        setMenuItemId((curr) => (curr === item.id ? null : item.id));
                      }}
                      aria-label={`Track actions for ${item.title}`}
                      aria-expanded={menuOpen}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary"
                    >
                      <MoreVertical className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {menuOpen ? (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuItemId(null);
                        playMusicItem(item);
                      }}
                      className="inline-flex min-h-9 items-center gap-1 rounded-full bg-tint px-3 font-medium text-text-primary hover:bg-tint-strong"
                    >
                      <Play className="h-3 w-3 fill-current text-accent" aria-hidden="true" />
                      <span>Play</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuItemId(null);
                        onOpenBook(item.id);
                      }}
                      className="inline-flex min-h-9 items-center gap-1 rounded-full bg-tint px-3 font-medium text-text-primary hover:bg-tint-strong"
                    >
                      <span>Details</span>
                    </button>
                    {firstChapter && playlists.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setPlaylistPickerItemId((curr) => (curr === item.id ? null : item.id))
                        }
                        className="inline-flex min-h-9 items-center gap-1 rounded-full bg-tint px-3 font-medium text-text-primary hover:bg-tint-strong"
                      >
                        <ListPlus className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                        <span>Add to playlist</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteError(null);
                        setConfirmDeleteItem(item);
                      }}
                      className="inline-flex min-h-9 items-center gap-1 rounded-full bg-red-600/15 px-3 font-semibold text-danger-icon hover:bg-red-600/25"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  </div>
                ) : null}

                {menuOpen && pickerOpen && firstChapter ? (
                  <div className="flex flex-wrap gap-1.5 pl-4 pb-1">
                    {playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => {
                          void addChapterToPlaylist(pl.id, firstChapter.id);
                          setPlaylistPickerItemId(null);
                          setMenuItemId(null);
                        }}
                        className="min-h-8 rounded-full bg-surface-hover px-3 text-xs font-medium text-text-primary hover:bg-accent hover:text-on-accent"
                      >
                        + {pl.name}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
