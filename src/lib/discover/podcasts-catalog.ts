import { parsePlaytimeSeconds } from './audiobooks-catalog';
import {
  assertHttpsUrl,
  remoteFetchJson,
  remoteFetchText,
  sanitizePlainText,
} from './remote-fetch';
import type {
  CatalogProvider,
  DiscoverCatalogItem,
  DiscoverChapter,
  DiscoverSortOrder,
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

const PODCAST_SEARCH_CACHE_TTL_MS = 15 * 60 * 1000;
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

  async search(params: {
    query: string;
    sort: DiscoverSortOrder;
    page?: number;
    signal?: AbortSignal;
  }): Promise<DiscoverCatalogItem[]> {
    const term = params.query.trim() || 'podcast stories books';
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

    return sortCatalogItems(mapped, params.sort);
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
