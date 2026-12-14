import { ArrowRight, ListMusic, Play, Plus, Shuffle, Upload, WifiOff } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { DiscoverSection } from '../components/discover/DiscoverSection';
import { BookCard } from '../components/library/BookCard';
import { BookCover } from '../components/library/BookCover';
import type { CatalogProvider } from '../lib/discover/types';
import {
  computeItemFraction,
  filterLibraryItems,
  formatDurationHuman,
  formatTimestamp,
  type CategoryFilter,
  type ProgressFilter,
} from '../lib/library/filters';
import { useOnlineStatus } from '../lib/network/use-online-status';
import { useLibraryStore } from '../stores/library-store';
import type { LibraryItem, TrackChapter } from '../types/media';

interface HomePageProps {
  category?: CategoryFilter;
  onOpenBook: (itemId: string) => void;
  onOpenImport: () => void;
  onPlayBook?: (itemId: string) => void;
  onOpenPlaylists?: () => void;
  onOpenPlaylistDetail?: (playlistId: string) => void;
  onPlayPlaylist?: (item: LibraryItem, chapter: TrackChapter, queueChapters: TrackChapter[]) => void;
  onShowAllLibrary?: (progress: ProgressFilter, categoryOverride?: CategoryFilter) => void;
  onShuffleMusic?: () => void;
  discoverProviders?: {
    audiobooks?: CatalogProvider;
    podcasts?: CatalogProvider;
  };
  onlineOverride?: boolean;
}

