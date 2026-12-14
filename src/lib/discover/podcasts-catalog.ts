import {
  listFollowedPodcasts,
  updateFollowedPodcastRecord,
  type FollowedPodcastRecord,
} from '../storage/discover-db';
import { parsePlaytimeSeconds } from './audiobooks-catalog';
import {
  assertHttpsUrl,
  remoteFetchJson,
  remoteFetchText,
  sanitizePlainText,
} from './remote-fetch';
import type {
  CatalogPageResult,
  CatalogProvider,
  CatalogSearchParams,
  DiscoverCatalogItem,
  DiscoverChapter,
  DiscoverSortOrder,
  PodcastShelf,
} from './types';

interface ItunesPodcastResult {
  collectionId?: number;
  collectionName?: string;
  artistName?: string;
  feedUrl?: string;
  artworkUrl600?: string;
  artworkUrl100?: string;
  trackCount?: number;
  releaseDate?: string;
  primaryGenreName?: string;
}

interface ItunesSearchResponse {
  results?: ItunesPodcastResult[];
}

interface CuratedShelfSpec {
  id: PodcastShelf['id'];
  title: string;
  subtitle: string;
  searchTerm: string;
}

const CURATED_SHELF_SPECS: ReadonlyArray<CuratedShelfSpec> = [
  {
    id: 'book_summaries',
    title: 'Book Summaries',
    subtitle: 'Concise takeaways & literary breakdowns · download offline',
    searchTerm: 'book summary audiobook review',
  },
  {
    id: 'essays_philosophy',
    title: 'Essays & Philosophy',
    subtitle: 'Long-form essays, stoicism & critical thinking',
    searchTerm: 'philosophy essays ideas',
  },
  {
    id: 'top_podcasts',
    title: 'Top Podcasts',
    subtitle: 'Popular storytelling, history & deep-dive series',
    searchTerm: 'storytelling documentary history podcast',
  },
];

const PODCAST_SEARCH_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_EPISODES_PER_FEED = 50;
const titleCollator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

function safeHttps(raw: string | undefined | null): string | null {
  if (!raw) return null;
  try {
    return assertHttpsUrl(raw);
  } catch {
    return null;
  }
}

