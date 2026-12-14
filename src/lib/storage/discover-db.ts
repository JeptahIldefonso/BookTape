import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { DiscoverCatalogItem, DiscoverChapter, VideoEssayItem } from '../discover/types';

const DISCOVER_DB_NAME = 'booktape-discover-db';
const DISCOVER_DB_VERSION = 1;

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

export interface WatchLaterRecord extends VideoEssayItem {
  addedAt: number;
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

// --- YouTube Data API 18h IndexedDB Quota Cache ---
export const YT_SEARCH_CACHE_TTL_MS = 18 * 60 * 60 * 1000; // 18 hours (12-24h window)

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

// --- Watch Later Video Essays Queue ---
export async function listWatchLater(): Promise<WatchLaterRecord[]> {
  const db = await getDiscoverDb();
  const list = await db.getAll('watch_later');
  return list.sort((a, b) => b.addedAt - a.addedAt);
}

export async function toggleWatchLater(video: VideoEssayItem): Promise<boolean> {
  const db = await getDiscoverDb();
  const existing = await db.get('watch_later', video.videoId);
  if (existing) {
    await db.delete('watch_later', video.videoId);
    return false;
  }
  await db.put('watch_later', { ...video, addedAt: Date.now() });
  return true;
}
