import {
  BookOpen,
  CheckCircle2,
  Globe,
  Loader2,
  MonitorPlay,
  Plus,
  Podcast,
  Search,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  deduplicateAudiobooks,
  LibriVoxCatalogProvider,
} from '../../lib/discover/audiobooks-catalog';
import {
  followedPodcastToCatalogItem,
  loadCuratedPodcastShelves,
  PodcastCatalogProvider,
  sortCatalogItems,
  syncFollowedPodcastsIfStale,
} from '../../lib/discover/podcasts-catalog';
import {
  VIDEO_DISCOVERY_PRESETS,
  type VideoDiscoveryPresetId,
} from '../../lib/discover/curated-channels';
import {
  DISCOVER_SORT_OPTIONS,
  DISCOVER_TOPICS,
  type CatalogProvider,
  type DiscoverCatalogItem,
  type DiscoverMode,
  type DiscoverSortOrder,
  type DiscoverTopicId,
  type PodcastShelf,
  type VideoChannelFeed,
  type VideoEssayItem,
} from '../../lib/discover/types';
import {
  ensureCuratedChannelsSeeded,
  hasYouTubeApiAccess,
  resolveAndFollowYouTubeChannel,
  searchAudioFriendlyVideos,
  syncAllFollowedChannels,
  unfollowYouTubeChannel,
} from '../../lib/discover/youtube-api';
import {
  loadSavedVideoChannels,
  normalizeChannelFeedInput,
  saveVideoChannels,
} from '../../lib/discover/video-essays-catalog';
import {
  listWatchLater,
  type FollowedChannelRecord,
  type FollowedPodcastRecord,
} from '../../lib/storage/discover-db';
import { formatDurationHuman, type CategoryFilter } from '../../lib/library/filters';
import type { LibraryItem } from '../../types/media';
import { GenreCoverFallback } from '../library/BookCover';
import { DiscoverDetailModal } from './DiscoverDetailModal';
import { YouTubeEmbedModal } from './YouTubeEmbedModal';

