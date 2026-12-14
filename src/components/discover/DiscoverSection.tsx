import {
  BookOpen,
  CheckCircle2,
  LayoutGrid,
  Lightbulb,
  List,
  Loader2,
  Plus,
  Podcast,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  DISCOVER_SORT_OPTIONS,
  DISCOVER_TOPICS,
  type CatalogProvider,
  type DiscoverCatalogItem,
  type DiscoverMode,
  type DiscoverSortOrder,
  type DiscoverTopicId,
  type PodcastShelf,
  type VideoChannelFeed,
  type VideoKnowledgeFilterId,
  type VideoKnowledgeItem,
  type VideoKnowledgeSortId,
} from '../../lib/discover/types';
import {
  ensureCuratedChannelsSeeded,
  hasYouTubeApiAccess,
  resolveAndFollowYouTubeChannel,
  searchAudioFriendlyVideos,
  unfollowYouTubeChannel,
} from '../../lib/discover/youtube-api';
import {
  loadSavedVideoChannels,
  normalizeChannelFeedInput,
  saveVideoChannels,
} from '../../lib/discover/video-knowledge-catalog';
import {
  formatRelativeUpdatedAge,
  loadCachedVideoKnowledgeSnapshot,
  refreshVideoKnowledgeFeedInBackground,
  VIDEO_KNOWLEDGE_PAGE_SIZE,
} from '../../lib/discover/video-knowledge-feed';
import {
  filterAndSortVideoKnowledge,
  recordVideoAffinity,
} from '../../lib/discover/video-knowledge-ranker';
import {
  listFollowedChannels,
  toggleWatchLater,
  type FollowedChannelRecord,
  type FollowedPodcastRecord,
} from '../../lib/storage/discover-db';
import { formatDurationHuman, type CategoryFilter } from '../../lib/library/filters';
import type { LibraryItem } from '../../types/media';
import { GenreCoverFallback } from '../library/BookCover';
import { AddChannelOrUrlModal, type AddModalTabId } from './AddChannelOrUrlModal';
import { DiscoverDetailModal } from './DiscoverDetailModal';
import { OfficialAudioLookupModal, type LookupTarget } from './OfficialAudioLookupModal';
import { VideoKnowledgeCard } from './VideoKnowledgeCard';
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
  videoKnowledgeLoader?: (
    channels: ReadonlyArray<VideoChannelFeed>,
    options?: { signal?: AbortSignal },
  ) => Promise<{ items: VideoKnowledgeItem[]; usedCuratedFallback: boolean }>;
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

const VIDEO_KNOWLEDGE_FILTERS: ReadonlyArray<{
  id: VideoKnowledgeFilterId;
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'offline_ready', label: '🎧 Offline Ready' },
  { id: 'long_form', label: 'Long-form 20m+' },
  { id: 'philosophy_mindset', label: 'Philosophy & Mindset' },
  { id: 'science_tech', label: 'Science & Tech' },
  { id: 'history_literature', label: 'History & Literature' },
  { id: 'followed', label: 'Followed Channels' },
  { id: 'watch_later', label: 'Watch Later' },
];

const VIDEO_KNOWLEDGE_SORTS: ReadonlyArray<{
  id: VideoKnowledgeSortId;
  label: string;
}> = [
  { id: 'recommended', label: 'Recommended (Algorithm)' },
  { id: 'newest', label: 'Newest' },
  { id: 'longest', label: 'Longest' },
  { id: 'most_audio_friendly', label: 'Most Audio-Friendly' },
];

const VIDEO_SHELF_ORDER: ReadonlyArray<{ id: string; title: string }> = [
  { id: 'available_offline', title: '🎧 Available Offline (Official Audio Match)' },
  { id: 'trending', title: '🔥 Trending Knowledge' },
  { id: 'deep_dives', title: '🧠 Deep Dives (20m+)' },
  { id: 'book_companions', title: '📚 Book Companion Videos' },
  { id: 'from_followed', title: '📡 From Channels You Follow' },
  { id: 'because_you_listened', title: '✨ Because You Listened To...' },
  { id: 'watch_later', title: '🕒 Watch Later / Continue Learning' },
];

