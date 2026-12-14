import {
  listFollowedChannels,
  readYtCache,
  removeFollowedChannelRecord,
  saveFollowedChannel,
  saveFollowedChannelsBulk,
  writeYtCache,
  YT_SEARCH_CACHE_TTL_MS,
  type FollowedChannelRecord,
} from '../storage/discover-db';
import {
  channelIdToRssUrl,
  channelIdToUploadsPlaylistId,
  CURATED_KNOWLEDGE_CHANNELS,
  isLikelyYouTubeShort,
  notifyWebSubFollowed,
  notifyWebSubUnfollowed,
  toFollowedChannelRecord,
  VIDEO_DISCOVERY_PRESETS,
  type VideoDiscoveryPresetId,
} from './curated-channels';
import {
  assertHttpsUrl,
  getDiscoverProxyBaseUrl,
  hasNativeHttpBridge,
  remoteFetchJson,
  remoteFetchText,
  sanitizePlainText,
} from './remote-fetch';
import type { VideoKnowledgeItem } from './types';
import {
  buildOfficialYouTubeEmbedUrl,
  inferTopicsAndKind,
  parseYouTubeAtomFeed,
  STARTER_WEB_VIDEO_KNOWLEDGE,
} from './video-knowledge-catalog';

const YT_API_KEY_STORAGE = 'booktape:yt:api-key';
const CHANNELS_SEEDED_KEY = 'booktape:discover:channels-seeded:v2';
const YT_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const YT_CHANNEL_ID_RE = /^UC[a-zA-Z0-9_-]{20,30}$/;
const CHANNEL_UPLOADS_TTL_MS = 60 * 60 * 1000; // 1h uploads cache

interface YouTubeChannelsListResponse {
  items?: Array<{
    id?: string;
    snippet?: { title?: string };
    contentDetails?: { relatedPlaylists?: { uploads?: string } };
  }>;
}