export function HomePage({
  category = 'all',
  onOpenBook,
  onOpenImport,
  onPlayBook,
  onOpenPlaylists,
  onOpenPlaylistDetail,
  onPlayPlaylist,
  onShowAllLibrary,
  onShuffleMusic,
  discoverProviders,
  onlineOverride,
}: HomePageProps) {
  const detectedOnline = useOnlineStatus();
  const isOnline = onlineOverride ?? detectedOnline;
  const items = useLibraryStore((s) => s.items);
  const chaptersByItem = useLibraryStore((s) => s.chaptersByItem);
  const progressByItem = useLibraryStore((s) => s.progressByItem);
  const playlists = useLibraryStore((s) => s.playlists);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  const visibleItems = filterLibraryItems(items, progressByItem, chaptersByItem, {
    category,
    progress: 'all',
    author: 'all',
    year: 'all',
    query: '',
  });

  const continueItems = filterLibraryItems(items, progressByItem, chaptersByItem, {
    category,
    progress: 'continue',
    author: 'all',
    year: 'all',
    query: '',
  });

  const unfinishedItems = filterLibraryItems(items, progressByItem, chaptersByItem, {
    category,
    progress: 'in_progress',
    author: 'all',
    year: 'all',
    query: '',
  });

  const completedItems = filterLibraryItems(items, progressByItem, chaptersByItem, {
    category,
    progress: 'completed',
    author: 'all',
    year: 'all',
    query: '',
  });

  const musicTrackCount = items
    .filter((i) => i.mediaCategory === 'music')
    .reduce((sum, i) => sum + (chaptersByItem.get(i.id)?.length ?? 0), 0);

  const itemLookup = new Map(items.map((i) => [i.id, i]));
  const chapterLookup = new Map<string, { item: LibraryItem; chapter: TrackChapter }>();
  for (const libItem of items) {
    for (const ch of chaptersByItem.get(libItem.id) ?? []) {
      chapterLookup.set(ch.id, { item: libItem, chapter: ch });
    }
  }

  const musicItems = visibleItems.filter((i) => i.mediaCategory === 'music');
  const nonMusicVisibleItems = visibleItems.filter((i) => i.mediaCategory !== 'music');
  const nonMusicContinueItems = continueItems.filter((i) => i.mediaCategory !== 'music');
  const nonMusicUnfinishedItems = unfinishedItems.filter((i) => i.mediaCategory !== 'music');
  const nonMusicCompletedItems = completedItems.filter((i) => i.mediaCategory !== 'music');

  const quickGridItems = (category === 'all' ? nonMusicVisibleItems : visibleItems).slice(0, 8);
  const showSpotlight =
    (category === 'audiobook' || category === 'podcasts') && visibleItems.length > 0;

  return (
    <div className="space-y-6">
      {!isOnline ? (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-xs text-text-secondary"
        >
          <WifiOff className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <span>
            Offline mode — Discover hidden. Showing your offline-ready library.
          </span>
        </div>
      ) : null}

      {/* Compact Top Local Import Action (hidden in Video Knowledge where it shares row with + Add URL) */}
      {category !== 'video_knowledge' ? (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-4 text-xs font-semibold text-text-primary transition-colors hover:bg-tint-strong md:min-h-9"
          >
            <Upload className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            <span>Import Local ZIP / Audio</span>
          </button>
        </div>
      ) : null}

      {items.length === 0 && !isOnline ? (
        <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <h2 className="text-lg font-semibold">No offline media saved yet</h2>
          <p className="mt-1 max-w-xl text-sm text-text-secondary">
            Connect to the internet to browse LibriVox audiobooks &amp; podcasts, or import files
            already on your phone.
          </p>
        </section>
      ) : visibleItems.length === 0 && (!isOnline || category === 'music') ? (
        <section className="rounded-2xl border border-line bg-surface p-5 text-sm text-text-secondary">
          <p>
            No{' '}
            {category === 'podcasts'
              ? 'podcasts'
              : category === 'audiobook'
                ? 'audiobooks'
                : category}{' '}
            imported yet.
          </p>
        </section>
      ) : visibleItems.length > 0 ? (
        <>
          {/* Quick Picks Grid: 2x4 Mobile, 4x2 Desktop (non-music only) */}
          {category !== 'music' && quickGridItems.length > 0 ? (
            <section aria-label="Quick picks" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {quickGridItems.map((item) => (
                <div
                  key={item.id}
                  className="group flex h-14 items-center overflow-hidden rounded-md bg-tint transition-colors hover:bg-tint-strong"
                >
                  <button
                    type="button"
                    onClick={() => onOpenBook(item.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 pr-2 text-left"
                  >
                    <BookCover
                      coverSource={item.coverSource}
                      coverMimeType={item.coverMimeType}
                      mediaCategory={item.mediaCategory}
                      title={item.title}
                      className="h-14 w-14 shrink-0 rounded-none"
                    />
                    <span className="line-clamp-2 min-w-0 text-xs font-semibold leading-tight text-text-primary">
                      {item.title}
                    </span>
                  </button>
                  {onPlayBook ? (
                    <button
                      type="button"
                      onClick={() => onPlayBook(item.id)}
                      aria-label={`Play ${item.title}`}
                      className="mr-2 hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent shadow-md transition hover:scale-105 group-hover:flex"
                    >
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              ))}
            </section>
          ) : null}

          {(category === 'music' || category === 'all') && musicTrackCount >= 1 && onShuffleMusic ? (
            <div className="flex items-center">
              <button
                type="button"
                onClick={onShuffleMusic}
                aria-label="Shuffle"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-on-accent shadow-sm transition hover:scale-[1.02] hover:bg-accent-hover"
              >
                <Shuffle className="h-4 w-4" aria-hidden="true" />
                <span>Shuffle</span>
              </button>
            </div>
          ) : null}

          {(category === 'music' || category === 'all') && musicItems.length > 0 ? (
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl font-bold tracking-tight">Imported Music</h2>
              </div>
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1 md:grid md:grid-cols-5 md:overflow-visible">
                {musicItems.slice(0, 4).map((item) => (
                  <div key={item.id} className="w-34 shrink-0 md:w-auto">
                    <BookCard
                      item={item}
                      chapters={chaptersByItem.get(item.id) ?? []}
                      progress={progressByItem.get(item.id)}
                      onOpen={onOpenBook}
                      onPlay={onPlayBook}
                    />
                  </div>
                ))}
                {onShowAllLibrary ? (
                  <button
                    type="button"
                    onClick={() => onShowAllLibrary('all', 'music')}
                    className="flex w-34 shrink-0 flex-col justify-between rounded-lg border border-line/70 bg-surface p-2 text-left transition-colors hover:bg-surface-hover md:w-auto"
                  >
                    <div className="flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-md bg-gradient-to-br from-accent/20 via-tint-strong to-tint p-3 text-center">
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-on-accent shadow-sm">
                        <ArrowRight className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="text-xs font-semibold leading-tight text-text-primary">
                        Show All Music ({musicItems.length})
                      </span>
                    </div>
                    <div className="mt-2">
                      <p className="truncate text-xs font-semibold text-text-primary">All tracks</p>
                      <p className="truncate text-[11px] text-text-secondary">
                        Open full library
                      </p>
                    </div>
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}

          {category !== 'music' && nonMusicContinueItems.length > 0 ? (
            <section className="space-y-2">
              <h2 className="text-lg font-bold">Continue Listening</h2>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {nonMusicContinueItems.slice(0, 6).map((item) => {
                  const prog = progressByItem.get(item.id);
                  const chapters = chaptersByItem.get(item.id) ?? [];
                  const activeChapter = chapters.find((c) => c.id === prog?.chapterId);
                  const pct = Math.round(computeItemFraction(item, chapters, prog) * 100);

                  return (
                    <div
                      key={item.id}
                      className="relative flex items-center gap-2.5 overflow-hidden rounded-lg border border-line/60 bg-surface px-2.5 py-1.5 transition-colors hover:bg-surface-hover"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenBook(item.id)}
                        className="h-10 w-10 shrink-0"
                      >
                        <BookCover
                          coverSource={item.coverSource}
                          coverMimeType={item.coverMimeType}
                          mediaCategory={item.mediaCategory}
                          title={item.title}
                          className="h-10 w-10 rounded-md"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenBook(item.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-xs font-semibold text-text-primary">
                          {item.title}
                        </p>
                        <p className="truncate text-[11px] tabular-nums text-text-secondary">
                          {activeChapter
                            ? `Ch. ${activeChapter.chapterNumber} · ${prog ? formatTimestamp(prog.positionSec) : '00:00'} (${pct}%)`
                            : `${item.author} · ${pct}%`}
                        </p>
                      </button>
                      {onPlayBook ? (
                        <button
                          type="button"
                          onClick={() => onPlayBook(item.id)}
                          aria-label={`Resume ${item.title}`}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent transition-colors hover:bg-accent-hover"
                        >
                          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        </button>
                      ) : null}
                      <div className="absolute inset-x-0 bottom-0 h-0.5 bg-tint">
                        <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Filtered Editorial Spotlight for Audiobooks & Podcasts */}
          {showSpotlight ? (
            <section className="space-y-2.5">
              <h2 className="text-lg font-bold">
                {category === 'audiobook' ? 'Audiobooks for You' : 'Podcast Episodes'}
              </h2>
              <div className="grid gap-3 md:grid-cols-2">
                {visibleItems.slice(0, 2).map((item) => {
                  const prog = progressByItem.get(item.id);
                  return (
                    <div
                      key={item.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-surface p-4 transition-colors hover:bg-surface-hover"
                    >
                      <div className="flex items-start gap-3.5">
                        <button
                          type="button"
                          onClick={() => onOpenBook(item.id)}
                          className="h-18 w-18 shrink-0"
                        >
                          <BookCover
                            coverSource={item.coverSource}
                            coverMimeType={item.coverMimeType}
                            mediaCategory={item.mediaCategory}
                            title={item.title}
                            className="h-18 w-18 rounded-lg shadow-sm"
                          />
                        </button>
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => onOpenBook(item.id)}
                            className="text-left"
                          >
                            <h3 className="line-clamp-2 text-sm font-bold text-text-primary">
                              {item.title}
                            </h3>
                          </button>
                          <p className="mt-0.5 truncate text-xs text-text-secondary">
                            {item.author}
                            {item.year ? ` · ${item.year}` : ''} ·{' '}
                            {formatDurationHuman(item.totalDurationSec)}
                          </p>
                          <p className="mt-1.5 line-clamp-2 text-xs text-text-secondary">
                            {item.description.trim()
                              ? item.description
                              : `${item.chapterCount} ${
                                  item.mediaCategory === 'podcast_video' ? 'episodes' : 'chapters'
                                } ready for offline listening.`}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenBook(item.id)}
                          className="text-xs font-medium text-text-secondary hover:text-text-primary"
                        >
                          View details
                        </button>
                        {onPlayBook ? (
                          <button
                            type="button"
                            onClick={() => onPlayBook(item.id)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-semibold text-on-accent hover:bg-accent-hover"
                          >
                            <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                            <span>{prog ? 'Resume' : 'Listen'}</span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {category === 'music' || (category === 'all' && playlists.length > 0) ? (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl font-bold tracking-tight">
                  {category === 'music' ? 'Playlists' : 'Your playlists'}
                </h2>
                <div className="flex items-center gap-2">
                  {category === 'music' ? (
                    <button
                      type="button"
                      onClick={() => setCreatingPlaylist((prev) => !prev)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Create Playlist</span>
                    </button>
                  ) : null}
                  {playlists.length > 0 && onOpenPlaylists ? (
                    <button
                      type="button"
                      onClick={onOpenPlaylists}
                      className="text-xs font-semibold text-text-secondary hover:text-text-primary hover:underline"
                    >
                      Show all
                    </button>
                  ) : null}
                </div>
              </div>
              {creatingPlaylist ? (
                <form
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    const trimmed = newPlaylistName.trim();
                    if (!trimmed) return;
                    void createPlaylist(trimmed).then((created) => {
                      setNewPlaylistName('');
                      setCreatingPlaylist(false);
                      onOpenPlaylistDetail?.(created.id);
                    });
                  }}
                  className="flex items-center gap-2 rounded-xl border border-line bg-surface p-2.5"
                >
                  <input
                    type="text"
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder="Playlist name (e.g. Late Night)"
                    aria-label="New playlist name"
                    className="min-h-10 min-w-0 flex-1 rounded-full border border-line bg-canvas px-3.5 text-xs text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="min-h-10 shrink-0 rounded-full bg-accent px-4 text-xs font-semibold text-on-accent hover:bg-accent-hover"
                  >
                    Create
                  </button>
                </form>
              ) : null}
              {playlists.length === 0 ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3.5">
                  <p className="text-xs text-text-secondary">
                    No playlists yet. Create one to organize your offline tracks.
                  </p>
                </div>
              ) : (
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1 md:grid md:grid-cols-[repeat(auto-fill,minmax(142px,1fr))] md:overflow-visible">
                {playlists.slice(0, 8).map((pl) => {
                  const plTracks = pl.chapterIds
                    .map((cid) => chapterLookup.get(cid))
                    .filter((v): v is { item: LibraryItem; chapter: TrackChapter } => Boolean(v));
                  const collageItems: LibraryItem[] = [];
                  const seenIds = new Set<string>();
                  for (const tr of plTracks) {
                    const resolvedItem = itemLookup.get(tr.item.id);
                    if (resolvedItem && !seenIds.has(resolvedItem.id)) {
                      seenIds.add(resolvedItem.id);
                      collageItems.push(resolvedItem);
                      if (collageItems.length === 4) break;
                    }
                  }
                  const first = plTracks[0];
                  const openDetail = () => {
                    if (onOpenPlaylistDetail) {
                      onOpenPlaylistDetail(pl.id);
                    } else {
                      onOpenPlaylists?.();
                    }
                  };

                  return (
                    <article
                      key={pl.id}
                      className="group relative flex w-34 shrink-0 flex-col rounded-lg bg-transparent p-2 transition-colors hover:bg-tint md:w-auto"
                    >
                      <div className="relative">
                        <button
                          type="button"
                          onClick={openDetail}
                          className="block aspect-square w-full overflow-hidden rounded-md bg-surface shadow-md focus:outline-none"
                        >
                          {collageItems.length >= 2 ? (
                            <div className="grid h-full w-full grid-cols-2 grid-rows-2">
                              {[0, 1, 2, 3].map((slot) => {
                                const cItem = collageItems[slot % collageItems.length];
                                return cItem ? (
                                  <BookCover
                                    key={`${cItem.id}-${slot}`}
                                    coverSource={cItem.coverSource}
                                    coverMimeType={cItem.coverMimeType}
                                    mediaCategory={cItem.mediaCategory}
                                    title={cItem.title}
                                    className="h-full w-full rounded-none"
                                  />
                                ) : null;
                              })}
                            </div>
                          ) : collageItems[0] ? (
                            <BookCover
                              coverSource={collageItems[0].coverSource}
                              coverMimeType={collageItems[0].coverMimeType}
                              mediaCategory={collageItems[0].mediaCategory}
                              title={collageItems[0].title}
                              className="h-full w-full rounded-none"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#FFCEE6] to-[#F9A8D4] text-[#831843]">
                              <ListMusic className="h-9 w-9" aria-hidden="true" />
                            </div>
                          )}
                        </button>
                        {first && onPlayPlaylist ? (
                          <button
                            type="button"
                            onClick={() =>
                              onPlayPlaylist(
                                first.item,
                                first.chapter,
                                plTracks.map((t) => t.chapter),
                              )
                            }
                            aria-label={`Play ${pl.name}`}
                            className="absolute bottom-2 right-2 flex h-10 w-10 items-center justify-center rounded-full bg-accent text-on-accent shadow-lg transition hover:scale-105 hover:bg-accent-hover md:translate-y-1 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100 md:focus:translate-y-0 md:focus:opacity-100"
                          >
                            <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={openDetail}
                        className="mt-2 text-left"
                      >
                        <p className="line-clamp-1 text-sm font-semibold text-text-primary">
                          {pl.name}
                        </p>
                        <p className="truncate text-xs text-text-secondary">
                          Playlist · {plTracks.length} {plTracks.length === 1 ? 'track' : 'tracks'}
                        </p>
                      </button>
                    </article>
                  );
                })}
              </div>
              )}
            </section>
          ) : null}

          {category !== 'music' && nonMusicVisibleItems.length > 0 ? (
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl font-bold tracking-tight">Recents</h2>
                {onShowAllLibrary ? (
                  <button
                    type="button"
                    onClick={() => onShowAllLibrary('all')}
                    className="text-xs font-semibold text-text-secondary hover:text-text-primary hover:underline"
                  >
                    Show all
                  </button>
                ) : null}
              </div>
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1 md:grid md:grid-cols-[repeat(auto-fill,minmax(142px,1fr))] md:overflow-visible">
                {nonMusicVisibleItems.slice(0, 10).map((item) => (
                  <div key={item.id} className="w-34 shrink-0 md:w-auto">
                    <BookCard
                      item={item}
                      chapters={chaptersByItem.get(item.id) ?? []}
                      progress={progressByItem.get(item.id)}
                      onOpen={onOpenBook}
                      onPlay={onPlayBook}
                    />
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {category !== 'music' && nonMusicUnfinishedItems.length > 0 ? (
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl font-bold tracking-tight">Unfinished</h2>
                {onShowAllLibrary ? (
                  <button
                    type="button"
                    onClick={() => onShowAllLibrary('in_progress')}
                    className="text-xs font-semibold text-text-secondary hover:text-text-primary hover:underline"
                  >
                    Show all
                  </button>
                ) : null}
              </div>
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1 md:grid md:grid-cols-[repeat(auto-fill,minmax(142px,1fr))] md:overflow-visible">
                {nonMusicUnfinishedItems.map((item) => (
                  <div key={item.id} className="w-34 shrink-0 md:w-auto">
                    <BookCard
                      item={item}
                      chapters={chaptersByItem.get(item.id) ?? []}
                      progress={progressByItem.get(item.id)}
                      onOpen={onOpenBook}
                      onPlay={onPlayBook}
                    />
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {category !== 'music' && nonMusicCompletedItems.length > 0 ? (
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl font-bold tracking-tight">Completed</h2>
                {onShowAllLibrary ? (
                  <button
                    type="button"
                    onClick={() => onShowAllLibrary('completed')}
                    className="text-xs font-semibold text-text-secondary hover:text-text-primary hover:underline"
                  >
                    Show all
                  </button>
                ) : null}
              </div>
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1 md:grid md:grid-cols-[repeat(auto-fill,minmax(142px,1fr))] md:overflow-visible">
                {nonMusicCompletedItems.map((item) => (
                  <div key={item.id} className="w-34 shrink-0 md:w-auto">
                    <BookCard
                      item={item}
                      chapters={chaptersByItem.get(item.id) ?? []}
                      progress={progressByItem.get(item.id)}
                      onOpen={onOpenBook}
                      onPlay={onPlayBook}
                    />
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      <DiscoverSection
        activeCategory={category}
        online={isOnline}
        items={items}
        onOpenSavedBook={onOpenBook}
        onOpenImport={onOpenImport}
        audiobookProvider={discoverProviders?.audiobooks}
        podcastProvider={discoverProviders?.podcasts}
      />
    </div>
  );
}
