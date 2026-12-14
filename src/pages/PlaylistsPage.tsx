import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  ListMusic,
  Pencil,
  Play,
  Plus,
  Search,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { BookCover } from '../components/library/BookCover';
import { formatDurationHuman, formatTimestamp } from '../lib/library/filters';
import { useLibraryStore } from '../stores/library-store';
import { usePlayerStore } from '../stores/player-store';
import type { LibraryItem, TrackChapter } from '../types/media';

interface PlaylistsPageProps {
  initialPlaylistId?: string | null;
  onOpenBook: (itemId: string) => void;
  onPlayChapter?: (
    item: LibraryItem,
    chapter: TrackChapter,
    queueChapters?: TrackChapter[],
    shuffled?: boolean,
  ) => void;
}

const PLAYLIST_HERO_GRADIENTS: ReadonlyArray<string> = [
  'bg-gradient-to-b from-[#C2410C]/45 via-[#7C2D12]/20 to-surface',
  'bg-gradient-to-b from-[#BE185D]/40 via-[#831843]/18 to-surface',
  'bg-gradient-to-b from-[#4338CA]/45 via-[#312E81]/20 to-surface',
  'bg-gradient-to-b from-[#0F766E]/42 via-[#134E4A]/18 to-surface',
  'bg-gradient-to-b from-[#B45309]/42 via-[#78350F]/18 to-surface',
];

function pickPlaylistGradient(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return PLAYLIST_HERO_GRADIENTS[hash % PLAYLIST_HERO_GRADIENTS.length] ??
    'bg-gradient-to-b from-[#C2410C]/45 via-[#7C2D12]/20 to-surface';
}

