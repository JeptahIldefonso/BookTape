import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  DiscoverCatalogItem,
  DiscoverChapter,
  OfficialAudioLookupResult,
  VideoKnowledgeItem,
} from '../discover/types';

const DISCOVER_DB_NAME = 'booktape-discover-db';
const DISCOVER_DB_VERSION = 2;

export const VIDEO_KNOWLEDGE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6h
export const OFFICIAL_AUDIO_LOOKUP_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30d
export const YT_SEARCH_CACHE_TTL_MS = 18 * 60 * 60 * 1000; // 18h

export interface FollowedChannelRecord {
  id: string;
  title: string;
  handle?: string;
  channelId?: string;
  uploadsPlaylistId?: string;
  feedUrl?: string;
  searchHint?: string;
  websubTopicUrl?: string;
  isSeeded?: boolean;
  lastSyncedAt: number;
  updatedAt: number;
}

export interface FollowedPodcastRecord {
  id: string;
  title: string;
  author: string;
  feedUrl: string;
  coverUrl: string | null;
  latestEpisodes: DiscoverChapter[];
  lastSyncedAt: number;
  updatedAt: number;
}

export interface YtSearchCacheRecord {
  cacheKey: string;
  payloadJson: string;
  createdAt: number;
  expiresAt: number;
}

export interface WatchLaterRecord extends VideoKnowledgeItem {
  addedAt: number;
}

export interface VideoKnowledgeCacheRecord {
  videoId: string;
  item: VideoKnowledgeItem;
  fetchedAt: number;
}

export interface OfficialAudioLookupCacheRecord {
  videoId: string;
  result: OfficialAudioLookupResult;
  fetchedAt: number;
  expiresAt: number;
}

export interface UserAffinityProfile {
  id: 'profile';
  topicWeights: Record<string, number>;
  channelWeights: Record<string, number>;
  offlinePreference: number;
  updatedAt: number;
}

export interface VideoKnowledgeMetaRecord {
  id: 'feed';
  updatedAt: number;
  totalPoolSize: number;
  seedVersion: number;
}

interface BookTapeDiscoverDB extends DBSchema {
  followed_channels: {
    key: string;
    value: FollowedChannelRecord;
    indexes: { updatedAt: number };
  };
  followed_podcasts: {
    key: string;
    value: FollowedPodcastRecord;
    indexes: { feedUrl: string; updatedAt: number };
  };
  yt_search_cache: {
    key: string;
    value: YtSearchCacheRecord;
    indexes: { expiresAt: number };
  };
  watch_later: {
    key: string;
    value: WatchLaterRecord;
    indexes: { addedAt: number };
  };
  video_knowledge_cache: {
    key: string;
    value: VideoKnowledgeCacheRecord;
    indexes: { fetchedAt: number };
  };
  official_audio_lookups: {
    key: string;
    value: OfficialAudioLookupCacheRecord;
    indexes: { expiresAt: number };
  };
  user_affinity: {
    key: 'profile';
    value: UserAffinityProfile;
  };
  video_knowledge_meta: {
    key: 'feed';
    value: VideoKnowledgeMetaRecord;
  };
}

let discoverDbPromise: Promise<IDBPDatabase<BookTapeDiscoverDB>> | null = null;