interface DiscoverSectionProps {
  activeCategory: CategoryFilter;
  online: boolean;
  items: ReadonlyArray<LibraryItem>;
  onOpenSavedBook: (itemId: string) => void;
  audiobookProvider?: CatalogProvider;
  podcastProvider?: CatalogProvider;
  curatedShelvesLoader?: (options: {
    sort?: DiscoverSortOrder;
    signal?: AbortSignal;
  }) => Promise<PodcastShelf[]>;
  videoEssaysLoader?: (
    channels: ReadonlyArray<VideoChannelFeed>,
    options?: { signal?: AbortSignal },
  ) => Promise<{ items: VideoEssayItem[]; usedCuratedFallback: boolean }>;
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
  curatedShelvesLoader = loadCuratedPodcastShelves,
  videoEssaysLoader,
  expandAllByDefault = false,
}: DiscoverSectionProps) {
  const [modeOverride, setModeOverride] = useState<{
    category: CategoryFilter;
    mode: DiscoverMode;
  } | null>(null);
  const [topic, setTopic] = useState<DiscoverTopicId>('trending');
  const [sortOrder, setSortOrder] = useState<DiscoverSortOrder>('popular');
  const [queryInput, setQueryInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [retryToken, setRetryToken] = useState(0);

  // Audiobooks / Search paged state supporting incremental Load More
  const [pagedState, setPagedState] = useState<{
    key: string;
    page: number;
    items: DiscoverCatalogItem[];
    hasMore: boolean;
    error: string | null;
  } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  // Curated + Followed Podcast Shelves state
  const [podcastShelvesState, setPodcastShelvesState] = useState<{
    key: string;
    shelves: PodcastShelf[];
    error: string | null;
  } | null>(null);
  const [followedPodcasts, setFollowedPodcasts] = useState<FollowedPodcastRecord[]>([]);
  const [podcastFollowNonce, setPodcastFollowNonce] = useState(0);

  // Video Essays (Followed Channels + Audio-Friendly Presets + Global YouTube Search)
  const [videoPreset, setVideoPreset] = useState<VideoDiscoveryPresetId>('followed');
  const [videoChannels, setVideoChannels] = useState<VideoChannelFeed[]>(() =>
    loadSavedVideoChannels(),
  );
  const [followedChannels, setFollowedChannels] = useState<FollowedChannelRecord[]>([]);
  const [channelActionNonce, setChannelActionNonce] = useState(0);
  const [showAddChannel, setShowAddChannel] = useState(false);
  const [channelInput, setChannelInput] = useState('');
  const [channelNameInput, setChannelNameInput] = useState('');
  const [addingChannel, setAddingChannel] = useState(false);
  const [channelError, setChannelError] = useState<string | null>(null);
  const [loadingMoreVideos, setLoadingMoreVideos] = useState(false);
  const [videoState, setVideoState] = useState<{
    key: string;
    items: VideoEssayItem[];
    nextPageToken: string | null;
    usedCuratedFallback: boolean;
    error: string | null;
  } | null>(null);

  const [selectedItem, setSelectedItem] = useState<DiscoverCatalogItem | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<VideoEssayItem | null>(null);

  const defaultMode: DiscoverMode = activeCategory === 'podcasts' ? 'podcasts' : 'audiobooks';
  const mode = modeOverride?.category === activeCategory ? modeOverride.mode : defaultMode;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryInput);
    }, 500);
    return () => clearTimeout(timer);
  }, [queryInput]);

  const savedByFingerprint = useMemo(
    () => new Map(items.map((item) => [item.fingerprint, item])),
    [items],
  );

  const trimmedQuery = debouncedQuery.trim();
  const activeCatalogProvider = mode === 'podcasts' ? podcastProvider : audiobookProvider;

  const audiobookRequestKey = `${mode}:${topic}:${sortOrder}:${trimmedQuery}:${retryToken}`;
  const podcastShelvesKey = `shelves:${sortOrder}:${retryToken}`;
  const videoKey = videoEssaysLoader
    ? `legacy-videos:${videoChannels.map((c) => c.feedUrl).join('|')}:${retryToken}`
    : `yt:${trimmedQuery ? 'search' : videoPreset}:${trimmedQuery}:${channelActionNonce}:${retryToken}`;

  // Fetch Audiobooks (or live Podcast search results) page 1 cleanly
  useEffect(() => {
    if (!online || activeCategory === 'music' || mode === 'video_essays') return;
    if (mode === 'podcasts' && !trimmedQuery) return;

    const controller = new AbortController();
    const params = { query: debouncedQuery, sort: sortOrder, topic, page: 1, signal: controller.signal };

    const fetchPage = activeCatalogProvider.searchPage
      ? activeCatalogProvider.searchPage(params)
      : activeCatalogProvider.search(params).then((list) => ({
          items: list,
          hasMore: list.length >= 30,
        }));

    void fetchPage
      .then((res) => {
        if (!controller.signal.aborted) {
          setPagedState({
            key: audiobookRequestKey,
            page: 1,
            items: res.items,
            hasMore: res.hasMore,
            error: null,
          });
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setPagedState({
            key: audiobookRequestKey,
            page: 1,
            items: [],
            hasMore: false,
            error: err instanceof Error ? err.message : 'Unable to reach Discover catalog.',
          });
        }
      });

    return () => {
      controller.abort();
    };
  }, [
    activeCatalogProvider,
    activeCategory,
    audiobookRequestKey,
    debouncedQuery,
    mode,
    online,
    sortOrder,
    topic,
    trimmedQuery,
  ]);

  // Auto-sync followed Podcast RSS feeds on Podcasts open / refresh
  useEffect(() => {
    if (!online || activeCategory === 'music' || mode !== 'podcasts' || trimmedQuery) return;
    const controller = new AbortController();
    void syncFollowedPodcastsIfStale({ signal: controller.signal })
      .then((records) => {
        if (!controller.signal.aborted) {
          setFollowedPodcasts(records);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [activeCategory, mode, online, podcastFollowNonce, trimmedQuery]);

  // Fetch curated offline-downloadable Podcast shelves when browsing Podcasts without search query
  useEffect(() => {
    if (!online || activeCategory === 'music' || mode !== 'podcasts' || trimmedQuery) return;

    const controller = new AbortController();
    void curatedShelvesLoader({ sort: sortOrder, signal: controller.signal })
      .then((shelves) => {
        if (!controller.signal.aborted) {
          setPodcastShelvesState({ key: podcastShelvesKey, shelves, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setPodcastShelvesState({
            key: podcastShelvesKey,
            shelves: [],
            error: err instanceof Error ? err.message : 'Unable to load podcast shelves.',
          });
        }
      });

    return () => {
      controller.abort();
    };
  }, [activeCategory, curatedShelvesLoader, mode, online, podcastShelvesKey, sortOrder, trimmedQuery]);

  // Load Video Essays: either injected test loader OR live Followed Channels + Topic Presets + Search
  useEffect(() => {
    if (!online || activeCategory === 'music' || mode !== 'video_essays') return;

    const controller = new AbortController();
    if (videoEssaysLoader) {
      void videoEssaysLoader(videoChannels, { signal: controller.signal })
        .then((res) => {
          if (!controller.signal.aborted) {
            setVideoState({
              key: videoKey,
              items: res.items,
              nextPageToken: null,
              usedCuratedFallback: res.usedCuratedFallback,
              error: null,
            });
          }
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) {
            setVideoState({
              key: videoKey,
              items: [],
              nextPageToken: null,
              usedCuratedFallback: false,
              error: err instanceof Error ? err.message : 'Unable to load YouTube Channel RSS feeds.',
            });
          }
        });
      return () => {
        controller.abort();
      };
    }

    const loadModernVideoFeed = async () => {
      if (!trimmedQuery && videoPreset === 'watch_later') {
        const savedList = await listWatchLater();
        return {
          items: savedList,
          nextPageToken: null,
          usedCuratedFallback: false,
        };
      }

      const seededChannels = await ensureCuratedChannelsSeeded();
      if (!controller.signal.aborted) {
        setFollowedChannels(seededChannels);
      }

      if (!trimmedQuery && videoPreset === 'followed') {
        const synced = await syncAllFollowedChannels(seededChannels, {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setFollowedChannels(synced.channels);
        }
        return {
          items: synced.items,
          nextPageToken: null,
          usedCuratedFallback: synced.usedCuratedFallback,
        };
      }

      const searched = await searchAudioFriendlyVideos({
        query: trimmedQuery || undefined,
        presetId: trimmedQuery ? undefined : videoPreset,
        duration: 'medium',
        signal: controller.signal,
      });
      return {
        items: searched.items,
        nextPageToken: searched.nextPageToken,
        usedCuratedFallback: searched.usedKeylessFallback,
      };
    };

    void loadModernVideoFeed()
      .then((res) => {
        if (!controller.signal.aborted) {
          setVideoState({
            key: videoKey,
            items: res.items,
            nextPageToken: res.nextPageToken,
            usedCuratedFallback: res.usedCuratedFallback,
            error: null,
          });
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setVideoState({
            key: videoKey,
            items: [],
            nextPageToken: null,
            usedCuratedFallback: false,
            error: err instanceof Error ? err.message : 'Unable to load Video Essays.',
          });
        }
      });

    return () => {
      controller.abort();
    };
  }, [activeCategory, mode, online, trimmedQuery, videoChannels, videoEssaysLoader, videoKey, videoPreset]);

  // Hide all online Discover shelves cleanly when offline
  if (!online || activeCategory === 'music') {
    return null;
  }

  async function handleLoadMore() {
    if (!pagedState || !pagedState.hasMore || loadingMore) return;
    const nextPage = pagedState.page + 1;
    setLoadingMore(true);
    try {
      const params = { query: debouncedQuery, sort: sortOrder, topic, page: nextPage };
      const res = activeCatalogProvider.searchPage
        ? await activeCatalogProvider.searchPage(params)
        : {
            items: await activeCatalogProvider.search(params),
            hasMore: false,
          };

      const mergedRaw = [...pagedState.items, ...res.items];
      const finalItems =
        mode === 'audiobooks' && sortOrder === 'popular'
          ? deduplicateAudiobooks(mergedRaw, true)
          : mode === 'audiobooks' || mode === 'podcasts'
            ? sortCatalogItems(
                Array.from(new Map(mergedRaw.map((i) => [i.id, i])).values()),
                sortOrder,
              )
            : mergedRaw;

      setPagedState((prev) =>
        prev && prev.key === audiobookRequestKey
          ? {
              ...prev,
              page: nextPage,
              items: finalItems,
              hasMore: res.hasMore,
            }
          : prev,
      );
    } catch {
      // Keep already-loaded books intact cleanly on transient Load More failure
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleAddChannelSubmit(e: FormEvent) {
    e.preventDefault();
    setChannelError(null);
    if (videoEssaysLoader) {
      try {
        const feed = normalizeChannelFeedInput(channelInput, channelNameInput);
        if (videoChannels.some((c) => c.feedUrl === feed.feedUrl)) {
          setChannelError('That channel feed is already in your list.');
          return;
        }
        const next = [...videoChannels, feed];
        setVideoChannels(next);
        saveVideoChannels(next);
        setChannelInput('');
        setChannelNameInput('');
        setShowAddChannel(false);
      } catch (err) {
        setChannelError(err instanceof Error ? err.message : 'Invalid channel or RSS URL.');
      }
      return;
    }

    setAddingChannel(true);
    try {
      await resolveAndFollowYouTubeChannel(channelInput, {
        customTitle: channelNameInput,
      });
      setChannelInput('');
      setChannelNameInput('');
      setShowAddChannel(false);
      setChannelActionNonce((n) => n + 1);
    } catch (err) {
      setChannelError(
        err instanceof Error ? err.message : 'Enter a valid YouTube @handle, URL, or channel ID.',
      );
    } finally {
      setAddingChannel(false);
    }
  }

  async function handleRemoveChannel(channelId: string) {
    if (videoEssaysLoader) {
      const next = videoChannels.filter((c) => c.id !== channelId);
      setVideoChannels(next);
      saveVideoChannels(next);
      return;
    }
    const next = await unfollowYouTubeChannel(channelId);
    setFollowedChannels(next);
    setChannelActionNonce((n) => n + 1);
  }

  async function handleLoadMoreVideos() {
    if (!videoState?.nextPageToken || loadingMoreVideos || videoEssaysLoader) return;
    setLoadingMoreVideos(true);
    try {
      const nextRes = await searchAudioFriendlyVideos({
        query: trimmedQuery || undefined,
        presetId: trimmedQuery ? undefined : videoPreset,
        duration: 'medium',
        pageToken: videoState.nextPageToken,
      });
      setVideoState((prev) => {
        if (!prev || prev.key !== videoKey) return prev;
        const merged = Array.from(
          new Map([...prev.items, ...nextRes.items].map((v) => [v.videoId, v])).values(),
        );
        return {
          ...prev,
          items: merged,
          nextPageToken: nextRes.nextPageToken,
        };
      });
    } finally {
      setLoadingMoreVideos(false);
    }
  }

  const isPagedLoading = pagedState?.key !== audiobookRequestKey;
  const pagedItems = pagedState?.key === audiobookRequestKey ? pagedState.items : [];
  const pagedHasMore = pagedState?.key === audiobookRequestKey ? pagedState.hasMore : false;
  const pagedError = pagedState?.key === audiobookRequestKey ? pagedState.error : null;

  const isShelvesLoading = podcastShelvesState?.key !== podcastShelvesKey;
  const podcastShelves =
    podcastShelvesState?.key === podcastShelvesKey ? podcastShelvesState.shelves : [];
  const podcastShelvesError =
    podcastShelvesState?.key === podcastShelvesKey ? podcastShelvesState.error : null;

  const isVideoLoading = videoState?.key !== videoKey;
  const rawVideos = videoState?.key === videoKey ? videoState.items : [];
  const videoNextPageToken = videoState?.key === videoKey ? videoState.nextPageToken : null;
  const filteredVideos =
    trimmedQuery && !videoEssaysLoader && !hasYouTubeApiAccess()
      ? rawVideos.filter(
          (v) =>
            v.title.toLowerCase().includes(trimmedQuery.toLowerCase()) ||
            v.channelTitle.toLowerCase().includes(trimmedQuery.toLowerCase()),
        )
      : trimmedQuery && videoEssaysLoader
        ? rawVideos.filter(
            (v) =>
              v.title.toLowerCase().includes(trimmedQuery.toLowerCase()) ||
              v.channelTitle.toLowerCase().includes(trimmedQuery.toLowerCase()),
          )
        : rawVideos;
  const displayedChannels: ReadonlyArray<{ id: string; title: string }> = videoEssaysLoader
    ? videoChannels
    : followedChannels;

  const showSpotlight =
    mode === 'audiobooks' &&
    !trimmedQuery &&
    topic === 'trending' &&
    sortOrder === 'popular' &&
    !expandAllByDefault &&
    pagedItems.length >= 2;
  const spotlightItems = showSpotlight ? pagedItems.slice(0, 2) : [];
  const shelfItems = showSpotlight ? pagedItems.slice(2) : pagedItems;

  function renderCatalogCard(item: DiscoverCatalogItem, compactHorizontal = false) {
    const offlineMatch = savedByFingerprint.get(item.fingerprintHint) ?? null;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setSelectedItem(item)}
        className={`group flex min-h-11 flex-col rounded-lg p-1.5 text-left transition-colors hover:bg-tint ${
          compactHorizontal ? 'w-32 shrink-0 md:w-full' : 'w-full'
        }`}
      >
        <div className="relative w-full">
          <DiscoverCardCover item={item} className="aspect-square w-full rounded-md shadow" />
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
            <p className="truncate text-[10px] text-accent">Read by {item.narrator}</p>
          ) : item.totalDurationSec > 0 ? (
            <p className="text-[10px] text-text-secondary">
              {formatDurationHuman(item.totalDurationSec)}
            </p>
          ) : null}
        </div>
      </button>
    );
  }

  return (
    <section aria-label="Discover Online" className="space-y-5">
      {/* Compact Formal Header, Mode Pills & Search + Sort */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-1 text-base font-bold tracking-tight text-text-primary md:text-lg">
            Discover
          </h2>

          {/* Mode Pills: Audiobooks | Podcasts | Video Essays */}
          <div role="group" aria-label="Discover catalog mode" className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-pressed={mode === 'audiobooks'}
              onClick={() => setModeOverride({ category: activeCategory, mode: 'audiobooks' })}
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
              onClick={() => setModeOverride({ category: activeCategory, mode: 'podcasts' })}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors md:min-h-8 ${
                mode === 'podcasts'
                  ? 'bg-accent text-on-accent'
                  : 'border border-line bg-surface text-text-secondary hover:bg-tint-strong hover:text-text-primary'
              }`}
            >
              <Podcast className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Podcasts</span>
            </button>

            <button
              type="button"
              aria-pressed={mode === 'video_essays'}
              onClick={() => setModeOverride({ category: activeCategory, mode: 'video_essays' })}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors md:min-h-8 ${
                mode === 'video_essays'
                  ? 'bg-accent text-on-accent'
                  : 'border border-line bg-surface text-text-secondary hover:bg-tint-strong hover:text-text-primary'
              }`}
            >
              <MonitorPlay className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Video Essays</span>
            </button>
          </div>
        </div>

        {/* Search + Sort Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {mode !== 'video_essays' ? (
            <select
              aria-label="Sort Discover catalog"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as DiscoverSortOrder)}
              className="min-h-11 rounded-full border border-line bg-surface px-3 text-xs font-medium text-text-primary focus:border-accent focus:outline-none md:min-h-8"
            >
              {DISCOVER_SORT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          ) : null}

          <div className="relative flex min-w-0 flex-1 items-center sm:w-64 sm:flex-none">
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
                mode === 'audiobooks'
                  ? 'Search LibriVox audiobooks…'
                  : mode === 'podcasts'
                    ? 'Search podcasts…'
                    : 'Filter video essays…'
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
      </div>

      {/* Live Audiobook Topic Filter Chips */}
      {mode === 'audiobooks' ? (
        <div role="group" aria-label="Discover audiobook topics" className="flex flex-wrap gap-1.5">
          {DISCOVER_TOPICS.map((t) => {
            const active = topic === t.id && !trimmedQuery;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setQueryInput('');
                  setDebouncedQuery('');
                  setTopic(t.id);
                }}
                className={`min-h-11 shrink-0 rounded-full px-3.5 text-xs font-medium transition-colors md:min-h-8 ${
                  active
                    ? 'bg-contrast text-on-contrast'
                    : 'bg-tint text-text-secondary hover:bg-tint-strong hover:text-text-primary'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* MODE 1: AUDIOBOOKS */}
      {mode === 'audiobooks' ? (
        isPagedLoading ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-line bg-surface p-4 text-xs text-text-secondary">
            <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
            <span>Loading LibriVox &amp; Internet Archive audiobooks…</span>
          </div>
        ) : pagedError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn-border bg-warn-bg p-4 text-xs text-warn-text">
            <span>{pagedError}</span>
            <button
              type="button"
              onClick={() => setRetryToken((n) => n + 1)}
              className="min-h-11 rounded-full border border-warn-border px-4 font-semibold text-warn-text md:min-h-8"
            >
              Retry
            </button>
          </div>
        ) : pagedItems.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface p-4 text-xs text-text-secondary">
            No audiobooks matched your search.
          </div>
        ) : (
          <div className="space-y-6">
            {spotlightItems.length > 0 ? (
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-text-secondary">Audiobooks for you</p>
                <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
                  {spotlightItems.map((item, idx) => {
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
                              Audiobook · {item.author}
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
                            Free LibriVox Public Domain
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

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold tracking-tight text-text-primary md:text-lg">
                  {trimmedQuery
                    ? `Search results (${pagedItems.length})`
                    : `${DISCOVER_TOPICS.find((t) => t.id === topic)?.label ?? 'All'} Audiobooks`}
                </h3>
                <span className="text-[11px] text-text-secondary">{pagedItems.length} shown</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8">
                {shelfItems.map((item) => renderCatalogCard(item))}
              </div>

              {pagedHasMore ? (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMore()}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface px-6 text-xs font-semibold text-text-primary transition-colors hover:bg-tint-strong disabled:opacity-50 md:min-h-9"
                  >
                    {loadingMore ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" aria-hidden="true" />
                        <span>Loading more books…</span>
                      </>
                    ) : (
                      <span>Load More Audiobooks</span>
                    )}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        )
      ) : null}

      {/* MODE 2: PODCASTS (Curated Offline-Downloadable Shelves + Live Search) */}
      {mode === 'podcasts' ? (
        trimmedQuery ? (
          isPagedLoading ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-line bg-surface p-4 text-xs text-text-secondary">
              <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
              <span>Searching podcasts…</span>
            </div>
          ) : pagedError ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn-border bg-warn-bg p-4 text-xs text-warn-text">
              <span>{pagedError}</span>
              <button
                type="button"
                onClick={() => setRetryToken((n) => n + 1)}
                className="min-h-11 rounded-full border border-warn-border px-4 font-semibold text-warn-text md:min-h-8"
              >
                Retry
              </button>
            </div>
          ) : pagedItems.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-4 text-xs text-text-secondary">
              No podcasts matched your search.
            </div>
          ) : (
            <div className="space-y-3">
              <h3 className="text-base font-bold tracking-tight text-text-primary md:text-lg">
                Podcast Search Results ({pagedItems.length})
              </h3>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8">
                {pagedItems.map((item) => renderCatalogCard(item))}
              </div>
              {pagedHasMore ? (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMore()}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface px-6 text-xs font-semibold text-text-primary hover:bg-tint-strong disabled:opacity-50 md:min-h-9"
                  >
                    {loadingMore ? 'Loading more…' : 'Load More Podcasts'}
                  </button>
                </div>
              ) : null}
            </div>
          )
        ) : isShelvesLoading ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-line bg-surface p-4 text-xs text-text-secondary">
            <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
            <span>Loading Book Summaries, Essays &amp; Top Podcasts…</span>
          </div>
        ) : podcastShelvesError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn-border bg-warn-bg p-4 text-xs text-warn-text">
            <span>{podcastShelvesError}</span>
            <button
              type="button"
              onClick={() => setRetryToken((n) => n + 1)}
              className="min-h-11 rounded-full border border-warn-border px-4 font-semibold text-warn-text md:min-h-8"
            >
              Retry
            </button>
          </div>
        ) : podcastShelves.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface p-4 text-xs text-text-secondary">
            No curated podcast shelves available right now.
          </div>
        ) : (
          <div className="space-y-6">
            {followedPodcasts.length > 0 ? (
              <div className="space-y-2.5">
                <div>
                  <h3 className="text-base font-bold tracking-tight text-text-primary md:text-lg">
                    Following Podcasts · Auto-Synced RSS
                  </h3>
                  <p className="text-[11px] text-text-secondary">
                    Latest episodes automatically refreshed when online
                  </p>
                </div>
                <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1 md:grid md:grid-cols-6 xl:grid-cols-8 md:overflow-visible">
                  {followedPodcasts.map((fp) =>
                    renderCatalogCard(followedPodcastToCatalogItem(fp), true),
                  )}
                </div>
              </div>
            ) : null}

            {podcastShelves.map((shelf) => (
              <div key={shelf.id} className="space-y-2.5">
                <div>
                  <h3 className="text-base font-bold tracking-tight text-text-primary md:text-lg">
                    {shelf.title}
                  </h3>
                  <p className="text-[11px] text-text-secondary">{shelf.subtitle}</p>
                </div>
                <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1 md:grid md:grid-cols-6 xl:grid-cols-8 md:overflow-visible">
                  {shelf.items.slice(0, 8).map((item) => renderCatalogCard(item, true))}
                </div>
              </div>
            ))}
          </div>
        )
      ) : null}

      {/* MODE 3: VIDEO ESSAYS (ONLINE ONLY: Followed Channels + Global Audio-Friendly Search + Watch Later) */}
      {mode === 'video_essays' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-tint px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                <Globe className="h-3 w-3" aria-hidden="true" />
                <span>Online Only</span>
              </span>
              <span className="text-xs text-text-secondary">
                {hasYouTubeApiAccess()
                  ? 'YouTube Data API v3 (18h Cached) + Followed RSS · plays in official player'
                  : 'Atom RSS · Keyless Mode (add optional API key in Settings for unlimited search)'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setChannelError(null);
                setShowAddChannel((v) => !v);
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-canvas px-3.5 text-xs font-semibold text-text-primary hover:bg-tint-strong md:min-h-8"
            >
              <Plus className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              <span>+ Follow Channel</span>
            </button>
          </div>

          {!videoEssaysLoader ? (
            <div
              role="group"
              aria-label="Video essay discovery presets"
              className="flex flex-wrap gap-1.5"
            >
              {VIDEO_DISCOVERY_PRESETS.map((preset) => {
                const active = videoPreset === preset.id && !trimmedQuery;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setQueryInput('');
                      setDebouncedQuery('');
                      setVideoPreset(preset.id);
                    }}
                    className={`min-h-11 rounded-full px-3.5 text-xs font-medium transition-colors md:min-h-8 ${
                      active
                        ? 'bg-accent font-semibold text-on-accent'
                        : 'border border-line bg-surface text-text-secondary hover:bg-tint-strong hover:text-text-primary'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          {showAddChannel ? (
            <form
              onSubmit={(e) => void handleAddChannelSubmit(e)}
              className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-3.5 sm:flex-row sm:items-center"
            >
              <input
                type="text"
                aria-label="YouTube handle, channel ID, or URL"
                value={channelInput}
                onChange={(e) => setChannelInput(e.target.value)}
                placeholder="Paste @handle (e.g. @whoisalastair), UC... channel ID, or YouTube URL"
                className="min-h-11 flex-1 rounded-lg border border-line bg-canvas px-3 text-xs text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none md:min-h-9"
              />
              <input
                type="text"
                aria-label="Channel label (optional)"
                value={channelNameInput}
                onChange={(e) => setChannelNameInput(e.target.value)}
                placeholder="Label (optional)"
                className="min-h-11 rounded-lg border border-line bg-canvas px-3 text-xs text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none sm:w-40 md:min-h-9"
              />
              <button
                type="submit"
                disabled={addingChannel}
                className="min-h-11 shrink-0 rounded-full bg-accent px-4 text-xs font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50 md:min-h-9"
              >
                {addingChannel ? 'Adding…' : 'Follow Channel'}
              </button>
            </form>
          ) : null}

          {channelError ? (
            <p className="rounded-xl border border-warn-border bg-warn-bg px-3.5 py-2 text-xs text-warn-text">
              {channelError}
            </p>
          ) : null}

          {/* Followed Channel Chips */}
          {displayedChannels.length > 0 && (videoEssaysLoader || videoPreset === 'followed') ? (
            <div className="flex flex-wrap gap-1.5">
              {displayedChannels.map((ch) => (
                <span
                  key={ch.id}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line bg-surface pl-3 pr-1.5 text-[11px] font-medium text-text-secondary"
                >
                  <span>{ch.title}</span>
                  <button
                    type="button"
                    onClick={() => void handleRemoveChannel(ch.id)}
                    aria-label={`Remove ${ch.title}`}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          {isVideoLoading ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-line bg-surface p-4 text-xs text-text-secondary">
              <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
              <span>Loading Video Essays…</span>
            </div>
          ) : filteredVideos.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-4 text-xs text-text-secondary">
              {videoPreset === 'watch_later' && !trimmedQuery
                ? 'Your Watch Later list is empty. Open any Video Essay to bookmark it.'
                : 'No video essays matched your filter.'}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {filteredVideos.map((vid) => (
                  <button
                    key={vid.id}
                    type="button"
                    onClick={() => setSelectedVideo(vid)}
                    className="group flex min-h-11 flex-col overflow-hidden rounded-xl border border-line/70 bg-surface text-left transition-colors hover:bg-surface-hover"
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-black">
                      <img
                        src={vid.thumbnailUrl}
                        alt={`${vid.title} video thumbnail`}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]"
                      />
                      <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-white">
                        <Globe className="h-2.5 w-2.5" aria-hidden="true" />
                        Online Only
                      </span>
                    </div>
                    <div className="space-y-1 p-3">
                      <p className="line-clamp-2 text-xs font-semibold leading-snug text-text-primary">
                        {vid.title}
                      </p>
                      <p className="truncate text-[11px] text-text-secondary">
                        {vid.channelTitle}
                        {vid.publishedAt ? ` · ${vid.publishedAt}` : ''}
                      </p>
                    </div>
                  </button>
                ))}
              </div>

              {videoNextPageToken && !videoEssaysLoader ? (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={loadingMoreVideos}
                    onClick={() => void handleLoadMoreVideos()}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface px-6 text-xs font-semibold text-text-primary hover:bg-tint-strong disabled:opacity-50 md:min-h-9"
                  >
                    {loadingMoreVideos ? 'Loading more…' : 'Load More Videos'}
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      <DiscoverDetailModal
        key={selectedItem?.id ?? 'none'}
        item={selectedItem}
        provider={activeCatalogProvider}
        savedItem={selectedItem ? (savedByFingerprint.get(selectedItem.fingerprintHint) ?? null) : null}
        onClose={() => {
          setSelectedItem(null);
          if (mode === 'podcasts') {
            setPodcastFollowNonce((n) => n + 1);
          }
        }}
        onOpenSavedBook={onOpenSavedBook}
      />

      <YouTubeEmbedModal
        item={selectedVideo}
        onClose={() => setSelectedVideo(null)}
        onSelectVideo={(next) => setSelectedVideo(next)}
        onOpenPodcastMatch={(pod) => {
          setSelectedVideo(null);
          setModeOverride({ category: activeCategory, mode: 'podcasts' });
          setSelectedItem(pod);
        }}
      />
    </section>
  );
}
