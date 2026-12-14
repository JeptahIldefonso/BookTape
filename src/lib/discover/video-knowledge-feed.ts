import type { LibraryItem } from '../../types/media';
import {
  getDiscoverDb,
  getUserAffinityProfile,
  getVideoKnowledgeMeta,
  listFollowedChannels,
  listVideoKnowledgeCache,
  listWatchLater,
  saveVideoKnowledgeMeta,
  upsertVideoKnowledgeCacheBulk,
  VIDEO_KNOWLEDGE_CACHE_TTL_MS,
  type VideoKnowledgeMetaRecord,
} from '../storage/discover-db';
import {
  buildOfficialYouTubeEmbedUrl,
  inferTopicsAndKind,
  STARTER_WEB_VIDEO_KNOWLEDGE,
  YOUTUBE_VIDEO_ID_RE,
} from './video-knowledge-catalog';
import {
  buildVideoKnowledgeShelves,
  rankVideoKnowledgePool,
} from './video-knowledge-ranker';
import type { VideoKnowledgeItem } from './types';
import {
  enrichVideosWithYouTubeStats,
  ensureCuratedChannelsSeeded,
  hasYouTubeApiAccess,
  syncAllFollowedChannels,
} from './youtube-api';

export const CURRENT_SEED_VERSION = 1;
export const VIDEO_KNOWLEDGE_STALE_REFRESH_MS = 12 * 60 * 60 * 1000; // 12h subtle notice
export const VIDEO_KNOWLEDGE_PAGE_SIZE = 30;

export interface SeedFileItemRaw {
  videoId?: string;
  title?: string;
  channelId?: string;
  channelTitle?: string;
  descriptionSnippet?: string;
  publishedAt?: string;
  durationSec?: number;
  thumbnailUrl?: string;
  viewCount?: number;
  likeCount?: number;
  embeddable?: boolean;
  topics?: string[];
  source?: string;
  onlineOnly?: boolean;
}

interface SeedFilePayload {
  seedVersion?: number;
  items?: SeedFileItemRaw[];
}

export interface VideoKnowledgeFeedSnapshot {
  items: VideoKnowledgeItem[];
  shelves: Record<string, VideoKnowledgeItem[]>;
  meta: VideoKnowledgeMetaRecord;
  needsBackgroundRefresh: boolean;
  isStaleBeyond12h: boolean;
  followedChannelIds: Set<string>;
  watchLaterIds: Set<string>;
}

function normalizeSeedItem(raw: SeedFileItemRaw): VideoKnowledgeItem | null {
  const videoId = raw.videoId?.trim() ?? '';
  if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) return null;
  const title = raw.title?.trim() || 'Knowledge Video';
  const channelTitle = raw.channelTitle?.trim() || 'Knowledge Channel';
  const descriptionSnippet = raw.descriptionSnippet?.trim() ?? '';
  const { topics, contentKind } = inferTopicsAndKind(
    title,
    descriptionSnippet,
    channelTitle,
    raw.topics ?? [],
  );

  return {
    id: `yt-vid-${videoId}`,
    videoId,
    title,
    channelId: raw.channelId?.trim() ?? '',
    channelTitle,
    descriptionSnippet,
    publishedAt: (raw.publishedAt ?? '').slice(0, 10),
    durationSec: typeof raw.durationSec === 'number' ? raw.durationSec : undefined,
    thumbnailUrl: raw.thumbnailUrl?.trim() || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    embedUrl: buildOfficialYouTubeEmbedUrl(videoId),
    viewCount: typeof raw.viewCount === 'number' ? raw.viewCount : undefined,
    likeCount: typeof raw.likeCount === 'number' ? raw.likeCount : undefined,
    embeddable: raw.embeddable ?? true,
    topics,
    audioFriendlyScore: 72,
    shelves: [],
    source: 'seed',
    onlineOnly: raw.onlineOnly ?? true,
    contentKind,
  };
}