export function getDiscoverDb(): Promise<IDBPDatabase<BookTapeDiscoverDB>> {
  if (!discoverDbPromise) {
    discoverDbPromise = openDB<BookTapeDiscoverDB>(DISCOVER_DB_NAME, DISCOVER_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('followed_channels')) {
          const ch = db.createObjectStore('followed_channels', { keyPath: 'id' });
          ch.createIndex('updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('followed_podcasts')) {
          const pod = db.createObjectStore('followed_podcasts', { keyPath: 'id' });
          pod.createIndex('feedUrl', 'feedUrl');
          pod.createIndex('updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('yt_search_cache')) {
          const cache = db.createObjectStore('yt_search_cache', { keyPath: 'cacheKey' });
          cache.createIndex('expiresAt', 'expiresAt');
        }
        if (!db.objectStoreNames.contains('watch_later')) {
          const wl = db.createObjectStore('watch_later', { keyPath: 'videoId' });
          wl.createIndex('addedAt', 'addedAt');
        }
        if (!db.objectStoreNames.contains('video_knowledge_cache')) {
          const vk = db.createObjectStore('video_knowledge_cache', { keyPath: 'videoId' });
          vk.createIndex('fetchedAt', 'fetchedAt');
        }
        if (!db.objectStoreNames.contains('official_audio_lookups')) {
          const ol = db.createObjectStore('official_audio_lookups', { keyPath: 'videoId' });
          ol.createIndex('expiresAt', 'expiresAt');
        }
        if (!db.objectStoreNames.contains('user_affinity')) {
          db.createObjectStore('user_affinity', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('video_knowledge_meta')) {
          db.createObjectStore('video_knowledge_meta', { keyPath: 'id' });
        }
      },
    });
  }
  return discoverDbPromise;
}

export async function resetDiscoverDbForTests(): Promise<void> {
  if (discoverDbPromise) {
    const db = await discoverDbPromise;
    db.close();
    discoverDbPromise = null;
  }
  const { deleteDB } = await import('idb');
  await deleteDB(DISCOVER_DB_NAME);
}

// --- Followed YouTube Channels ---
export async function listFollowedChannels(): Promise<FollowedChannelRecord[]> {
  const db = await getDiscoverDb();
  const list = await db.getAll('followed_channels');
  return list.sort((a, b) => a.updatedAt - b.updatedAt);
}

export async function saveFollowedChannel(record: FollowedChannelRecord): Promise<void> {
  const db = await getDiscoverDb();
  await db.put('followed_channels', record);
}

export async function saveFollowedChannelsBulk(
  records: ReadonlyArray<FollowedChannelRecord>,
): Promise<void> {
  if (records.length === 0) return;
  const db = await getDiscoverDb();
  const tx = db.transaction('followed_channels', 'readwrite');
  for (const r of records) {
    await tx.store.put(r);
  }
  await tx.done;
}

export async function removeFollowedChannelRecord(id: string): Promise<void> {
  const db = await getDiscoverDb();
  await db.delete('followed_channels', id);
}

