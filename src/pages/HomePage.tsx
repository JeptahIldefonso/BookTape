import { Play, Upload, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { DiscoverSection } from '../components/discover/DiscoverSection';
import { BookCard } from '../components/library/BookCard';
import { BookCover } from '../components/library/BookCover';
import type { CatalogProvider } from '../lib/discover/types';
import {
  filterLibraryItems,
  formatDurationHuman,
  type CategoryFilter,
} from '../lib/library/filters';
import { useOnlineStatus } from '../lib/network/use-online-status';
import { useLibraryStore } from '../stores/library-store';

interface HomePageProps {
  category?: CategoryFilter;
  onOpenBook: (itemId: string) => void;
  onOpenImport: () => void;
  onPlayBook?: (itemId: string) => void;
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
  discoverProviders,
  onlineOverride,
}: HomePageProps) {
  const detectedOnline = useOnlineStatus();
  const isOnline = onlineOverride ?? detectedOnline;
  const items = useLibraryStore((s) => s.items);
  const chaptersByItem = useLibraryStore((s) => s.chaptersByItem);
  const progressByItem = useLibraryStore((s) => s.progressByItem);
  const [expandedShelf, setExpandedShelf] = useState<'recents' | 'unfinished' | 'completed' | null>(
    null,
  );

  const visibleItems = filterLibraryItems(items, chaptersByItem, {
    category,
    progress: 'all',
    author: 'all',
    year: 'all',
    query: '',
  });

  const unfinishedItems = filterLibraryItems(items, chaptersByItem, {
    category,
    progress: 'in_progress',
    author: 'all',
    year: 'all',
    query: '',
  });

  const completedItems = filterLibraryItems(items, chaptersByItem, {
    category,
    progress: 'completed',
    author: 'all',
    year: 'all',
    query: '',
  });

  const quickGridItems = visibleItems.slice(0, 8);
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
      ) : visibleItems.length === 0 && !isOnline ? (
        <section className="rounded-2xl border border-line bg-surface p-5 text-sm text-text-secondary">
          <p>
            No{' '}
            {category === 'podcasts'
              ? 'podcasts'
              : category === 'audiobook'
                ? 'audiobooks'
                : category === 'video_knowledge'
                  ? 'video knowledge'
                  : 'media'}{' '}
            imported yet.
          </p>
        </section>
      ) : visibleItems.length > 0 ? (
        <>
          {/* Quick Picks Grid: 2x4 Mobile, 4x2 Desktop */}
          {quickGridItems.length > 0 ? (
            <section aria-label="Quick picks" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {quickGridItems.map((item) => (
                <div
                  key={item.id}
                  className="editorial-card group flex h-14 items-center overflow-hidden rounded-[10px] transition-colors duration-150 hover:bg-surface-hover"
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
                      className="mr-2 hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent transition-colors duration-150 hover:bg-accent-hover group-hover:flex"
                    >
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              ))}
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
                      className="editorial-card flex flex-col justify-between gap-3 p-4 transition-colors duration-150 hover:bg-surface-hover"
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
                            className="h-18 w-18 rounded-[8px]"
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

          {visibleItems.length > 0 ? (
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl font-bold tracking-tight">Recents</h2>
                {visibleItems.length > 10 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedShelf((curr) => (curr === 'recents' ? null : 'recents'))
                    }
                    className="text-xs font-semibold text-text-secondary hover:text-text-primary hover:underline"
                  >
                    {expandedShelf === 'recents' ? 'Show less' : 'Show all'}
                  </button>
                ) : null}
              </div>
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1 md:grid md:grid-cols-[repeat(auto-fill,minmax(142px,1fr))] md:overflow-visible">
                {(expandedShelf === 'recents' ? visibleItems : visibleItems.slice(0, 10)).map(
                  (item) => (
                    <div key={item.id} className="w-34 shrink-0 md:w-auto">
                      <BookCard
                        item={item}
                        chapters={chaptersByItem.get(item.id) ?? []}
                        progress={progressByItem.get(item.id)}
                        onOpen={onOpenBook}
                        onPlay={onPlayBook}
                      />
                    </div>
                  ),
                )}
              </div>
            </section>
          ) : null}

          {unfinishedItems.length > 0 ? (
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl font-bold tracking-tight">Unfinished</h2>
                {unfinishedItems.length > 10 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedShelf((curr) => (curr === 'unfinished' ? null : 'unfinished'))
                    }
                    className="text-xs font-semibold text-text-secondary hover:text-text-primary hover:underline"
                  >
                    {expandedShelf === 'unfinished' ? 'Show less' : 'Show all'}
                  </button>
                ) : null}
              </div>
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1 md:grid md:grid-cols-[repeat(auto-fill,minmax(142px,1fr))] md:overflow-visible">
                {(expandedShelf === 'unfinished'
                  ? unfinishedItems
                  : unfinishedItems.slice(0, 10)
                ).map((item) => (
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

          {completedItems.length > 0 ? (
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl font-bold tracking-tight">Completed</h2>
                {completedItems.length > 10 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedShelf((curr) => (curr === 'completed' ? null : 'completed'))
                    }
                    className="text-xs font-semibold text-text-secondary hover:text-text-primary hover:underline"
                  >
                    {expandedShelf === 'completed' ? 'Show less' : 'Show all'}
                  </button>
                ) : null}
              </div>
              <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1 md:grid md:grid-cols-[repeat(auto-fill,minmax(142px,1fr))] md:overflow-visible">
                {(expandedShelf === 'completed'
                  ? completedItems
                  : completedItems.slice(0, 10)
                ).map((item) => (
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