export async function loadBundledSeedItems(
  seedLoader?: () => Promise<SeedFileItemRaw[]>,
): Promise<VideoKnowledgeItem[]> {
  let rawItems: SeedFileItemRaw[] = [];
  if (seedLoader) {
    rawItems = await seedLoader();
  } else if (typeof fetch === 'function') {
    try {
      const base =
        typeof document !== 'undefined' && document.baseURI
          ? document.baseURI
          : 'http://localhost/';
      const url = new URL('video-knowledge-seed.json', base).toString();
      const res = await fetch(url);
      if (res.ok) {
        const json = (await res.json()) as SeedFilePayload;
        rawItems = Array.isArray(json.items) ? json.items : [];
      }
    } catch {
      rawItems = [];
    }
  }

  const normalized = rawItems
    .map(normalizeSeedItem)
    .filter((v): v is VideoKnowledgeItem => Boolean(v));

  if (normalized.length > 0) {
    return normalized;
  }

  return [...STARTER_WEB_VIDEO_KNOWLEDGE];
}

async function overlayLookupsAndWatchLater(
  items: ReadonlyArray<VideoKnowledgeItem>,
): Promise<{
  items: VideoKnowledgeItem[];
  watchLaterIds: Set<string>;
}> {
  const [watchLaterList, db] = await Promise.all([listWatchLater(), getDiscoverDb()]);
  const watchLaterIds = new Set(watchLaterList.map((w) => w.videoId));
  const lookupRecords = await db.getAll('official_audio_lookups');
  const now = Date.now();
  const lookupById = new Map(
    lookupRecords
      .filter((r) => r.expiresAt > now)
      .map((r) => [r.videoId, r.result]),
  );

  const merged = items.map((item) => {
    const lookup = lookupById.get(item.videoId);
    const officialAudioMatch =
      lookup?.match
        ? {
            matched: true,
            confidence: lookup.match.confidence,
            source: lookup.match.source,
            feedUrl: lookup.match.feedUrl,
            episodeTitle: lookup.match.episodeTitle,
            enclosureUrl: lookup.match.enclosureUrl,
            mimeType: lookup.match.mimeType,
            showTitle: lookup.match.showTitle,
            coverUrl: lookup.match.coverUrl,
            attribution: lookup.match.attribution,
            matchedAt: new Date(lookup.lookedUpAt ?? now).toISOString(),
          }
        : item.officialAudioMatch;

    return {
      ...item,
      officialAudioMatch,
      onlineOnly: !officialAudioMatch?.matched,
      watchLater: watchLaterIds.has(item.videoId),
    };
  });

  return { items: merged, watchLaterIds };
}

export async function loadCachedVideoKnowledgeSnapshot(options: {
  localLibraryItems?: ReadonlyArray<LibraryItem>;
  seedLoader?: () => Promise<SeedFileItemRaw[]>;
  now?: number;
} = {}): Promise<VideoKnowledgeFeedSnapshot> {
  const now = options.now ?? Date.now();
  const [cachedRecords, existingMeta, followedChannels, affinity] = await Promise.all([
    listVideoKnowledgeCache(),
    getVideoKnowledgeMeta(),
    ensureCuratedChannelsSeeded(),
    getUserAffinityProfile(),
  ]);

  let baseItems = cachedRecords.map((r) => r.item);
  let meta = existingMeta;

  if (baseItems.length < 100 || !meta || meta.seedVersion < CURRENT_SEED_VERSION) {
    const seedItems = await loadBundledSeedItems(options.seedLoader);
    const byId = new Map<string, VideoKnowledgeItem>();
    for (const item of baseItems) {
      byId.set(item.videoId, item);
    }
    for (const seed of seedItems) {
      if (!byId.has(seed.videoId)) {
        byId.set(seed.videoId, seed);
      }
    }
    baseItems = Array.from(byId.values());

    await upsertVideoKnowledgeCacheBulk(
      baseItems.map((item) => ({
        videoId: item.videoId,
        item,
        fetchedAt: existingMeta?.updatedAt ?? now,
      })),
    );

    meta = {
      id: 'feed',
      updatedAt: existingMeta?.updatedAt ?? 0,
      totalPoolSize: baseItems.length,
      seedVersion: CURRENT_SEED_VERSION,
    };
    await saveVideoKnowledgeMeta(meta);
  }

  const { items: overlaid, watchLaterIds } = await overlayLookupsAndWatchLater(baseItems);
  const ranked = rankVideoKnowledgePool(overlaid, affinity, now);
  const followedChannelIds = new Set(
    followedChannels.map((c) => c.channelId).filter((id): id is string => Boolean(id)),
  );
  const shelves = buildVideoKnowledgeShelves(ranked, {
    followedChannelIds,
    watchLaterIds,
    localLibraryItems: options.localLibraryItems,
  });

  const lastUpdatedAt = meta?.updatedAt ?? 0;
  const ageMs = lastUpdatedAt > 0 ? Math.max(0, now - lastUpdatedAt) : Infinity;

  return {
    items: ranked,
    shelves,
    meta: meta ?? {
      id: 'feed',
      updatedAt: now,
      totalPoolSize: ranked.length,
      seedVersion: CURRENT_SEED_VERSION,
    },
    needsBackgroundRefresh: ageMs >= VIDEO_KNOWLEDGE_CACHE_TTL_MS,
    isStaleBeyond12h: lastUpdatedAt > 0 && ageMs >= VIDEO_KNOWLEDGE_STALE_REFRESH_MS,
    followedChannelIds,
    watchLaterIds,
  };
}