function normalizePodcastMime(rawType: string | undefined | null, url: string): {
  mimeType: string;
  hasVideo: boolean;
} {
  const lowerType = (rawType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const lowerPath = url.split('?')[0]?.toLowerCase() ?? '';

  if (lowerType === 'video/mp4' || lowerPath.endsWith('.mp4') || lowerPath.endsWith('.m4v')) {
    return { mimeType: 'video/mp4', hasVideo: true };
  }
  if (lowerType === 'video/webm' || lowerPath.endsWith('.webm')) {
    return { mimeType: 'video/webm', hasVideo: true };
  }
  if (lowerType === 'audio/mp4' || lowerType === 'audio/x-m4a' || lowerPath.endsWith('.m4a')) {
    return { mimeType: 'audio/mp4', hasVideo: false };
  }
  if (lowerType === 'audio/aac' || lowerPath.endsWith('.aac')) {
    return { mimeType: 'audio/aac', hasVideo: false };
  }
  if (lowerType === 'audio/ogg' || lowerPath.endsWith('.ogg')) {
    return { mimeType: 'audio/ogg', hasVideo: false };
  }
  return { mimeType: lowerType.startsWith('audio/') ? lowerType : 'audio/mpeg', hasVideo: false };
}

function getTagText(parent: Element, localNames: string[]): string {
  for (const name of localNames) {
    const direct = parent.getElementsByTagName(name)[0];
    if (direct?.textContent?.trim()) {
      return direct.textContent.trim();
    }
    const shortName = name.includes(':') ? name.split(':')[1] : name;
    if (shortName) {
      const wildcard = parent.getElementsByTagNameNS('*', shortName)[0];
      if (wildcard?.textContent?.trim()) {
        return wildcard.textContent.trim();
      }
    }
  }
  return '';
}

export function sortCatalogItems(
  items: DiscoverCatalogItem[],
  sort: DiscoverSortOrder,
): DiscoverCatalogItem[] {
  if (sort === 'title_asc') {
    const cleanKey = (t: string) => t.replace(/^["'“‘([]+/, '').trim();
    return [...items].sort((a, b) => titleCollator.compare(cleanKey(a.title), cleanKey(b.title)));
  }
  if (sort === 'year_asc') {
    return [...items].sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
  }
  if (sort === 'year_desc') {
    return [...items].sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  }
  return items;
}

export function parsePodcastRssFeed(
  xmlText: string,
  fallbackAuthor: string,
): {
  description: string;
  episodes: DiscoverChapter[];
} {
  if (typeof DOMParser === 'undefined') {
    return { description: '', episodes: [] };
  }

  const parser = new DOMParser();
  let doc = parser.parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    const withNamespaces = xmlText.replace(
      /<rss\b(?![^>]*xmlns:itunes)/i,
      '<rss xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:dc="http://purl.org/dc/elements/1.1/"',
    );
    doc = parser.parseFromString(withNamespaces, 'application/xml');
    if (doc.querySelector('parsererror')) {
      throw new Error('Unable to parse podcast RSS feed.');
    }
  }

  const channel = doc.querySelector('channel') ?? doc.documentElement;
  const channelDesc = sanitizePlainText(getTagText(channel, ['description', 'itunes:summary']));

  const itemEls = Array.from(channel.getElementsByTagName('item')).slice(0, MAX_EPISODES_PER_FEED);
  const episodes: DiscoverChapter[] = [];

  for (const el of itemEls) {
    const enclosure = el.getElementsByTagName('enclosure')[0];
    const rawStreamUrl = enclosure?.getAttribute('url');
    const safeStreamUrl = safeHttps(rawStreamUrl);
    if (!safeStreamUrl) continue;

    const rawType = enclosure?.getAttribute('type');
    const rawLen = Number.parseInt(enclosure?.getAttribute('length') ?? '0', 10) || 0;
    const { mimeType, hasVideo } = normalizePodcastMime(rawType, safeStreamUrl);

    const epTitle = sanitizePlainText(getTagText(el, ['title'])) || `Episode ${episodes.length + 1}`;
    const durationRaw = getTagText(el, ['itunes:duration', 'duration']);
    const hostRaw = sanitizePlainText(getTagText(el, ['itunes:author', 'dc:creator', 'author']));

    episodes.push({
      chapterNumber: episodes.length + 1,
      title: epTitle,
      durationSec: parsePlaytimeSeconds(durationRaw),
      streamUrl: safeStreamUrl,
      mimeType,
      fileSizeBytes: rawLen,
      hasVideo,
      narrator: hostRaw || fallbackAuthor || null,
    });
  }

  return { description: channelDesc, episodes };
}

export function mapItunesPodcastResult(raw: ItunesPodcastResult): DiscoverCatalogItem | null {
  const safeFeed = safeHttps(raw.feedUrl);
  const title = sanitizePlainText(raw.collectionName);
  if (!safeFeed || !title || !raw.collectionId) return null;

  const yearMatch = raw.releaseDate?.match(/^(\d{4})/);
  const year = yearMatch?.[1] ? Number.parseInt(yearMatch[1], 10) : null;
  const coverUrl = safeHttps(raw.artworkUrl600) ?? safeHttps(raw.artworkUrl100);

  return {
    id: `podcast-${raw.collectionId}`,
    provider: 'podcast',
    mode: 'podcasts',
    title,
    author: sanitizePlainText(raw.artistName) || 'Podcast Creator',
    narrator: null,
    year: year && Number.isFinite(year) ? year : null,
    description: sanitizePlainText(raw.primaryGenreName),
    coverUrl,
    totalDurationSec: 0,
    chapterCount: raw.trackCount ?? 0,
    feedUrl: safeFeed,
    archiveIdentifier: null,
    fingerprintHint: `discover:podcast:${raw.collectionId}`,
    chapters: [],
  };
}

export async function loadCuratedPodcastShelves(
  options: {
    fetchJsonFn?: typeof remoteFetchJson;
    sort?: DiscoverSortOrder;
    signal?: AbortSignal;
  } = {},
): Promise<PodcastShelf[]> {
  const fetchJson = options.fetchJsonFn ?? remoteFetchJson;
  const sort = options.sort ?? 'popular';

  const results = await Promise.allSettled(
    CURATED_SHELF_SPECS.map(async (spec): Promise<PodcastShelf> => {
      const url = new URL('https://itunes.apple.com/search');
      url.searchParams.set('media', 'podcast');
      url.searchParams.set('limit', '12');
      url.searchParams.set('term', spec.searchTerm);

      const data = await fetchJson<ItunesSearchResponse>(url.toString(), {
        ttlMs: PODCAST_SEARCH_CACHE_TTL_MS,
        signal: options.signal,
      });

      const items = (data.results ?? [])
        .map(mapItunesPodcastResult)
        .filter((item): item is DiscoverCatalogItem => Boolean(item));

      return {
        id: spec.id,
        title: spec.title,
        subtitle: spec.subtitle,
        items: sortCatalogItems(items, sort),
      };
    }),
  );

  return results
    .filter((r): r is PromiseFulfilledResult<PodcastShelf> => r.status === 'fulfilled')
    .map((r) => r.value)
    .filter((shelf) => shelf.items.length > 0);
}

export class PodcastCatalogProvider implements CatalogProvider {
  readonly id = 'podcast' as const;
  private readonly fetchJsonFn: typeof remoteFetchJson;
  private readonly fetchTextFn: typeof remoteFetchText;

  constructor(
    deps: {
      fetchJsonFn?: typeof remoteFetchJson;
      fetchTextFn?: typeof remoteFetchText;
    } = {},
  ) {
    this.fetchJsonFn = deps.fetchJsonFn ?? remoteFetchJson;
    this.fetchTextFn = deps.fetchTextFn ?? remoteFetchText;
  }

  async searchPage(params: CatalogSearchParams): Promise<CatalogPageResult> {
    const term = params.query.trim() || 'audiobook podcast storytelling';
    const limit = Math.min(80, Math.max(25, (params.page ?? 1) * 25));

    const url = new URL('https://itunes.apple.com/search');
    url.searchParams.set('media', 'podcast');
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('term', term.toLowerCase());

    const data = await this.fetchJsonFn<ItunesSearchResponse>(url.toString(), {
      ttlMs: PODCAST_SEARCH_CACHE_TTL_MS,
      signal: params.signal,
    });

    const mapped = (data.results ?? [])
      .map(mapItunesPodcastResult)
      .filter((item): item is DiscoverCatalogItem => Boolean(item));

    return {
      items: sortCatalogItems(mapped, params.sort),
      hasMore: (data.results?.length ?? 0) >= limit && limit < 80,
    };
  }

  async search(params: CatalogSearchParams): Promise<DiscoverCatalogItem[]> {
    const pageResult = await this.searchPage(params);
    return pageResult.items;
  }

  async loadChapters(item: DiscoverCatalogItem, signal?: AbortSignal): Promise<DiscoverCatalogItem> {
    if (item.chapters.length > 0 || !item.feedUrl) {
      return item;
    }

    const xmlText = await this.fetchTextFn(item.feedUrl, {
      ttlMs: PODCAST_SEARCH_CACHE_TTL_MS,
      signal,
    });
    const parsed = parsePodcastRssFeed(xmlText, item.author);
    const totalDurationSec = parsed.episodes.reduce((sum, ep) => sum + ep.durationSec, 0);

    return {
      ...item,
      description: parsed.description || item.description,
      totalDurationSec: totalDurationSec || item.totalDurationSec,
      chapterCount: parsed.episodes.length || item.chapterCount,
      chapters: parsed.episodes,
    };
  }
}

export const PODCAST_AUTO_SYNC_INTERVAL_MS = 30 * 60 * 1000;

export function followedPodcastToCatalogItem(record: FollowedPodcastRecord): DiscoverCatalogItem {
  const totalDurationSec = record.latestEpisodes.reduce((sum, ep) => sum + ep.durationSec, 0);
  return {
    id: record.id,
    provider: 'podcast',
    mode: 'podcasts',
    title: record.title,
    author: record.author,
    narrator: null,
    year: null,
    description: `${record.latestEpisodes.length} latest synced episode${record.latestEpisodes.length === 1 ? '' : 's'}`,
    coverUrl: record.coverUrl,
    totalDurationSec,
    chapterCount: record.latestEpisodes.length,
    feedUrl: record.feedUrl,
    archiveIdentifier: null,
    fingerprintHint: `discover:${record.id}`,
    chapters: record.latestEpisodes,
  };
}

export async function syncFollowedPodcastsIfStale(
  options: {
    fetchTextFn?: typeof remoteFetchText;
    force?: boolean;
    signal?: AbortSignal;
    now?: number;
  } = {},
): Promise<FollowedPodcastRecord[]> {
  const records = await listFollowedPodcasts();
  if (records.length === 0) return [];
  if (!options.force && typeof navigator !== 'undefined' && navigator.onLine === false) {
    return records;
  }

  const now = options.now ?? Date.now();
  const fetchText = options.fetchTextFn ?? remoteFetchText;

  const updatedRecords = await Promise.all(
    records.map(async (record): Promise<FollowedPodcastRecord> => {
      const safeFeed = safeHttps(record.feedUrl);
      if (!safeFeed) return record;

      const isStale =
        options.force ||
        !record.lastSyncedAt ||
        now - record.lastSyncedAt >= PODCAST_AUTO_SYNC_INTERVAL_MS;
      if (!isStale) return record;

      try {
        const xmlText = await fetchText(safeFeed, {
          ttlMs: PODCAST_SEARCH_CACHE_TTL_MS,
          skipCache: Boolean(options.force),
          signal: options.signal,
        });
        const parsed = parsePodcastRssFeed(xmlText, record.author);
        const latestEpisodes = parsed.episodes.slice(0, 12);
        const prevTopUrl = record.latestEpisodes[0]?.streamUrl;
        const nextTopUrl = latestEpisodes[0]?.streamUrl;

        const nextRecord: FollowedPodcastRecord = {
          ...record,
          latestEpisodes,
          lastSyncedAt: now,
          updatedAt: prevTopUrl !== nextTopUrl ? now : record.updatedAt,
        };
        await updateFollowedPodcastRecord(nextRecord);
        return nextRecord;
      } catch {
        return record;
      }
    }),
  );

  return updatedRecords.sort((a, b) => b.updatedAt - a.updatedAt);
}
