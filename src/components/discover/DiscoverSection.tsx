import { BookOpen, CheckCircle2, Loader2, Podcast, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { LibriVoxCatalogProvider } from '../../lib/discover/audiobooks-catalog';
import { PodcastCatalogProvider } from '../../lib/discover/podcasts-catalog';
import {
  DISCOVER_SORT_OPTIONS,
  type CatalogProvider,
  type DiscoverCatalogItem,
  type DiscoverMode,
  type DiscoverSortOrder,
} from '../../lib/discover/types';
import { formatDurationHuman, type CategoryFilter } from '../../lib/library/filters';
import type { LibraryItem } from '../../types/media';
import { GenreCoverFallback } from '../library/BookCover';
import { DiscoverDetailModal } from './DiscoverDetailModal';

interface DiscoverSectionProps {
  activeCategory: CategoryFilter;
  online: boolean;
  items: ReadonlyArray<LibraryItem>;
  onOpenSavedBook: (itemId: string) => void;
  audiobookProvider?: CatalogProvider;
  podcastProvider?: CatalogProvider;
  expandAllByDefault?: boolean;
}

const defaultAudiobookProvider = new LibriVoxCatalogProvider();
const defaultPodcastProvider = new PodcastCatalogProvider();

const SPOTLIGHT_CARD_THEMES = [
  'bg-gradient-to-b from-[#134E5E] to-[#0B2E38] text-white',
  'bg-gradient-to-b from-[#991B1B] to-[#5B1010] text-white',
] as const;

function DiscoverCardCover({
  item,
  className = 'aspect-square w-full rounded-md',
}: {
  item: DiscoverCatalogItem;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className={`relative overflow-hidden bg-surface ${className}`}>
      {item.coverUrl && !imgFailed ? (
        <img
          src={item.coverUrl}
          alt={`${item.title} cover`}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <GenreCoverFallback
          mediaCategory={item.mode === 'audiobooks' ? 'audiobook' : 'podcast_audio'}
          title={item.title}
        />
      )}
    </div>
  );
}

export function DiscoverSection({
  activeCategory,
  online,
  items,
  onOpenSavedBook,
  audiobookProvider = defaultAudiobookProvider,
  podcastProvider = defaultPodcastProvider,
  expandAllByDefault = false,
}: DiscoverSectionProps) {
  const [modeOverride, setModeOverride] = useState<{
    category: CategoryFilter;
    mode: DiscoverMode;
  } | null>(null);
  const [sortOrder, setSortOrder] = useState<DiscoverSortOrder>('popular');
  const [queryInput, setQueryInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [showAllShelf, setShowAllShelf] = useState(expandAllByDefault);
  const [fetchState, setFetchState] = useState<{
    key: string;
    items: DiscoverCatalogItem[];
    error: string | null;
  } | null>(null);
  const [selectedItem, setSelectedItem] = useState<DiscoverCatalogItem | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const defaultMode: DiscoverMode = activeCategory === 'podcasts' ? 'podcasts' : 'audiobooks';
  const mode = modeOverride?.category === activeCategory ? modeOverride.mode : defaultMode;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryInput);
      setPage(1);
    }, 450);
    return () => clearTimeout(timer);
  }, [queryInput]);

  const savedByFingerprint = useMemo(
    () => new Map(items.map((item) => [item.fingerprint, item])),
    [items],
  );

  const activeProvider = mode === 'audiobooks' ? audiobookProvider : podcastProvider;
  const trimmedQuery = debouncedQuery.trim();
  const requestKey = `${mode}:${sortOrder}:${trimmedQuery}:${page}:${retryToken}`;

  useEffect(() => {
    if (!online || activeCategory === 'music') {
      return;
    }

    const controller = new AbortController();

    void activeProvider
      .search({
        query: debouncedQuery,
        sort: sortOrder,
        page,
        signal: controller.signal,
      })
      .then((fetched) => {
        if (!controller.signal.aborted) {
          setFetchState({ key: requestKey, items: fetched, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setFetchState({
            key: requestKey,
            items: [],
            error: err instanceof Error ? err.message : 'Unable to reach online Discover catalog.',
          });
        }
      });

    return () => {
      controller.abort();
    };
  }, [activeCategory, activeProvider, debouncedQuery, online, page, requestKey, sortOrder]);

  // Keep offline experience distraction-free and skip Music since CC Music is deferred
  if (!online || activeCategory === 'music') {
    return null;
  }

  const loading = fetchState?.key !== requestKey;
  const results = fetchState?.key === requestKey ? fetchState.items : [];
  const errorMsg = fetchState?.key === requestKey ? fetchState.error : null;

  const isBrowsePopular = !trimmedQuery && sortOrder === 'popular';
  const featuredItems = isBrowsePopular && results.length >= 2 ? results.slice(0, 2) : [];
  const shelfSource = isBrowsePopular && results.length >= 2 ? results.slice(2) : results;
  const visibleShelfItems = showAllShelf ? shelfSource : shelfSource.slice(0, 8);

  return (
    <section aria-label="Discover Online" className="space-y-5">
      {/* Compact Formal Header & Controls */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-1 text-base font-bold tracking-tight text-text-primary md:text-lg">
            Discover
          </h2>

          {/* Mode Pills: Audiobooks | Podcasts */}
          <div role="group" aria-label="Discover catalog mode" className="flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={mode === 'audiobooks'}
              onClick={() => {
                setPage(1);
                setShowAllShelf(expandAllByDefault);
                setModeOverride({ category: activeCategory, mode: 'audiobooks' });
              }}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors md:min-h-8 ${
                mode === 'audiobooks'
                  ? 'bg-accent text-on-accent'
                  : 'border border-line bg-surface text-text-secondary hover:bg-tint-strong hover:text-text-primary'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Audiobooks</span>
            </button>

            <button
              type="button"
              aria-pressed={mode === 'podcasts'}
              onClick={() => {
                setPage(1);
                setShowAllShelf(expandAllByDefault);
                setModeOverride({ category: activeCategory, mode: 'podcasts' });
              }}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors md:min-h-8 ${
                mode === 'podcasts'
                  ? 'bg-accent text-on-accent'
                  : 'border border-line bg-surface text-text-secondary hover:bg-tint-strong hover:text-text-primary'
              }`}
            >
              <Podcast className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Podcasts</span>
            </button>
          </div>
        </div>

        {/* Constrained Search Input */}
        <div className="relative flex w-full items-center lg:w-72">
          <Search
            className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-text-secondary"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search Discover catalog"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder={
              mode === 'audiobooks' ? 'Search LibriVox audiobooks…' : 'Search podcasts…'
            }
            className="min-h-11 w-full rounded-full border border-line bg-surface pl-9 pr-10 text-xs text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none md:min-h-8"
          />
          {queryInput ? (
            <button
              type="button"
              onClick={() => setQueryInput('')}
              aria-label="Clear Discover search"
              className="absolute right-0.5 flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:text-text-primary md:min-h-7 md:min-w-7"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Unfiltered All-Books Ordering Pills (Alphabetical & Chronological) */}
      <div role="group" aria-label="Discover catalog sorting" className="flex flex-wrap gap-1.5">
        {DISCOVER_SORT_OPTIONS.map((opt) => {
          const active = sortOrder === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setPage(1);
                setSortOrder(opt.id);
              }}
              className={`min-h-11 shrink-0 rounded-full px-3.5 text-xs font-medium transition-colors md:min-h-8 ${
                active
                  ? 'bg-contrast text-on-contrast'
                  : 'bg-tint text-text-secondary hover:bg-tint-strong hover:text-text-primary'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-line bg-surface p-4 text-xs text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
          <span>
            Loading {mode === 'audiobooks' ? 'all available LibriVox audiobooks' : 'podcasts'}…
          </span>
        </div>
      ) : errorMsg ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn-border bg-warn-bg p-4 text-xs text-warn-text">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setRetryToken((t) => t + 1)}
            className="min-h-11 rounded-full border border-warn-border px-4 font-semibold text-warn-text md:min-h-8"
          >
            Retry
          </button>
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-4 text-xs text-text-secondary">
          No {mode === 'audiobooks' ? 'audiobooks' : 'podcasts'} matched your search.
        </div>
      ) : (
        <div className="space-y-6">
          {/* 2-Up Editorial Featured Cards */}
          {featuredItems.length > 0 ? (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-text-secondary">
                {mode === 'audiobooks' ? 'Audiobooks for you' : 'Podcasts for you'}
              </p>
              <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
                {featuredItems.map((item, idx) => {
                  const offlineMatch = savedByFingerprint.get(item.fingerprintHint) ?? null;
                  const cardTheme =
                    SPOTLIGHT_CARD_THEMES[idx % SPOTLIGHT_CARD_THEMES.length] ??
                    SPOTLIGHT_CARD_THEMES[0];

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedItem(item)}
                      className={`flex min-h-11 flex-col justify-between rounded-xl p-4 text-left shadow-md transition-transform hover:scale-[1.01] ${cardTheme}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="line-clamp-2 text-base font-bold leading-snug">
                            {item.title}
                          </h3>
                          <p className="mt-0.5 truncate text-[11px] text-white/80">
                            {mode === 'audiobooks' ? 'Audiobook' : 'Podcast'} · {item.author}
                          </p>
                        </div>
                        {offlineMatch ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-black/40 px-2 py-0.5 text-[10px] font-semibold text-white">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Offline
                          </span>
                        ) : null}
                      </div>

                      <div className="mx-auto my-3.5 h-32 w-32 shrink-0 sm:h-36 sm:w-36">
                        <DiscoverCardCover
                          item={item}
                          className="h-full w-full rounded-lg shadow-xl"
                        />
                      </div>

                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold text-[#6EE7B7]">
                          {item.provider === 'librivox'
                            ? 'Free LibriVox Public Domain'
                            : 'Free Podcast RSS'}
                        </p>
                        <p className="line-clamp-2 text-[11px] leading-relaxed text-white/85">
                          {item.narrator ? `Read by ${item.narrator}` : item.author}
                          {item.year ? ` (${item.year})` : ''}
                          {item.description ? ` · ${item.description}` : ''}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Compact Ordered Books Shelf */}
          {visibleShelfItems.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold tracking-tight text-text-primary md:text-lg">
                  {trimmedQuery
                    ? `Search results (${shelfSource.length})`
                    : sortOrder === 'title_asc'
                      ? `${mode === 'audiobooks' ? 'Audiobooks' : 'Podcasts'} (A–Z)`
                      : sortOrder === 'year_asc'
                        ? `${mode === 'audiobooks' ? 'Audiobooks' : 'Podcasts'} (Chronological Oldest)`
                        : sortOrder === 'year_desc'
                          ? `${mode === 'audiobooks' ? 'Audiobooks' : 'Podcasts'} (Latest Releases)`
                          : mode === 'audiobooks'
                            ? 'Quick listens: Audiobooks'
                            : 'Quick listens: Podcasts'}
                </h3>
                {shelfSource.length > 8 ? (
                  <button
                    type="button"
                    onClick={() => setShowAllShelf((prev) => !prev)}
                    className="min-h-11 px-2 text-xs font-semibold text-text-secondary hover:text-text-primary hover:underline md:min-h-8"
                  >
                    {showAllShelf ? 'Show less' : `Show all (${shelfSource.length})`}
                  </button>
                ) : null}
              </div>

              <div
                className={
                  showAllShelf
                    ? 'grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8'
                    : 'no-scrollbar flex gap-2.5 overflow-x-auto pb-1 md:grid md:grid-cols-6 xl:grid-cols-8 md:overflow-visible'
                }
              >
                {visibleShelfItems.map((item) => {
                  const offlineMatch = savedByFingerprint.get(item.fingerprintHint) ?? null;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedItem(item)}
                      className={`group flex min-h-11 flex-col rounded-lg p-1.5 text-left transition-colors hover:bg-tint ${
                        showAllShelf ? 'w-full' : 'w-32 shrink-0 md:w-full'
                      }`}
                    >
                      <div className="relative w-full">
                        <DiscoverCardCover
                          item={item}
                          className="aspect-square w-full rounded-md shadow"
                        />
                        {offlineMatch ? (
                          <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 rounded-full bg-contrast/90 px-1.5 py-0.5 text-[9px] font-semibold text-on-contrast shadow">
                            <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                            Offline
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-2 min-w-0 space-y-0.5">
                        <p className="line-clamp-2 text-xs font-semibold leading-snug text-text-primary">
                          {item.title}
                        </p>
                        <p className="truncate text-[11px] text-text-secondary">
                          {item.author}
                          {item.year ? ` · ${item.year}` : ''}
                        </p>
                        {item.narrator ? (
                          <p className="truncate text-[10px] text-accent">
                            Read by {item.narrator}
                          </p>
                        ) : item.totalDurationSec > 0 ? (
                          <p className="text-[10px] text-text-secondary">
                            {formatDurationHuman(item.totalDurationSec)}
                          </p>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Pagination controls for browsing deeper across all available books */}
              {(results.length >= 25 || page > 1) && showAllShelf ? (
                <div className="flex items-center justify-center gap-2 pt-2">
                  {page > 1 ? (
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="min-h-11 rounded-full border border-line bg-surface px-4 text-xs font-semibold text-text-primary hover:bg-tint-strong md:min-h-8"
                    >
                      Previous Page
                    </button>
                  ) : null}
                  {results.length >= 25 ? (
                    <button
                      type="button"
                      onClick={() => setPage((p) => p + 1)}
                      className="min-h-11 rounded-full border border-line bg-surface px-4 text-xs font-semibold text-text-primary hover:bg-tint-strong md:min-h-8"
                    >
                      Next Page (Page {page + 1})
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      <DiscoverDetailModal
        key={selectedItem?.id ?? 'none'}
        item={selectedItem}
        provider={activeProvider}
        savedItem={selectedItem ? (savedByFingerprint.get(selectedItem.fingerprintHint) ?? null) : null}
        onClose={() => setSelectedItem(null)}
        onOpenSavedBook={onOpenSavedBook}
      />
    </section>
  );
}