export async function refreshVideoKnowledgeFeedInBackground(options: {
  localLibraryItems?: ReadonlyArray<LibraryItem>;
  force?: boolean;
  signal?: AbortSignal;
  now?: number;
} = {}): Promise<VideoKnowledgeFeedSnapshot> {
  const now = options.now ?? Date.now();
  const [followedChannels, cachedRecords, meta, affinity] = await Promise.all([
    listFollowedChannels(),
    listVideoKnowledgeCache(),
    getVideoKnowledgeMeta(),
    getUserAffinityProfile(),
  ]);

  const channels =
    followedChannels.length > 0 ? followedChannels : await ensureCuratedChannelsSeeded();

  const ageMs = meta?.updatedAt ? Math.max(0, now - meta.updatedAt) : Infinity;
  if (!options.force && ageMs < VIDEO_KNOWLEDGE_CACHE_TTL_MS && cachedRecords.length >= 100) {
    return loadCachedVideoKnowledgeSnapshot({
      localLibraryItems: options.localLibraryItems,
      now,
    });
  }

  const synced = await syncAllFollowedChannels(channels, {
    signal: options.signal,
  });

  let freshItems = synced.items;
  if (hasYouTubeApiAccess()) {
    freshItems = await enrichVideosWithYouTubeStats(freshItems, {
      signal: options.signal,
    });
  }

  const mergedMap = new Map<string, VideoKnowledgeItem>();
  for (const rec of cachedRecords) {
    mergedMap.set(rec.videoId, rec.item);
  }
  for (const item of freshItems) {
    const prev = mergedMap.get(item.videoId);
    mergedMap.set(item.videoId, prev ? { ...prev, ...item, officialAudioMatch: prev.officialAudioMatch } : item);
  }

  const allItems = Array.from(mergedMap.values());
  await upsertVideoKnowledgeCacheBulk(
    allItems.map((item) => ({
      videoId: item.videoId,
      item,
      fetchedAt: now,
    })),
  );

  const nextMeta: VideoKnowledgeMetaRecord = {
    id: 'feed',
    updatedAt: now,
    totalPoolSize: allItems.length,
    seedVersion: CURRENT_SEED_VERSION,
  };
  await saveVideoKnowledgeMeta(nextMeta);

  const { items: overlaid, watchLaterIds } = await overlayLookupsAndWatchLater(allItems);
  const ranked = rankVideoKnowledgePool(overlaid, affinity, now);
  const followedChannelIds = new Set(
    synced.channels.map((c) => c.channelId).filter((id): id is string => Boolean(id)),
  );
  const shelves = buildVideoKnowledgeShelves(ranked, {
    followedChannelIds,
    watchLaterIds,
    localLibraryItems: options.localLibraryItems,
  });

  return {
    items: ranked,
    shelves,
    meta: nextMeta,
    needsBackgroundRefresh: false,
    isStaleBeyond12h: false,
    followedChannelIds,
    watchLaterIds,
  };
}

export function formatRelativeUpdatedAge(updatedAtMs: number, now = Date.now()): string {
  if (!updatedAtMs || updatedAtMs <= 0) return 'Bundled catalog';
  const diffSec = Math.max(0, Math.round((now - updatedAtMs) / 1000));
  if (diffSec < 60) return 'Updated just now';
  const mins = Math.round(diffSec / 60);
  if (mins < 60) return `Updated ${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `Updated ${hours}h ago`;
  const days = Math.round(hours / 24);
  return `Updated ${days}d ago`;
}