export function DiscoverSection({
  activeCategory,
  online,
  items,
  onOpenSavedBook,
  audiobookProvider = defaultAudiobookProvider,
  podcastProvider = defaultPodcastProvider,
  curatedShelvesLoader = loadCuratedPodcastShelves,
  videoKnowledgeLoader,
  expandAllByDefault = false,
}: DiscoverSectionProps) {
  const [modeOverride, setModeOverride] = useState<{
    category: CategoryFilter;
    mode: DiscoverMode;
  } | null>(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'video-knowledge') {
        return { category: activeCategory, mode: 'video_knowledge' };
      }
    }
    return null;
  });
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

  // Video Knowledge (Seed + Atom RSS + IDB Cache + Local Ranker)
  const [videoFilter, setVideoFilter] = useState<VideoKnowledgeFilterId>('all');
  const [videoSort, setVideoSort] = useState<VideoKnowledgeSortId>('recommended');
  const [videoLayout, setVideoLayout] = useState<'grid' | 'list'>('grid');
  const [visibleVideoCount, setVisibleVideoCount] = useState(VIDEO_KNOWLEDGE_PAGE_SIZE);
  const [videoChannels, setVideoChannels] = useState<VideoChannelFeed[]>(() =>
    loadSavedVideoChannels(),
  );
  const [followedChannels, setFollowedChannels] = useState<FollowedChannelRecord[]>([]);
  const [addModalState, setAddModalState] = useState<{ open: boolean; tab: AddModalTabId }>({
    open: false,
    tab: 'follow_channel',
  });
  const [knowledgeNonce, setKnowledgeNonce] = useState(0);
  const [updatingInBackground, setUpdatingInBackground] = useState(false);
  const [knowledgeState, setKnowledgeState] = useState<{
    key: string;
    items: VideoKnowledgeItem[];
    shelves: Record<string, VideoKnowledgeItem[]>;
    updatedAt: number;
    totalPoolSize: number;
    isStaleBeyond12h: boolean;
    followedChannelIds: Set<string>;
    watchLaterIds: Set<string>;
    error: string | null;
  } | null>(null);
  const [apiExtraVideos, setApiExtraVideos] = useState<VideoKnowledgeItem[]>([]);
  const [apiNextPageToken, setApiNextPageToken] = useState<string | null>(null);
  const [loadingMoreVideos, setLoadingMoreVideos] = useState(false);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  const [selectedItem, setSelectedItem] = useState<DiscoverCatalogItem | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<VideoKnowledgeItem | null>(null);
  const [lookupTarget, setLookupTarget] = useState<LookupTarget | null>(null);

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
  const knowledgeKey = videoKnowledgeLoader
    ? `injected-vk:${videoChannels.map((c) => c.feedUrl).join('|')}:${retryToken}`
    : `vk:${knowledgeNonce}:${retryToken}`;

  // Fetch Audiobooks (or live Podcast search results) page 1 cleanly
  useEffect(() => {
    if (!online || activeCategory === 'music' || mode === 'video_knowledge') return;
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

  // Load Video Knowledge: instant cached/seed feed first (never blocks UI), then 6h background refresh
  useEffect(() => {
    if (!online || activeCategory === 'music' || mode !== 'video_knowledge') return;

    const controller = new AbortController();
    if (videoKnowledgeLoader) {
      void videoKnowledgeLoader(videoChannels, { signal: controller.signal })
        .then((res) => {
          if (!controller.signal.aborted) {
            setKnowledgeState({
              key: knowledgeKey,
              items: res.items,
              shelves: {},
              updatedAt: Date.now(),
              totalPoolSize: res.items.length,
              isStaleBeyond12h: false,
              followedChannelIds: new Set(),
              watchLaterIds: new Set(res.items.filter((v) => v.watchLater).map((v) => v.videoId)),
              error: null,
            });
          }
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) {
            setKnowledgeState({
              key: knowledgeKey,
              items: [],
              shelves: {},
              updatedAt: 0,
              totalPoolSize: 0,
              isStaleBeyond12h: false,
              followedChannelIds: new Set(),
              watchLaterIds: new Set(),
              error: err instanceof Error ? err.message : 'Unable to load Video Knowledge feed.',
            });
          }
        });
      return () => {
        controller.abort();
      };
    }

    void Promise.all([
      loadCachedVideoKnowledgeSnapshot({ localLibraryItems: items }),
      listFollowedChannels(),
    ])
      .then(([snapshot, channels]) => {
        if (controller.signal.aborted) return;
        setFollowedChannels(channels);
        setKnowledgeState({
          key: knowledgeKey,
          items: snapshot.items,
          shelves: snapshot.shelves,
          updatedAt: snapshot.meta.updatedAt,
          totalPoolSize: snapshot.meta.totalPoolSize,
          isStaleBeyond12h: snapshot.isStaleBeyond12h,
          followedChannelIds: snapshot.followedChannelIds,
          watchLaterIds: snapshot.watchLaterIds,
          error: null,
        });

        if (snapshot.needsBackgroundRefresh) {
          setUpdatingInBackground(true);
          void refreshVideoKnowledgeFeedInBackground({
            localLibraryItems: items,
            signal: controller.signal,
          })
            .then((refreshed) => {
              if (!controller.signal.aborted) {
                setKnowledgeState({
                  key: knowledgeKey,
                  items: refreshed.items,
                  shelves: refreshed.shelves,
                  updatedAt: refreshed.meta.updatedAt,
                  totalPoolSize: refreshed.meta.totalPoolSize,
                  isStaleBeyond12h: false,
                  followedChannelIds: refreshed.followedChannelIds,
                  watchLaterIds: refreshed.watchLaterIds,
                  error: null,
                });
                setUpdatingInBackground(false);
              }
            })
            .catch(() => {
              if (!controller.signal.aborted) setUpdatingInBackground(false);
            });
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setKnowledgeState({
            key: knowledgeKey,
            items: [],
            shelves: {},
            updatedAt: 0,
            totalPoolSize: 0,
            isStaleBeyond12h: false,
            followedChannelIds: new Set(),
            watchLaterIds: new Set(),
            error: err instanceof Error ? err.message : 'Unable to load Video Knowledge feed.',
          });
        }
      });

    return () => {
      controller.abort();
    };
  }, [activeCategory, items, knowledgeKey, mode, online, videoChannels, videoKnowledgeLoader]);

  // Optional live YouTube Data API search overlay ONLY when API key is configured & query non-empty
  useEffect(() => {
    if (!online || mode !== 'video_knowledge' || videoKnowledgeLoader || !trimmedQuery || !hasYouTubeApiAccess()) {
      return;
    }
    const controller = new AbortController();
    void searchAudioFriendlyVideos({
      query: trimmedQuery,
      duration: 'medium',
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setApiExtraVideos(res.items);
          setApiNextPageToken(res.nextPageToken);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [mode, online, trimmedQuery, videoKnowledgeLoader]);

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

  async function handleFollowChannelFromModal(rawInput: string, customTitle?: string) {
    if (videoKnowledgeLoader) {
      const feed = normalizeChannelFeedInput(rawInput, customTitle);
      if (videoChannels.some((c) => c.feedUrl === feed.feedUrl)) {
        throw new Error('That channel feed is already in your list.');
      }
      const next = [...videoChannels, feed];
      setVideoChannels(next);
      saveVideoChannels(next);
      return;
    }

    await ensureCuratedChannelsSeeded();
    const record = await resolveAndFollowYouTubeChannel(rawInput, { customTitle });
    if (record.channelId) {
      void recordVideoAffinity({ channelId: record.channelId });
    }
    const updated = await listFollowedChannels();
    setFollowedChannels(updated);
    setKnowledgeNonce((n) => n + 1);
  }

  async function handleRemoveChannel(channelId: string) {
    if (videoKnowledgeLoader) {
      const next = videoChannels.filter((c) => c.id !== channelId);
      setVideoChannels(next);
      saveVideoChannels(next);
      return;
    }
    const next = await unfollowYouTubeChannel(channelId);
    setFollowedChannels(next);
    setKnowledgeNonce((n) => n + 1);
  }

  async function handleToggleWatchLaterVideo(vid: VideoKnowledgeItem) {
    const saved = await toggleWatchLater(vid);
    if (saved) {
      void recordVideoAffinity({ topics: vid.topics, channelId: vid.channelId });
    }
    setKnowledgeState((prev) => {
      if (!prev) return prev;
      const nextWatchLaterIds = new Set(prev.watchLaterIds);
      if (saved) nextWatchLaterIds.add(vid.videoId);
      else nextWatchLaterIds.delete(vid.videoId);
      const nextItems = prev.items.map((it) =>
        it.videoId === vid.videoId ? { ...it, watchLater: saved } : it,
      );
      return {
        ...prev,
        items: nextItems,
        watchLaterIds: nextWatchLaterIds,
      };
    });
  }

  const handleOpenVideoOnline = useCallback((vid: VideoKnowledgeItem) => {
    void recordVideoAffinity({ topics: vid.topics, channelId: vid.channelId });
    setSelectedVideo(vid);
  }, []);

  const handleLoadMoreKnowledge = useCallback(async () => {
    const totalAvailable = knowledgeState?.items.length ?? 0;
    if (visibleVideoCount < totalAvailable) {
      setVisibleVideoCount((c) => c + VIDEO_KNOWLEDGE_PAGE_SIZE);
      return;
    }
    if (!apiNextPageToken || loadingMoreVideos || videoKnowledgeLoader || !hasYouTubeApiAccess()) {
      return;
    }
    setLoadingMoreVideos(true);
    try {
      const nextRes = await searchAudioFriendlyVideos({
        query: trimmedQuery || undefined,
        duration: 'medium',
        pageToken: apiNextPageToken,
      });
      setApiExtraVideos((prev) =>
        Array.from(new Map([...prev, ...nextRes.items].map((v) => [v.videoId, v])).values()),
      );
      setApiNextPageToken(nextRes.nextPageToken);
    } finally {
      setLoadingMoreVideos(false);
    }
  }, [apiNextPageToken, knowledgeState?.items.length, loadingMoreVideos, trimmedQuery, videoKnowledgeLoader, visibleVideoCount]);

  const isPagedLoading = pagedState?.key !== audiobookRequestKey;
  const pagedItems = pagedState?.key === audiobookRequestKey ? pagedState.items : [];
  const pagedHasMore = pagedState?.key === audiobookRequestKey ? pagedState.hasMore : false;
  const pagedError = pagedState?.key === audiobookRequestKey ? pagedState.error : null;

  const isShelvesLoading = podcastShelvesState?.key !== podcastShelvesKey;
  const podcastShelves =
    podcastShelvesState?.key === podcastShelvesKey ? podcastShelvesState.shelves : [];
  const podcastShelvesError =
    podcastShelvesState?.key === podcastShelvesKey ? podcastShelvesState.error : null;

  const isVideoLoading = knowledgeState?.key !== knowledgeKey;
  const pooledKnowledgeItems = useMemo(() => {
    const base = knowledgeState?.key === knowledgeKey ? knowledgeState.items : [];
    if (apiExtraVideos.length === 0 || !trimmedQuery) return base;
    const merged = new Map<string, VideoKnowledgeItem>();
    for (const item of base) merged.set(item.videoId, item);
    for (const extra of apiExtraVideos) {
      if (!merged.has(extra.videoId)) merged.set(extra.videoId, extra);
    }
    return Array.from(merged.values());
  }, [apiExtraVideos, knowledgeKey, knowledgeState, trimmedQuery]);

  const filteredKnowledge = useMemo(
    () =>
      filterAndSortVideoKnowledge(pooledKnowledgeItems, {
        filter: videoFilter,
        sort: videoSort,
        query: trimmedQuery,
        followedChannelIds: knowledgeState?.followedChannelIds,
        watchLaterIds: knowledgeState?.watchLaterIds,
      }),
    [knowledgeState?.followedChannelIds, knowledgeState?.watchLaterIds, pooledKnowledgeItems, trimmedQuery, videoFilter, videoSort],
  );

  const visibleKnowledgeItems = filteredKnowledge.slice(0, visibleVideoCount);
  const hasMorePoolPages =
    visibleVideoCount < filteredKnowledge.length ||
    Boolean(trimmedQuery && apiNextPageToken && hasYouTubeApiAccess());
  const knowledgeShelves = knowledgeState?.key === knowledgeKey ? knowledgeState.shelves : {};
  const showKnowledgeShelves =
    !videoKnowledgeLoader &&
    !trimmedQuery &&
    videoFilter === 'all' &&
    videoSort === 'recommended' &&
    Object.values(knowledgeShelves).some((list) => list.length > 0);
  const displayedChannels: ReadonlyArray<{ id: string; title: string }> = videoKnowledgeLoader
    ? videoChannels
    : followedChannels;

  useEffect(() => {
    const el = loadMoreSentinelRef.current;
    if (
      !el ||
      mode !== 'video_knowledge' ||
      !hasMorePoolPages ||
      typeof IntersectionObserver === 'undefined'
    ) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void handleLoadMoreKnowledge();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [handleLoadMoreKnowledge, hasMorePoolPages, mode]);

  // Hide all online Discover shelves cleanly when offline
  if (!online || activeCategory === 'music') {
    return null;
  }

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

          {/* Mode Pills: Audiobooks | Podcasts | Video Knowledge */}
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
              aria-pressed={mode === 'video_knowledge'}
              onClick={() => setModeOverride({ category: activeCategory, mode: 'video_knowledge' })}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors md:min-h-8 ${
                mode === 'video_knowledge'
                  ? 'bg-accent text-on-accent'
                  : 'border border-line bg-surface text-text-secondary hover:bg-tint-strong hover:text-text-primary'
              }`}
            >
              <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Video Knowledge</span>
            </button>
          </div>
        </div>

        {/* Search + Sort Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {mode !== 'video_knowledge' ? (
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
                    : 'Filter video knowledge...'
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

      {/* MODE 3: VIDEO KNOWLEDGE (Seed + IDB Ranker + Official Audio Lookup + Online Embed) */}
      {mode === 'video_knowledge' ? (
        <div className="space-y-5">
          {/* Status Pill Header + Single Modal Action */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-text-primary">
                <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                <span>
                  Knowledge Feed ·{' '}
                  {formatRelativeUpdatedAge(knowledgeState?.updatedAt ?? 0)} ·{' '}
                  {knowledgeState?.totalPoolSize ?? filteredKnowledge.length} videos
                </span>
              </span>

              {updatingInBackground || knowledgeState?.isStaleBeyond12h ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-tint px-2.5 py-1 text-[11px] font-medium text-accent">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>Updating feed…</span>
                </span>
              ) : null}

              {!hasYouTubeApiAccess() ? (
                <span
                  title="Limited Feed · Add API Key in Settings for full YouTube statistics"
                  className="inline-flex items-center rounded-full border border-line/70 bg-canvas px-2.5 py-1 text-[11px] text-text-secondary"
                >
                  Limited Feed · Add API Key in Settings
                </span>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => setAddModalState({ open: true, tab: 'follow_channel' })}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-xs font-semibold text-text-primary transition hover:bg-tint-strong md:min-h-8"
            >
              <Plus className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              <span>Add Channel or URL</span>
            </button>
          </div>

          {/* Single Unified Filter Toolbar + Sort + Layout Toggle */}
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div
              role="group"
              aria-label="Video Knowledge filters"
              className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 lg:flex-wrap lg:overflow-visible"
            >
              {VIDEO_KNOWLEDGE_FILTERS.map((chip) => {
                const active = videoFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setVideoFilter(chip.id);
                      setVisibleVideoCount(VIDEO_KNOWLEDGE_PAGE_SIZE);
                      if (chip.id !== 'all') {
                        void recordVideoAffinity({ topics: [chip.id] });
                      }
                    }}
                    className={`min-h-11 shrink-0 rounded-full px-3.5 text-xs font-medium transition-colors md:min-h-8 ${
                      active
                        ? 'bg-accent font-semibold text-on-accent'
                        : 'border border-line bg-surface text-text-secondary hover:bg-tint-strong hover:text-text-primary'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <select
                aria-label="Sort Video Knowledge"
                value={videoSort}
                onChange={(e) => setVideoSort(e.target.value as VideoKnowledgeSortId)}
                className="min-h-11 rounded-full border border-line bg-surface px-3 text-xs font-medium text-text-primary focus:border-accent focus:outline-none md:min-h-8"
              >
                {VIDEO_KNOWLEDGE_SORTS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <div role="group" aria-label="View layout" className="flex items-center rounded-full border border-line bg-surface p-0.5">
                <button
                  type="button"
                  aria-label="Grid view"
                  aria-pressed={videoLayout === 'grid'}
                  onClick={() => setVideoLayout('grid')}
                  className={`flex min-h-10 min-w-10 items-center justify-center rounded-full transition md:min-h-7 md:min-w-7 ${
                    videoLayout === 'grid'
                      ? 'bg-accent text-on-accent'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="List view"
                  aria-pressed={videoLayout === 'list'}
                  onClick={() => setVideoLayout('list')}
                  className={`flex min-h-10 min-w-10 items-center justify-center rounded-full transition md:min-h-7 md:min-w-7 ${
                    videoLayout === 'list'
                      ? 'bg-accent text-on-accent'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <List className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {isVideoLoading ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-line bg-surface p-4 text-xs text-text-secondary">
              <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
              <span>Loading Video Knowledge…</span>
            </div>
          ) : knowledgeState?.error ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn-border bg-warn-bg p-4 text-xs text-warn-text">
              <span>{knowledgeState.error}</span>
              <button
                type="button"
                onClick={() => setRetryToken((n) => n + 1)}
                className="min-h-11 rounded-full border border-warn-border px-4 font-semibold text-warn-text md:min-h-8"
              >
                Retry
              </button>
            </div>
          ) : filteredKnowledge.length === 0 ? (
            <div className="space-y-1 rounded-xl border border-line bg-surface p-5 text-center">
              <p className="text-sm font-semibold text-text-primary">No Video Knowledge found</p>
              <p className="text-xs text-text-secondary">
                Try another filter, clear your search, or paste a YouTube URL via + Add Channel or
                URL.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* YouTube-Style Horizontal Shelves */}
              {showKnowledgeShelves ? (
                <div className="space-y-6">
                  {VIDEO_SHELF_ORDER.map((spec) => {
                    const shelfVideos = knowledgeShelves[spec.id] ?? [];
                    if (shelfVideos.length === 0) return null;
                    return (
                      <div key={spec.id} className="space-y-2.5">
                        <h3 className="text-base font-bold tracking-tight text-text-primary md:text-lg">
                          {spec.title}
                        </h3>
                        <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
                          {shelfVideos.slice(0, 10).map((vid) => (
                            <div key={`${spec.id}-${vid.videoId}`} className="w-64 shrink-0 sm:w-72">
                              <VideoKnowledgeCard
                                item={vid}
                                viewLayout="grid"
                                onPlayOnline={handleOpenVideoOnline}
                                onFindOfficialAudio={(v) =>
                                  setLookupTarget({ videoId: v.videoId, item: v })
                                }
                                onToggleWatchLater={(v) => void handleToggleWatchLaterVideo(v)}
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {/* Paginated Pool Grid / Compact List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold tracking-tight text-text-primary md:text-lg">
                    All Video Knowledge
                  </h3>
                  <span className="text-xs tabular-nums text-text-secondary">
                    Showing {visibleKnowledgeItems.length} of {filteredKnowledge.length}
                  </span>
                </div>

                {videoLayout === 'list' ? (
                  <div className="space-y-2.5">
                    {visibleKnowledgeItems.map((vid) => (
                      <VideoKnowledgeCard
                        key={vid.videoId}
                        item={vid}
                        viewLayout="list"
                        onPlayOnline={handleOpenVideoOnline}
                        onFindOfficialAudio={(v) =>
                          setLookupTarget({ videoId: v.videoId, item: v })
                        }
                        onToggleWatchLater={(v) => void handleToggleWatchLaterVideo(v)}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                    {visibleKnowledgeItems.map((vid) => (
                      <VideoKnowledgeCard
                        key={vid.videoId}
                        item={vid}
                        viewLayout="grid"
                        onPlayOnline={handleOpenVideoOnline}
                        onFindOfficialAudio={(v) =>
                          setLookupTarget({ videoId: v.videoId, item: v })
                        }
                        onToggleWatchLater={(v) => void handleToggleWatchLaterVideo(v)}
                      />
                    ))}
                  </div>
                )}

                {hasMorePoolPages ? (
                  <div ref={loadMoreSentinelRef} className="flex justify-center pt-2">
                    <button
                      type="button"
                      disabled={loadingMoreVideos}
                      onClick={() => void handleLoadMoreKnowledge()}
                      className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface px-6 text-xs font-semibold text-text-primary hover:bg-tint-strong disabled:opacity-50 md:min-h-9"
                    >
                      {loadingMoreVideos
                        ? 'Loading more…'
                        : `Load More (${Math.min(VIDEO_KNOWLEDGE_PAGE_SIZE, Math.max(1, filteredKnowledge.length - visibleKnowledgeItems.length))} more)`}
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
      ) : null}

      <AddChannelOrUrlModal
        key={addModalState.open ? addModalState.tab : 'closed'}
        open={addModalState.open}
        initialTab={addModalState.tab}
        followedChannels={displayedChannels}
        onFollowChannel={handleFollowChannelFromModal}
        onRemoveChannel={handleRemoveChannel}
        onLookupVideoUrl={(videoId) => setLookupTarget({ videoId })}
        onClose={() => setAddModalState((prev) => ({ ...prev, open: false }))}
      />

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

      <OfficialAudioLookupModal
        target={lookupTarget}
        savedItem={
          lookupTarget
            ? (savedByFingerprint.get(`discover:official-match:${lookupTarget.videoId}`) ?? null)
            : null
        }
        onClose={() => setLookupTarget(null)}
        onOpenSavedBook={onOpenSavedBook}
        onPlayOnline={(vid) => handleOpenVideoOnline(vid)}
        onMatchStateChanged={() => setKnowledgeNonce((n) => n + 1)}
      />
    </section>
  );
}
