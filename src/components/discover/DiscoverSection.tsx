import { BookOpen, CheckCircle2, Globe, Loader2, Mic, Podcast, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { LibriVoxCatalogProvider } from '../../lib/discover/audiobooks-catalog';
import { PodcastCatalogProvider } from '../../lib/discover/podcasts-catalog';
import {
  DISCOVER_GENRES,
  type CatalogProvider,
  type DiscoverCatalogItem,
  type DiscoverGenreId,
  type DiscoverMode,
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
}

const defaultAudiobookProvider = new LibriVoxCatalogProvider();
const defaultPodcastProvider = new PodcastCatalogProvider();

function DiscoverCardCover({ item }: { item: DiscoverCatalogItem }) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-lg border border-line/60 bg-canvas">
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
}: DiscoverSectionProps) {
  const [modeOverride, setModeOverride] = useState<{
    category: CategoryFilter;
    mode: DiscoverMode;
  } | null>(null);
  const [genre, setGenre] = useState<DiscoverGenreId>('popular_classics');
  const [queryInput, setQueryInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [fetchState, setFetchState] = useState<{
    key: string;
    items: DiscoverCatalogItem[];
    error: string | null;
  } | null>(null);
  const [selectedItem, setSelectedItem] = useState<DiscoverCatalogItem | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const defaultMode: DiscoverMode = activeCategory === 'podcasts' ? 'podcasts' : 'audiobooks';
  const mode =
    modeOverride?.category === activeCategory ? modeOverride.mode : defaultMode;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryInput);
    }, 450);
    return () => clearTimeout(timer);
  }, [queryInput]);

  const savedByFingerprint = useMemo(
    () => new Map(items.map((item) => [item.fingerprint, item])),
    [items],
  );

  const activeProvider = mode === 'audiobooks' ? audiobookProvider : podcastProvider;
  const requestKey = `${mode}:${genre}:${debouncedQuery.trim()}:${retryToken}`;

  useEffect(() => {
    if (!online || activeCategory === 'music') {
      return;
    }

    const controller = new AbortController();

    void activeProvider
      .search({
        query: debouncedQuery,
        genre,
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
  }, [activeCategory, activeProvider, debouncedQuery, genre, online, requestKey]);

  const loading = fetchState?.key !== requestKey;
  const results = fetchState?.key === requestKey ? fetchState.items : [];
  const errorMsg = fetchState?.key === requestKey ? fetchState.error : null;

  // Keep offline experience distraction-free and skip Music since CC Music is deferred
  if (!online || activeCategory === 'music') {
    return null;
  }

  return (
    <section aria-label="Discover Online" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe className="h-5 w-5 text-accent" aria-hidden="true" />
          <div>
            <h2 className="text-xl font-bold tracking-tight">Discover</h2>
            <p className="text-xs text-text-secondary">
              Free LibriVox audiobooks &amp; podcasts · stream or save offline
            </p>
          </div>
        </div>

        {/* Two Mode Pills: Audiobooks | Podcasts */}
        <div role="group" aria-label="Discover catalog mode" className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={mode === 'audiobooks'}
            onClick={() => setModeOverride({ category: activeCategory, mode: 'audiobooks' })}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors ${
              mode === 'audiobooks'
                ? 'bg-accent text-on-accent'
                : 'border border-line bg-surface text-text-primary hover:bg-tint-strong'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Audiobooks</span>
          </button>

          <button
            type="button"
            aria-pressed={mode === 'podcasts'}
            onClick={() => setModeOverride({ category: activeCategory, mode: 'podcasts' })}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors ${
              mode === 'podcasts'
                ? 'bg-accent text-on-accent'
                : 'border border-line bg-surface text-text-primary hover:bg-tint-strong'
            }`}
          >
            <Podcast className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Podcasts</span>
          </button>
        </div>
      </div>

      {/* Instant Debounced Search Bar */}
      <div className="relative flex items-center">
        <Search
          className="pointer-events-none absolute left-3.5 h-4 w-4 text-text-secondary"
          aria-hidden="true"
        />
        <input
          type="search"
          aria-label="Search Discover catalog"
          value={queryInput}
          onChange={(e) => setQueryInput(e.target.value)}
          placeholder={
            mode === 'audiobooks'
              ? 'Search free LibriVox audiobooks or authors…'
              : 'Search podcasts to stream or download…'
          }
          className="min-h-11 w-full rounded-xl border border-line bg-surface pl-10 pr-11 text-sm text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none"
        />
        {queryInput ? (
          <button
            type="button"
            onClick={() => setQueryInput('')}
            aria-label="Clear Discover search"
            className="absolute right-1 flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Quick Browse Genre Chips */}
      <div
        role="group"
        aria-label="Discover genre filters"
        className="no-scrollbar flex flex-wrap gap-2"
      >
        {DISCOVER_GENRES.map((g) => {
          const active = genre === g.id && !debouncedQuery.trim();
          return (
            <button
              key={g.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setQueryInput('');
                setDebouncedQuery('');
                setGenre(g.id);
              }}
              className={`min-h-11 shrink-0 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-contrast text-on-contrast'
                  : 'border border-line bg-surface text-text-secondary hover:bg-tint-strong hover:text-text-primary'
              }`}
            >
              {g.label}
            </button>
          );
        })}
      </div>

      {/* Results Grid / States */}
      {loading ? (
        <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-surface p-5 text-xs text-text-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
          <span>
            Searching {mode === 'audiobooks' ? 'LibriVox & Internet Archive' : 'Podcasts'}…
          </span>
        </div>
      ) : errorMsg ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warn-border bg-warn-bg p-4 text-xs text-warn-text">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setRetryToken((t) => t + 1)}
            className="min-h-11 rounded-full border border-warn-border px-4 font-semibold text-warn-text"
          >
            Retry
          </button>
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-5 text-xs text-text-secondary">
          No {mode === 'audiobooks' ? 'audiobooks' : 'podcasts'} matched your search.
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {results.map((item) => {
            const offlineMatch = savedByFingerprint.get(item.fingerprintHint) ?? null;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedItem(item)}
                className="group flex min-h-11 flex-col rounded-xl border border-line/70 bg-surface p-2.5 text-left transition-colors hover:bg-surface-hover"
              >
                <div className="relative w-full">
                  <DiscoverCardCover item={item} />
                  {offlineMatch ? (
                    <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-contrast/90 px-2 py-0.5 text-[10px] font-semibold text-on-contrast shadow">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Offline
                    </span>
                  ) : null}
                </div>

                <div className="mt-2.5 min-w-0 flex-1 space-y-0.5">
                  <p className="line-clamp-2 text-xs font-semibold leading-snug text-text-primary">
                    {item.title}
                  </p>
                  <p className="truncate text-[11px] text-text-secondary">{item.author}</p>
                  {item.narrator ? (
                    <p className="flex items-center gap-1 truncate text-[10px] text-text-secondary">
                      <Mic className="h-3 w-3 shrink-0 text-accent" aria-hidden="true" />
                      <span className="truncate">Read by {item.narrator}</span>
                    </p>
                  ) : null}
                  {item.totalDurationSec > 0 ? (
                    <p className="text-[10px] text-text-secondary">
                      {formatDurationHuman(item.totalDurationSec)}
                    </p>
                  ) : null}
                </div>
              </button>
            );
          })}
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