interface YouTubePlaylistItemsResponse {
  items?: Array<{
    snippet?: {
      title?: string;
      description?: string;
      channelId?: string;
      channelTitle?: string;
      publishedAt?: string;
      resourceId?: { videoId?: string };
      thumbnails?: {
        high?: { url?: string };
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
  }>;
}

interface YouTubeSearchListResponse {
  nextPageToken?: string;
  items?: Array<{
    id?: { videoId?: string };
    snippet?: {
      title?: string;
      description?: string;
      channelId?: string;
      channelTitle?: string;
      publishedAt?: string;
      thumbnails?: {
        high?: { url?: string };
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
  }>;
}

interface YouTubeVideosListResponse {
  items?: Array<{
    id?: string;
    snippet?: {
      title?: string;
      description?: string;
      channelId?: string;
      channelTitle?: string;
      publishedAt?: string;
      tags?: string[];
    };
    contentDetails?: {
      duration?: string;
    };
    statistics?: {
      viewCount?: string;
      likeCount?: string;
    };
    status?: {
      embeddable?: boolean;
    };
    topicDetails?: {
      topicCategories?: string[];
    };
  }>;
}

export interface YouTubeDiscoverySearchResult {
  items: VideoKnowledgeItem[];
  nextPageToken: string | null;
  usedKeylessFallback: boolean;
}

const inFlightYtJson = new Map<string, Promise<unknown>>();

export function getSavedYouTubeApiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(YT_API_KEY_STORAGE)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function saveYouTubeApiKey(rawKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = rawKey.trim();
    if (!trimmed) {
      window.localStorage.removeItem(YT_API_KEY_STORAGE);
    } else {
      window.localStorage.setItem(YT_API_KEY_STORAGE, trimmed);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getYouTubeProxyUrl(): string | null {
  const env = import.meta.env as Record<string, string | boolean | undefined>;
  const raw = env['VITE_YT_PROXY_URL'];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  return trimmed.startsWith('https://') ? trimmed : null;
}

export function hasYouTubeApiAccess(explicitKey?: string): boolean {
  const key = (explicitKey ?? getSavedYouTubeApiKey()).trim();
  return Boolean(key || getYouTubeProxyUrl());
}

async function cachedYouTubeApiGet<T>(
  endpointPath: string,
  params: Record<string, string>,
  options: {
    ttlMs?: number;
    apiKey?: string;
    fetchJsonFn?: typeof remoteFetchJson;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const apiKey = (options.apiKey ?? getSavedYouTubeApiKey()).trim();
  const proxyBase = getYouTubeProxyUrl();
  if (!apiKey && !proxyBase) {
    throw new Error('YouTube Data API key or VITE_YT_PROXY_URL is not configured.');
  }

  const cacheParams = Object.entries(params)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const cacheKey = `${endpointPath}?${cacheParams}`;
  const ttlMs = options.ttlMs ?? YT_SEARCH_CACHE_TTL_MS;

  const cached = await readYtCache<T>(cacheKey);
  if (cached !== null) {
    return cached;
  }

  const existing = inFlightYtJson.get(cacheKey);
  if (existing && !options.signal) {
    return existing as Promise<T>;
  }

  const url = proxyBase
    ? new URL(`${proxyBase}/${endpointPath.replace(/^\/+/, '')}`)
    : new URL(`https://www.googleapis.com/youtube/v3/${endpointPath.replace(/^\/+/, '')}`);

  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  if (apiKey && !proxyBase) {
    url.searchParams.set('key', apiKey);
  }

  const fetchJson = options.fetchJsonFn ?? remoteFetchJson;
  const promise = fetchJson<T>(url.toString(), {
    skipCache: true,
    signal: options.signal,
  }).then(async (data) => {
    await writeYtCache(cacheKey, data, ttlMs);
    return data;
  });

  if (!options.signal) {
    inFlightYtJson.set(cacheKey, promise);
    try {
      return await promise;
    } finally {
      inFlightYtJson.delete(cacheKey);
    }
  }
  return promise;
}

export function parseIsoDurationSec(iso: string | undefined): number | undefined {
  if (!iso) return undefined;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return undefined;
  const hours = Number.parseInt(match[1] ?? '0', 10) || 0;
  const mins = Number.parseInt(match[2] ?? '0', 10) || 0;
  const secs = Number.parseInt(match[3] ?? '0', 10) || 0;
  const total = hours * 3600 + mins * 60 + secs;
  return total > 0 ? total : undefined;
}

function mapSnippetToVideoItem(params: {
  videoId?: string;
  title?: string;
  description?: string;
  channelId?: string;
  channelTitle?: string;
  publishedAt?: string;
  thumbUrl?: string;
  durationSec?: number;
  viewCount?: number;
  likeCount?: number;
  embeddable?: boolean;
  source?: VideoKnowledgeItem['source'];
}): VideoKnowledgeItem | null {
  const videoId = params.videoId?.trim() ?? '';
  if (!YT_VIDEO_ID_RE.test(videoId)) return null;

  const title = sanitizePlainText(params.title) || 'Knowledge Video';
  const descriptionSnippet = sanitizePlainText(params.description);
  if (isLikelyYouTubeShort(title, descriptionSnippet)) return null;

  let thumbnailUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  if (params.thumbUrl) {
    try {
      thumbnailUrl = assertHttpsUrl(params.thumbUrl);
    } catch {
      // Keep safe ytimg fallback
    }
  }

  const channelTitle = sanitizePlainText(params.channelTitle) || 'YouTube Creator';
  const { topics, contentKind } = inferTopicsAndKind(title, descriptionSnippet, channelTitle);

  return {
    id: `yt-vid-${videoId}`,
    videoId,
    title,
    channelId: params.channelId?.trim() ?? '',
    channelTitle,
    descriptionSnippet,
    publishedAt: (params.publishedAt ?? '').slice(0, 10),
    durationSec: params.durationSec,
    thumbnailUrl,
    embedUrl: buildOfficialYouTubeEmbedUrl(videoId),
    viewCount: params.viewCount,
    likeCount: params.likeCount,
    embeddable: params.embeddable ?? true,
    topics,
    audioFriendlyScore: 70,
    shelves: [],
    source: params.source ?? 'youtube_api',
    onlineOnly: true,
    contentKind,
  };
}

export async function ensureCuratedChannelsSeeded(): Promise<FollowedChannelRecord[]> {
  const existing = await listFollowedChannels();
  let alreadySeeded = false;
  if (typeof window !== 'undefined') {
    try {
      alreadySeeded = window.localStorage.getItem(CHANNELS_SEEDED_KEY) === '1';
    } catch {
      alreadySeeded = false;
    }
  }

  if (existing.length > 0 || alreadySeeded) {
    return existing;
  }

  const now = Date.now();
  const seeds = CURATED_KNOWLEDGE_CHANNELS.map((spec, idx) =>
    toFollowedChannelRecord(spec, now + idx),
  );
  await saveFollowedChannelsBulk(seeds);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CHANNELS_SEEDED_KEY, '1');
    } catch {
      // Ignore storage write error
    }
  }
  return seeds;
}

export async function unfollowYouTubeChannel(id: string): Promise<FollowedChannelRecord[]> {
  const all = await listFollowedChannels();
  const target = all.find((c) => c.id === id);
  await removeFollowedChannelRecord(id);
  if (target) {
    await notifyWebSubUnfollowed(target);
  }
  return all.filter((c) => c.id !== id);
}

/**
 * Resolves a handle (@whoisalastair), channel URL, UC... ID, or Atom RSS URL cleanly.
 * Resolves @handle once via `channels.list?forHandle=` (1 unit) when API access is configured.
 */
export async function resolveAndFollowYouTubeChannel(
  rawInput: string,
  options: {
    customTitle?: string;
    apiKey?: string;
    fetchJsonFn?: typeof remoteFetchJson;
  } = {},
): Promise<FollowedChannelRecord> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Enter a YouTube @handle, channel URL, or UC channel ID.');
  }

  let channelId: string | undefined;
  let handle: string | undefined;
  let explicitRssUrl: string | undefined;

  if (YT_CHANNEL_ID_RE.test(trimmed)) {
    channelId = trimmed;
  } else if (trimmed.startsWith('@')) {
    handle = trimmed;
  } else if (trimmed.startsWith('https://')) {
    const safe = assertHttpsUrl(trimmed);
    const parsed = new URL(safe);
    const paramId = parsed.searchParams.get('channel_id')?.trim();
    if (paramId && YT_CHANNEL_ID_RE.test(paramId)) {
      channelId = paramId;
    } else {
      const pathChannel = parsed.pathname.match(/\/channel\/(UC[a-zA-Z0-9_-]{20,30})/);
      const pathHandle = parsed.pathname.match(/\/(@[a-zA-Z0-9._-]+)/);
      if (pathChannel?.[1]) {
        channelId = pathChannel[1];
      } else if (pathHandle?.[1]) {
        handle = pathHandle[1];
      } else if (parsed.pathname.endsWith('.xml') || parsed.pathname.includes('feeds/videos.xml')) {
        explicitRssUrl = safe;
      }
    }
  } else {
    assertHttpsUrl(trimmed); // Throws consistent INVALID_URL error for http:// or bad syntax
  }

  let title = options.customTitle?.trim() || handle || channelId || 'Followed Channel';
  let uploadsPlaylistId = channelId ? channelIdToUploadsPlaylistId(channelId) : undefined;

  if (handle && !channelId && hasYouTubeApiAccess(options.apiKey)) {
    const cleanHandle = handle.startsWith('@') ? handle : `@${handle}`;
    const res = await cachedYouTubeApiGet<YouTubeChannelsListResponse>(
      'channels',
      {
        part: 'id,snippet,contentDetails',
        forHandle: cleanHandle,
      },
      {
        ttlMs: 24 * 60 * 60 * 1000,
        apiKey: options.apiKey,
        fetchJsonFn: options.fetchJsonFn,
      },
    );
    const first = res.items?.[0];
    if (first?.id && YT_CHANNEL_ID_RE.test(first.id)) {
      channelId = first.id;
      uploadsPlaylistId =
        first.contentDetails?.relatedPlaylists?.uploads ??
        channelIdToUploadsPlaylistId(first.id);
      if (!options.customTitle?.trim() && first.snippet?.title) {
        title = first.snippet.title;
      }
    }
  }

  if (!channelId && !explicitRssUrl && !handle) {
    throw new Error('Could not recognize a valid YouTube @handle, channel ID, or HTTPS RSS feed.');
  }

  const now = Date.now();
  const feedUrl = explicitRssUrl ?? (channelId ? channelIdToRssUrl(channelId) : undefined);
  const record: FollowedChannelRecord = {
    id: channelId ? `yt-${channelId}` : handle ? `yt-h-${handle.toLowerCase()}` : `rss-${encodeURIComponent(explicitRssUrl ?? trimmed)}`,
    title,
    handle,
    channelId,
    uploadsPlaylistId,
    feedUrl,
    websubTopicUrl: feedUrl,
    isSeeded: false,
    lastSyncedAt: 0,
    updatedAt: now,
  };

  await saveFollowedChannel(record);
  await notifyWebSubFollowed(record);
  return record;
}

export async function syncFollowedChannelUploads(
  channel: FollowedChannelRecord,
  options: {
    apiKey?: string;
    fetchJsonFn?: typeof remoteFetchJson;
    fetchTextFn?: typeof remoteFetchText;
    signal?: AbortSignal;
  } = {},
): Promise<{ channel: FollowedChannelRecord; items: VideoKnowledgeItem[] }> {
  let workingChannel = channel;

  // Lazy-resolve @handle once via 1-unit channels.list if API access is configured
  if (
    workingChannel.handle &&
    !workingChannel.channelId &&
    hasYouTubeApiAccess(options.apiKey)
  ) {
    try {
      const cleanHandle = workingChannel.handle.startsWith('@')
        ? workingChannel.handle
        : `@${workingChannel.handle}`;
      const res = await cachedYouTubeApiGet<YouTubeChannelsListResponse>(
        'channels',
        { part: 'id,snippet,contentDetails', forHandle: cleanHandle },
        { ttlMs: 24 * 60 * 60 * 1000, apiKey: options.apiKey, fetchJsonFn: options.fetchJsonFn, signal: options.signal },
      );
      const first = res.items?.[0];
      if (first?.id && YT_CHANNEL_ID_RE.test(first.id)) {
        const uploads =
          first.contentDetails?.relatedPlaylists?.uploads ??
          channelIdToUploadsPlaylistId(first.id);
        const feedUrl = channelIdToRssUrl(first.id);
        workingChannel = {
          ...workingChannel,
          channelId: first.id,
          uploadsPlaylistId: uploads,
          feedUrl: workingChannel.feedUrl ?? feedUrl,
          websubTopicUrl: feedUrl,
          title: workingChannel.title || first.snippet?.title || cleanHandle,
          updatedAt: Date.now(),
        };
        await saveFollowedChannel(workingChannel);
      }
    } catch {
      // Keep original channel and fallback cleanly
    }
  }

  // Primary API sync: playlistItems.list (1 quota unit per call!)
  const uploadsId =
    workingChannel.uploadsPlaylistId ??
    (workingChannel.channelId ? channelIdToUploadsPlaylistId(workingChannel.channelId) : undefined);

  if (uploadsId && hasYouTubeApiAccess(options.apiKey)) {
    try {
      const res = await cachedYouTubeApiGet<YouTubePlaylistItemsResponse>(
        'playlistItems',
        {
          part: 'snippet,contentDetails',
          playlistId: uploadsId,
          maxResults: '8',
        },
        {
          ttlMs: CHANNEL_UPLOADS_TTL_MS,
          apiKey: options.apiKey,
          fetchJsonFn: options.fetchJsonFn,
          signal: options.signal,
        },
      );
      const mapped = (res.items ?? [])
        .map((it) =>
          mapSnippetToVideoItem({
            videoId: it.snippet?.resourceId?.videoId,
            title: it.snippet?.title,
            description: it.snippet?.description,
            channelId: it.snippet?.channelId || workingChannel.channelId,
            channelTitle: it.snippet?.channelTitle || workingChannel.title,
            publishedAt: it.snippet?.publishedAt,
            thumbUrl:
              it.snippet?.thumbnails?.high?.url ??
              it.snippet?.thumbnails?.medium?.url ??
              it.snippet?.thumbnails?.default?.url,
            source: 'youtube_api',
          }),
        )
        .filter((v): v is VideoKnowledgeItem => Boolean(v));

      const updated: FollowedChannelRecord = {
        ...workingChannel,
        lastSyncedAt: Date.now(),
      };
      await saveFollowedChannel(updated);
      return { channel: updated, items: mapped };
    } catch (err) {
      if (options.signal?.aborted) throw err;
      // Fall through cleanly to keyless Atom RSS fallback below
    }
  }

  // Secondary Keyless Fallback: official YouTube Atom RSS XML (`videos.xml?channel_id=...`)
  const rssUrl =
    workingChannel.feedUrl ??
    (workingChannel.channelId ? channelIdToRssUrl(workingChannel.channelId) : undefined);
  const canFetchXml =
    Boolean(options.fetchTextFn) || hasNativeHttpBridge() || Boolean(getDiscoverProxyBaseUrl());

  if (rssUrl && canFetchXml) {
    try {
      const fetchText = options.fetchTextFn ?? remoteFetchText;
      const xml = await fetchText(rssUrl, {
        ttlMs: CHANNEL_UPLOADS_TTL_MS,
        signal: options.signal,
      });
      const items = parseYouTubeAtomFeed(
        xml,
        workingChannel.title,
        workingChannel.channelId ?? '',
      ).filter((v) => !isLikelyYouTubeShort(v.title, v.descriptionSnippet));
      const updated: FollowedChannelRecord = {
        ...workingChannel,
        lastSyncedAt: Date.now(),
      };
      await saveFollowedChannel(updated);
      return { channel: updated, items };
    } catch {
      return { channel: workingChannel, items: [] };
    }
  }

  return { channel: workingChannel, items: [] };
}

export async function syncAllFollowedChannels(
  channels: ReadonlyArray<FollowedChannelRecord>,
  options: Parameters<typeof syncFollowedChannelUploads>[1] = {},
): Promise<{
  channels: FollowedChannelRecord[];
  items: VideoKnowledgeItem[];
  usedCuratedFallback: boolean;
}> {
  const settled = await Promise.allSettled(
    channels.map((ch) => syncFollowedChannelUploads(ch, options)),
  );

  const nextChannels: FollowedChannelRecord[] = [];
  const rawVideos: VideoKnowledgeItem[] = [];

  for (let i = 0; i < channels.length; i++) {
    const res = settled[i];
    const orig = channels[i];
    if (!orig) continue;
    if (res?.status === 'fulfilled') {
      nextChannels.push(res.value.channel);
      rawVideos.push(...res.value.items);
    } else {
      nextChannels.push(orig);
    }
  }

  const deduped = Array.from(new Map(rawVideos.map((v) => [v.videoId, v])).values()).sort((a, b) =>
    b.publishedAt.localeCompare(a.publishedAt),
  );

  if (deduped.length === 0) {
    return {
      channels: nextChannels,
      items: [...STARTER_WEB_VIDEO_KNOWLEDGE],
      usedCuratedFallback: true,
    };
  }

  return {
    channels: nextChannels,
    items: deduped,
    usedCuratedFallback: false,
  };
}

export async function searchAudioFriendlyVideos(params: {
  query?: string;
  presetId?: VideoDiscoveryPresetId;
  duration?: 'medium' | 'long';
  pageToken?: string;
  apiKey?: string;
  fetchJsonFn?: typeof remoteFetchJson;
  signal?: AbortSignal;
}): Promise<YouTubeDiscoverySearchResult> {
  const trimmed = (params.query ?? '').trim();
  const preset = VIDEO_DISCOVERY_PRESETS.find((p) => p.id === (params.presetId ?? 'philosophy_mindset'));
  const effectiveQuery = trimmed || preset?.queries[0] || 'philosophy lecture explained';

  if (!hasYouTubeApiAccess(params.apiKey)) {
    const lowerQ = effectiveQuery.toLowerCase();
    const filteredStarter = STARTER_WEB_VIDEO_KNOWLEDGE.filter(
      (v) =>
        !trimmed ||
        v.title.toLowerCase().includes(lowerQ) ||
        v.channelTitle.toLowerCase().includes(lowerQ) ||
        v.descriptionSnippet.toLowerCase().includes(lowerQ),
    );
    return {
      items: filteredStarter,
      nextPageToken: null,
      usedKeylessFallback: true,
    };
  }

  const apiParams: Record<string, string> = {
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    videoDuration: params.duration ?? 'medium',
    order: trimmed ? 'relevance' : 'viewCount',
    maxResults: '16',
    q: `${effectiveQuery} -shorts`,
  };
  if (params.pageToken) {
    apiParams['pageToken'] = params.pageToken;
  }

  const res = await cachedYouTubeApiGet<YouTubeSearchListResponse>('search', apiParams, {
    ttlMs: YT_SEARCH_CACHE_TTL_MS,
    apiKey: params.apiKey,
    fetchJsonFn: params.fetchJsonFn,
    signal: params.signal,
  });

  const items = (res.items ?? [])
    .map((it) =>
      mapSnippetToVideoItem({
        videoId: it.id?.videoId,
        title: it.snippet?.title,
        description: it.snippet?.description,
        channelId: it.snippet?.channelId,
        channelTitle: it.snippet?.channelTitle,
        publishedAt: it.snippet?.publishedAt,
        thumbUrl:
          it.snippet?.thumbnails?.high?.url ??
          it.snippet?.thumbnails?.medium?.url ??
          it.snippet?.thumbnails?.default?.url,
        source: 'youtube_api',
      }),
    )
    .filter((v): v is VideoKnowledgeItem => Boolean(v));

  return {
    items,
    nextPageToken: res.nextPageToken ?? null,
    usedKeylessFallback: false,
  };
}

export function buildMoreLikeThisQuery(params: {
  title: string;
  channelTitle: string;
  tags?: string[];
  topicCategories?: string[];
}): string {
  const topicWords = (params.topicCategories ?? [])
    .map((url) => url.split('/').pop()?.replaceAll('_', ' ') ?? '')
    .filter(Boolean)
    .slice(0, 2);

  const cleanTags = (params.tags ?? [])
    .filter((t) => t.length > 2 && !/shorts/i.test(t))
    .slice(0, 3);

  const titleKeywords = params.title
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3 && !/^(with|from|this|that|what|about|part|episode)$/i.test(w))
    .slice(0, 3);

  const seedTerms =
    cleanTags.length > 0
      ? cleanTags
      : topicWords.length > 0
        ? topicWords
        : titleKeywords;

  return [params.channelTitle, ...seedTerms, 'lecture explained'].join(' ').trim();
}

/**
 * Metadata-only lookup for a single YouTube video ID.
 * Uses Data API v3 videos.list if API key present; falls back cleanly to keyless YouTube oEmbed.
 */
export async function fetchYouTubeVideoMetadataOnly(
  videoId: string,
  options: {
    apiKey?: string;
    fetchJsonFn?: typeof remoteFetchJson;
    signal?: AbortSignal;
  } = {},
): Promise<{
  videoId: string;
  title: string;
  channelId: string;
  channelTitle: string;
  thumbnailUrl: string;
  durationSec?: number;
}> {
  if (!YT_VIDEO_ID_RE.test(videoId)) {
    throw new Error('Invalid 11-character YouTube video ID.');
  }

  if (hasYouTubeApiAccess(options.apiKey)) {
    try {
      const apiRes = await cachedYouTubeApiGet<YouTubeVideosListResponse>(
        'videos',
        { part: 'snippet,contentDetails', id: videoId },
        {
          ttlMs: 24 * 60 * 60 * 1000,
          apiKey: options.apiKey,
          fetchJsonFn: options.fetchJsonFn,
          signal: options.signal,
        },
      );
      const first = apiRes.items?.[0];
      if (first?.snippet?.title) {
        return {
          videoId,
          title: sanitizePlainText(first.snippet.title),
          channelId: first.snippet.channelId?.trim() ?? '',
          channelTitle: sanitizePlainText(first.snippet.channelTitle) || 'YouTube Creator',
          thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          durationSec: parseIsoDurationSec(first.contentDetails?.duration),
        };
      }
    } catch (err) {
      if (options.signal?.aborted) throw err;
    }
  }

  const fetchJson = options.fetchJsonFn ?? remoteFetchJson;
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
  const oembed = await fetchJson<{ title?: string; author_name?: string; thumbnail_url?: string }>(
    oembedUrl,
    { ttlMs: 24 * 60 * 60 * 1000, signal: options.signal },
  );

  let thumbnailUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  if (oembed.thumbnail_url) {
    try {
      thumbnailUrl = assertHttpsUrl(oembed.thumbnail_url);
    } catch {
      // keep safe ytimg fallback
    }
  }

  return {
    videoId,
    title: sanitizePlainText(oembed.title) || `YouTube Video (${videoId})`,
    channelId: '',
    channelTitle: sanitizePlainText(oembed.author_name) || 'YouTube Creator',
    thumbnailUrl,
  };
}

/**
 * Optional enrichment using YouTube Data API v3 `videos.list` when an API key exists.
 * Populates durationSec, viewCount, likeCount without ever blocking keyless RSS/seed operation.
 */
export async function enrichVideosWithYouTubeStats(
  items: ReadonlyArray<VideoKnowledgeItem>,
  options: {
    apiKey?: string;
    fetchJsonFn?: typeof remoteFetchJson;
    signal?: AbortSignal;
  } = {},
): Promise<VideoKnowledgeItem[]> {
  if (!hasYouTubeApiAccess(options.apiKey) || items.length === 0) {
    return [...items];
  }

  const missingIds = items
    .filter((v) => v.durationSec === undefined || v.viewCount === undefined)
    .map((v) => v.videoId)
    .slice(0, 50);

  if (missingIds.length === 0) return [...items];

  try {
    const res = await cachedYouTubeApiGet<YouTubeVideosListResponse>(
      'videos',
      { part: 'contentDetails,statistics,status', id: missingIds.join(',') },
      {
        ttlMs: 6 * 60 * 60 * 1000,
        apiKey: options.apiKey,
        fetchJsonFn: options.fetchJsonFn,
        signal: options.signal,
      },
    );
    const byId = new Map(
      (res.items ?? []).filter((it) => Boolean(it.id)).map((it) => [it.id ?? '', it]),
    );
    return items.map((item) => {
      const stats = byId.get(item.videoId);
      if (!stats) return item;
      const durationSec = parseIsoDurationSec(stats.contentDetails?.duration) ?? item.durationSec;
      const viewCount = stats.statistics?.viewCount
        ? Number.parseInt(stats.statistics.viewCount, 10)
        : item.viewCount;
      const likeCount = stats.statistics?.likeCount
        ? Number.parseInt(stats.statistics.likeCount, 10)
        : item.likeCount;
      return {
        ...item,
        durationSec,
        viewCount: Number.isFinite(viewCount) ? viewCount : item.viewCount,
        likeCount: Number.isFinite(likeCount) ? likeCount : item.likeCount,
        embeddable: stats.status?.embeddable ?? item.embeddable,
        source: 'youtube_api',
      };
    });
  } catch {
    return [...items];
  }
}

/**
 * Endless recommendation chain WITHOUT deprecated `relatedToVideoId`.
 * Uses `videos.list?part=snippet,topicDetails` (1 unit, cached 24h) + cached audio-friendly `search.list`.
 */
export async function fetchMoreLikeThisVideos(
  currentVideo: VideoKnowledgeItem,
  options: {
    apiKey?: string;
    fetchJsonFn?: typeof remoteFetchJson;
    signal?: AbortSignal;
  } = {},
): Promise<YouTubeDiscoverySearchResult> {
  if (!hasYouTubeApiAccess(options.apiKey)) {
    const others = STARTER_WEB_VIDEO_KNOWLEDGE.filter((v) => v.videoId !== currentVideo.videoId);
    return { items: others, nextPageToken: null, usedKeylessFallback: true };
  }

  let tags: string[] = [];
  let topicCategories: string[] = [];

  try {
    const details = await cachedYouTubeApiGet<YouTubeVideosListResponse>(
      'videos',
      {
        part: 'snippet,topicDetails',
        id: currentVideo.videoId,
      },
      {
        ttlMs: 24 * 60 * 60 * 1000,
        apiKey: options.apiKey,
        fetchJsonFn: options.fetchJsonFn,
        signal: options.signal,
      },
    );
    const first = details.items?.[0];
    tags = first?.snippet?.tags ?? [];
    topicCategories = first?.topicDetails?.topicCategories ?? [];
  } catch (err) {
    if (options.signal?.aborted) throw err;
  }

  const query = buildMoreLikeThisQuery({
    title: currentVideo.title,
    channelTitle: currentVideo.channelTitle,
    tags,
    topicCategories,
  });

  const searchRes = await searchAudioFriendlyVideos({
    query,
    duration: 'medium',
    apiKey: options.apiKey,
    fetchJsonFn: options.fetchJsonFn,
    signal: options.signal,
  });

  return {
    ...searchRes,
    items: searchRes.items.filter((v) => v.videoId !== currentVideo.videoId),
  };
}