// --- Followed Podcasts (RSS Auto-Sync) ---
export async function listFollowedPodcasts(): Promise<FollowedPodcastRecord[]> {
  const db = await getDiscoverDb();
  const list = await db.getAll('followed_podcasts');
  return list.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveFollowedPodcast(item: DiscoverCatalogItem): Promise<FollowedPodcastRecord> {
  const db = await getDiscoverDb();
  const now = Date.now();
  const record: FollowedPodcastRecord = {
    id: item.id,
    title: item.title,
    author: item.author,
    feedUrl: item.feedUrl ?? '',
    coverUrl: item.coverUrl,
    latestEpisodes: item.chapters.slice(0, 12),
    lastSyncedAt: now,
    updatedAt: now,
  };
  await db.put('followed_podcasts', record);
  return record;
}

export async function updateFollowedPodcastRecord(record: FollowedPodcastRecord): Promise<void> {
  const db = await getDiscoverDb();
  await db.put('followed_podcasts', record);
}

export async function removeFollowedPodcastRecord(id: string): Promise<void> {
  const db = await getDiscoverDb();
  await db.delete('followed_podcasts', id);
}

// --- YouTube Data API Quota Cache (18h) ---
export async function readYtCache<T>(cacheKey: string, now = Date.now()): Promise<T | null> {
  try {
    const db = await getDiscoverDb();
    const record = await db.get('yt_search_cache', cacheKey);
    if (!record) return null;
    if (record.expiresAt <= now) {
      await db.delete('yt_search_cache', cacheKey);
      return null;
    }
    return JSON.parse(record.payloadJson) as T;
  } catch {
    return null;
  }
}

export async function writeYtCache<T>(
  cacheKey: string,
  value: T,
  ttlMs = YT_SEARCH_CACHE_TTL_MS,
  now = Date.now(),
): Promise<void> {
  try {
    const db = await getDiscoverDb();
    await db.put('yt_search_cache', {
      cacheKey,
      payloadJson: JSON.stringify(value),
      createdAt: now,
      expiresAt: now + ttlMs,
    });
  } catch {
    // Ignore cache write errors cleanly
  }
}

// --- Video Knowledge Feed Cache (6h TTL pool) ---
export async function listVideoKnowledgeCache(): Promise<VideoKnowledgeCacheRecord[]> {
  const db = await getDiscoverDb();
  return db.getAll('video_knowledge_cache');
}

export async function upsertVideoKnowledgeCacheBulk(
  records: ReadonlyArray<VideoKnowledgeCacheRecord>,
): Promise<void> {
  if (records.length === 0) return;
  const db = await getDiscoverDb();
  const tx = db.transaction('video_knowledge_cache', 'readwrite');
  for (const r of records) {
    await tx.store.put(r);
  }
  await tx.done;
}

export async function updateVideoKnowledgeCacheMatch(
  videoId: string,
  match: VideoKnowledgeItem['officialAudioMatch'],
): Promise<void> {
  const db = await getDiscoverDb();
  const existing = await db.get('video_knowledge_cache', videoId);
  if (!existing) return;
  await db.put('video_knowledge_cache', {
    ...existing,
    item: {
      ...existing.item,
      officialAudioMatch: match,
      onlineOnly: !match?.matched,
    },
  });
}

// --- Video Knowledge Feed Metadata ---
export async function getVideoKnowledgeMeta(): Promise<VideoKnowledgeMetaRecord | null> {
  const db = await getDiscoverDb();
  return (await db.get('video_knowledge_meta', 'feed')) ?? null;
}

export async function saveVideoKnowledgeMeta(meta: VideoKnowledgeMetaRecord): Promise<void> {
  const db = await getDiscoverDb();
  await db.put('video_knowledge_meta', meta);
}

// --- Official Audio Lookup 30d Cache ---
export async function getOfficialAudioLookup(
  videoId: string,
  now = Date.now(),
): Promise<OfficialAudioLookupResult | null> {
  try {
    const db = await getDiscoverDb();
    const record = await db.get('official_audio_lookups', videoId);
    if (!record) return null;
    if (record.expiresAt <= now) {
      await db.delete('official_audio_lookups', videoId);
      return null;
    }
    return record.result;
  } catch {
    return null;
  }
}

export async function saveOfficialAudioLookup(
  videoId: string,
  result: OfficialAudioLookupResult,
  ttlMs = OFFICIAL_AUDIO_LOOKUP_TTL_MS,
  now = Date.now(),
): Promise<void> {
  const db = await getDiscoverDb();
  await db.put('official_audio_lookups', {
    videoId,
    result: { ...result, lookedUpAt: now },
    fetchedAt: now,
    expiresAt: now + ttlMs,
  });
}

// --- User Affinity Profile (Local Personalized Re-Ranking) ---
export async function getUserAffinityProfile(): Promise<UserAffinityProfile> {
  const db = await getDiscoverDb();
  const existing = await db.get('user_affinity', 'profile');
  if (existing) return existing;
  return {
    id: 'profile',
    topicWeights: {},
    channelWeights: {},
    offlinePreference: 0,
    updatedAt: 0,
  };
}

export async function saveUserAffinityProfile(profile: UserAffinityProfile): Promise<void> {
  const db = await getDiscoverDb();
  await db.put('user_affinity', profile);
}

// --- Watch Later / Continue Learning Queue ---
export async function listWatchLater(): Promise<WatchLaterRecord[]> {
  const db = await getDiscoverDb();
  const list = await db.getAll('watch_later');
  return list.sort((a, b) => b.addedAt - a.addedAt);
}

export async function toggleWatchLater(video: VideoKnowledgeItem): Promise<boolean> {
  const db = await getDiscoverDb();
  const existing = await db.get('watch_later', video.videoId);
  if (existing) {
    await db.delete('watch_later', video.videoId);
    return false;
  }
  await db.put('watch_later', { ...video, watchLater: true, addedAt: Date.now() });
  return true;
}