export function PlaylistsPage({
  initialPlaylistId = null,
  onOpenBook,
  onPlayChapter,
}: PlaylistsPageProps) {
  const playlists = useLibraryStore((s) => s.playlists);
  const items = useLibraryStore((s) => s.items);
  const chaptersByItem = useLibraryStore((s) => s.chaptersByItem);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const renamePlaylist = useLibraryStore((s) => s.renamePlaylist);
  const removePlaylist = useLibraryStore((s) => s.removePlaylist);
  const addChapterToPlaylist = useLibraryStore((s) => s.addChapterToPlaylist);
  const reorderPlaylistTrack = useLibraryStore((s) => s.reorderPlaylistTrack);
  const removeChapterFromPlaylist = useLibraryStore((s) => s.removeChapterFromPlaylist);

  const activeQueueChapterId = usePlayerStore(
    (s) => s.queue[s.activeChapterIndex]?.id ?? null,
  );

  const [name, setName] = useState('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(initialPlaylistId);
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [addTracksOpen, setAddTracksOpen] = useState(false);
  const [trackFilter, setTrackFilter] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const chapterLookup = new Map<string, { item: LibraryItem; chapter: TrackChapter }>();
  const allLibraryTracks: Array<{ item: LibraryItem; chapter: TrackChapter }> = [];
  for (const item of items) {
    const chs = chaptersByItem.get(item.id) ?? [];
    for (const ch of chs) {
      const entry = { item, chapter: ch };
      chapterLookup.set(ch.id, entry);
      allLibraryTracks.push(entry);
    }
  }

  const activePlaylist =
    playlists.find((p) => p.id === selectedPlaylistId) ?? playlists[0] ?? null;

  const resolvedTracks = activePlaylist
    ? activePlaylist.chapterIds
        .map((id) => chapterLookup.get(id))
        .filter((v): v is { item: LibraryItem; chapter: TrackChapter } => Boolean(v))
    : [];

  const totalDurationSec = resolvedTracks.reduce((sum, t) => sum + t.chapter.durationSec, 0);
  const firstTrack = resolvedTracks[0];
  const isEditing = activePlaylist ? editingPlaylistId === activePlaylist.id : false;

  // Build up to 4 unique items/covers for Spotify-style 2x2 mosaic collage
  const mosaicItems: LibraryItem[] = [];
  const seenItemIds = new Set<string>();
  for (const entry of resolvedTracks) {
    if (!seenItemIds.has(entry.item.id)) {
      seenItemIds.add(entry.item.id);
      mosaicItems.push(entry.item);
      if (mosaicItems.length === 4) break;
    }
  }

  const filterNeedle = trackFilter.trim().toLowerCase();
  const filteredPickerTracks = filterNeedle
    ? allLibraryTracks.filter(
        ({ item, chapter }) =>
          chapter.title.toLowerCase().includes(filterNeedle) ||
          item.title.toLowerCase().includes(filterNeedle) ||
          item.author.toLowerCase().includes(filterNeedle),
      )
    : allLibraryTracks;

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError('Enter a playlist name first.');
      return;
    }
    try {
      const created = await createPlaylist(trimmed);
      setName('');
      setSelectedPlaylistId(created.id);
      setAddTracksOpen(true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create playlist.');
    }
  }

  async function handleSaveRename(playlistId: string) {
    try {
      await renamePlaylist(playlistId, editingName);
      setEditingPlaylistId(null);
      setEditingName('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to rename playlist.');
    }
  }

  async function handleDeletePlaylist(playlistId: string) {
    try {
      await removePlaylist(playlistId);
      if (selectedPlaylistId === playlistId) {
        setSelectedPlaylistId(null);
      }
      setAddTracksOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to delete playlist.');
    }
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form onSubmit={(e) => void handleCreate(e)} className="flex min-w-0 flex-1 max-w-lg gap-2">
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="New playlist name (e.g. Epistemology)"
            className="h-9 min-w-0 flex-1 rounded-full border border-line bg-surface px-4 text-xs text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-on-accent hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Create Playlist</span>
          </button>
        </form>

        {playlists.length > 1 ? (
          <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5">
            {playlists.map((pl) => {
              const selected = activePlaylist?.id === pl.id;
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => {
                    setSelectedPlaylistId(pl.id);
                    setEditingPlaylistId(null);
                  }}
                  className={`h-8 shrink-0 rounded-full px-3.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    selected
                      ? 'bg-contrast text-on-contrast'
                      : 'border border-line bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                  }`}
                >
                  {pl.name}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {formError ? (
        <p role="alert" className="text-xs font-medium text-danger-icon">
          {formError}
        </p>
      ) : null}

      {!activePlaylist ? (
        <div className="rounded-2xl border border-line bg-surface p-6 text-sm text-text-secondary">
          No playlists yet. Create one above to start mixing tracks, podcasts, or audiobook chapters.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          {/* Spotify-Inspired Playlist Gradient Hero Banner */}
          <div
            className={`p-5 sm:p-7 ${pickPlaylistGradient(activePlaylist.name)}`}
          >
            <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
              {/* 2x2 Mosaic Cover Collage or Cover Square */}
              <div className="h-32 w-32 shrink-0 overflow-hidden rounded-xl border border-line/40 bg-dock shadow-2xl sm:h-40 sm:w-40">
                {mosaicItems.length >= 2 ? (
                  <div className="grid h-full w-full grid-cols-2 grid-rows-2">
                    {[0, 1, 2, 3].map((slot) => {
                      const coverItem = mosaicItems[slot % mosaicItems.length];
                      return coverItem ? (
                        <BookCover
                          key={`${coverItem.id}-${slot}`}
                          coverSource={coverItem.coverSource}
                          coverMimeType={coverItem.coverMimeType}
                          mediaCategory={coverItem.mediaCategory}
                          title={coverItem.title}
                          className="h-full w-full rounded-none"
                        />
                      ) : null;
                    })}
                  </div>
                ) : mosaicItems[0] ? (
                  <BookCover
                    coverSource={mosaicItems[0].coverSource}
                    coverMimeType={mosaicItems[0].coverMimeType}
                    mediaCategory={mosaicItems[0].mediaCategory}
                    title={mosaicItems[0].title}
                    className="h-full w-full rounded-none"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#FFCEE6] to-[#F9A8D4] text-[#831843]">
                    <ListMusic className="h-12 w-12" strokeWidth={1.6} aria-hidden="true" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-text-secondary">
                  Playlist
                </p>

                {isEditing ? (
                  <div className="flex max-w-md items-center gap-2">
                    <input
                      aria-label="Edit playlist name"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="min-h-11 flex-1 rounded-xl border border-line bg-canvas/90 px-3 text-base font-semibold text-text-primary"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveRename(activePlaylist.id)}
                      aria-label="Save name"
                      className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-accent text-on-accent hover:bg-accent-hover"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <h2 className="truncate text-3xl font-bold tracking-tight text-text-primary sm:text-5xl">
                    {activePlaylist.name}
                  </h2>
                )}

                <p className="text-xs text-text-secondary sm:text-sm">
                  {resolvedTracks.length} tracks
                  {totalDurationSec > 0 ? ` · ${formatDurationHuman(totalDurationSec)}` : ''}
                </p>
              </div>
            </div>

            {/* Action Bar matching Spotify Playlist Controls */}
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              {firstTrack && onPlayChapter ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      onPlayChapter(
                        firstTrack.item,
                        firstTrack.chapter,
                        resolvedTracks.map((t) => t.chapter),
                      )
                    }
                    aria-label={`Play ${activePlaylist.name}`}
                    className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-on-accent shadow-lg transition hover:scale-105 hover:bg-accent-hover"
                  >
                    <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
                  </button>

                  {resolvedTracks.length > 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        onPlayChapter(
                          firstTrack.item,
                          firstTrack.chapter,
                          resolvedTracks.map((t) => t.chapter),
                          true,
                        )
                      }
                      aria-label={`Shuffle ${activePlaylist.name}`}
                      title={`Shuffle ${activePlaylist.name}`}
                      className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface/80 text-text-secondary transition-colors hover:bg-surface-hover hover:text-accent"
                    >
                      <Shuffle className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </>
              ) : null}

              <button
                type="button"
                onClick={() => setAddTracksOpen((v) => !v)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors ${
                  addTracksOpen
                    ? 'border-accent bg-accent text-on-accent'
                    : 'border-line bg-surface/80 text-text-primary hover:bg-surface-hover'
                }`}
              >
                {addTracksOpen ? (
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{addTracksOpen ? 'Done Adding' : 'Add'}</span>
              </button>

              {!isEditing ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlaylistId(activePlaylist.id);
                    setEditingName(activePlaylist.name);
                  }}
                  aria-label={`Rename playlist ${activePlaylist.name}`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface/80 px-3.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Name &amp; details</span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => void handleDeletePlaylist(activePlaylist.id)}
                aria-label={`Delete playlist ${activePlaylist.name}`}
                className="ml-auto flex h-9 w-9 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-tint-strong hover:text-danger-icon"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Inline Add-From-Library Drawer inside Playlist */}
          {addTracksOpen ? (
            <div className="border-t border-line bg-canvas/55 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                  Add songs, chapters, or episodes
                </p>
                <div className="relative w-full max-w-xs">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={trackFilter}
                    onChange={(e) => setTrackFilter(e.target.value)}
                    placeholder="Filter library tracks…"
                    className="h-8 w-full rounded-full border border-line bg-surface pl-8 pr-3 text-xs text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none"
                  />
                </div>
              </div>

              {filteredPickerTracks.length === 0 ? (
                <p className="text-xs text-text-secondary">
                  {allLibraryTracks.length === 0
                    ? 'Import audio or video files first to add them to this playlist.'
                    : 'No matching library tracks.'}
                </p>
              ) : (
                <div className="max-h-64 divide-y divide-line/60 overflow-y-auto rounded-xl border border-line bg-surface">
                  {filteredPickerTracks.slice(0, 60).map(({ item, chapter }) => {
                    const alreadyAdded = activePlaylist.chapterIds.includes(chapter.id);
                    return (
                      <div
                        key={chapter.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <BookCover
                            coverSource={item.coverSource}
                            coverMimeType={item.coverMimeType}
                            mediaCategory={item.mediaCategory}
                            title={item.title}
                            className="h-8 w-8 shrink-0 rounded"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-text-primary">{chapter.title}</p>
                            <p className="truncate text-[11px] text-text-secondary">
                              {item.title} · {item.author}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={alreadyAdded}
                          onClick={() => void addChapterToPlaylist(activePlaylist.id, chapter.id)}
                          className={`h-7 shrink-0 rounded-full px-3 text-[11px] font-semibold transition-colors ${
                            alreadyAdded
                              ? 'border border-line text-accent opacity-75'
                              : 'border border-line bg-surface-hover text-text-primary hover:bg-accent hover:text-on-accent'
                          }`}
                        >
                          {alreadyAdded ? 'Added' : '+ Add'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {/* Spotify-Inspired Track Table */}
          <div className="border-t border-line px-3 pb-4 pt-2 sm:px-5">
            {resolvedTracks.length === 0 ? (
              <p className="py-6 text-center text-xs text-text-secondary">
                This playlist is empty. Click <strong className="text-text-primary">+ Add</strong>{' '}
                above to pick tracks from your library.
              </p>
            ) : (
              <div>
                <div className="grid grid-cols-[2rem_1fr_auto] items-center gap-3 border-b border-line px-2 py-2 text-[11px] font-medium uppercase tracking-wider text-text-secondary md:grid-cols-[2rem_1.5fr_1fr_auto]">
                  <span className="text-center">#</span>
                  <span>Title</span>
                  <span className="hidden md:block">Album / Book</span>
                  <span className="flex items-center justify-end pr-2">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </div>

                <div className="divide-y divide-line/40">
                  {resolvedTracks.map(({ item, chapter }, idx) => {
                    const isPlayingRow = activeQueueChapterId === chapter.id;
                    return (
                      <div
                        key={chapter.id}
                        className={`group grid grid-cols-[2rem_1fr_auto] items-center gap-3 rounded-lg px-2 py-1.5 text-xs transition-colors hover:bg-tint md:grid-cols-[2rem_1.5fr_1fr_auto] ${
                          isPlayingRow ? 'bg-tint/70' : ''
                        }`}
                      >
                        <span
                          className={`text-center tabular-nums ${
                            isPlayingRow ? 'font-bold text-accent' : 'text-text-secondary'
                          }`}
                        >
                          {idx + 1}
                        </span>

                        <button
                          type="button"
                          onClick={() =>
                            onPlayChapter
                              ? onPlayChapter(
                                  item,
                                  chapter,
                                  resolvedTracks.map((t) => t.chapter),
                                )
                              : onOpenBook(item.id)
                          }
                          className="flex min-w-0 items-center gap-2.5 text-left"
                        >
                          <BookCover
                            coverSource={item.coverSource}
                            coverMimeType={item.coverMimeType}
                            mediaCategory={item.mediaCategory}
                            title={item.title}
                            className="h-9 w-9 shrink-0 rounded"
                          />
                          <div className="min-w-0">
                            <p
                              className={`truncate font-medium ${
                                isPlayingRow ? 'text-accent' : 'text-text-primary'
                              }`}
                            >
                              {chapter.title}
                            </p>
                            <p className="truncate text-[11px] text-text-secondary">
                              {item.author}
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => onOpenBook(item.id)}
                          className="hidden min-w-0 truncate text-left text-text-secondary hover:text-text-primary hover:underline md:block"
                        >
                          {item.title}
                        </button>

                        <div className="flex items-center justify-end gap-0.5">
                          <span className="mr-1.5 tabular-nums text-text-secondary">
                            {formatTimestamp(chapter.durationSec)}
                          </span>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() =>
                              void reorderPlaylistTrack(activePlaylist.id, idx, -1)
                            }
                            aria-label={`Move ${chapter.title} up`}
                            className="flex min-h-9 min-w-9 items-center justify-center rounded-lg text-text-secondary hover:text-text-primary disabled:opacity-25"
                          >
                            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === resolvedTracks.length - 1}
                            onClick={() =>
                              void reorderPlaylistTrack(activePlaylist.id, idx, 1)
                            }
                            aria-label={`Move ${chapter.title} down`}
                            className="flex min-h-9 min-w-9 items-center justify-center rounded-lg text-text-secondary hover:text-text-primary disabled:opacity-25"
                          >
                            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void removeChapterFromPlaylist(activePlaylist.id, chapter.id)
                            }
                            aria-label={`Remove ${chapter.title} from playlist`}
                            className="flex min-h-9 min-w-9 items-center justify-center rounded-lg text-text-secondary hover:text-danger-icon"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
