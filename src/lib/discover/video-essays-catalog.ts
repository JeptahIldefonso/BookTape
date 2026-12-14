import {
  assertHttpsUrl,
  getDiscoverProxyBaseUrl,
  hasNativeHttpBridge,
  remoteFetchText,
  sanitizePlainText,
} from './remote-fetch';
import type { VideoChannelFeed, VideoEssayItem } from './types';

export const VIDEO_CHANNELS_STORAGE_KEY = 'booktape:discover:video-channels:v1';

export const DEFAULT_VIDEO_CHANNELS: ReadonlyArray<VideoChannelFeed> = [
  {
    id: 'yt-UCX6b17PVsYBQ0ip5gyeme-Q',
    title: 'CrashCourse',
    channelId: 'UCX6b17PVsYBQ0ip5gyeme-Q',
    feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCX6b17PVsYBQ0ip5gyeme-Q',
  },
  {
    id: 'yt-UCsooa4yRKGN_zEE8iknghZA',
    title: 'TED-Ed',
    channelId: 'UCsooa4yRKGN_zEE8iknghZA',
    feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCsooa4yRKGN_zEE8iknghZA',
  },
  {
    id: 'yt-UC7IcJI8PUf5Z3zKxnZvTBog',
    title: 'The School of Life',
    channelId: 'UC7IcJI8PUf5Z3zKxnZvTBog',
    feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC7IcJI8PUf5Z3zKxnZvTBog',
  },
];

// Official public CrashCourse Literature & Philosophy YouTube embed fallback for browser CORS environments
export const STARTER_WEB_VIDEO_ESSAYS: ReadonlyArray<VideoEssayItem> = [
  {
    id: 'yt-vid-1A_CAkYt3GY',
    videoId: '1A_CAkYt3GY',
    title: 'What is Philosophy?: Crash Course Philosophy #1',
    channelTitle: 'CrashCourse',
    publishedAt: '2016-02-08',
    description: 'Introduction to philosophical inquiry, logic, and how great thinkers examine meaning.',
    thumbnailUrl: 'https://i.ytimg.com/vi/1A_CAkYt3GY/hqdefault.jpg',
    embedUrl: 'https://www.youtube-nocookie.com/embed/1A_CAkYt3GY?autoplay=1&rel=0&enablejsapi=1',
  },
  {
    id: 'yt-vid-MS4jk5kavy4',
    videoId: 'MS4jk5kavy4',
    title: "The Odyssey: Crash Course Literature #201",
    channelTitle: 'CrashCourse',
    publishedAt: '2014-02-27',
    description: "Exploration of Homer's Odyssey, storytelling traditions, heroism, and epic poetry.",
    thumbnailUrl: 'https://i.ytimg.com/vi/MS4jk5kavy4/hqdefault.jpg',
    embedUrl: 'https://www.youtube-nocookie.com/embed/MS4jk5kavy4?autoplay=1&rel=0&enablejsapi=1',
  },
  {
    id: 'yt-vid-SyyrwoCec1k',
    videoId: 'SyyrwoCec1k',
    title: 'Frankenstein Part 1: Crash Course Literature #205',
    channelTitle: 'CrashCourse',
    publishedAt: '2014-03-27',
    description: "Mary Shelley's Gothic masterpiece, ambition, isolation, and creation themes.",
    thumbnailUrl: 'https://i.ytimg.com/vi/SyyrwoCec1k/hqdefault.jpg',
    embedUrl: 'https://www.youtube-nocookie.com/embed/SyyrwoCec1k?autoplay=1&rel=0&enablejsapi=1',
  },
  {
    id: 'yt-vid-hRDjmyEvmBI',
    videoId: 'hRDjmyEvmBI',
    title: 'Frankenstein Part 2: Crash Course Literature #206',
    channelTitle: 'CrashCourse',
    publishedAt: '2014-04-03',
    description: 'Sympathy, narrative framing, and tragic consequences in Frankenstein.',
    thumbnailUrl: 'https://i.ytimg.com/vi/hRDjmyEvmBI/hqdefault.jpg',
    embedUrl: 'https://www.youtube-nocookie.com/embed/hRDjmyEvmBI?autoplay=1&rel=0&enablejsapi=1',
  },
];

const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const YOUTUBE_CHANNEL_ID_RE = /^UC[a-zA-Z0-9_-]{20,30}$/;

export function buildOfficialYouTubeEmbedUrl(videoId: string): string {
  if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) {
    throw new Error('Invalid YouTube video ID.');
  }
  return `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&enablejsapi=1`;
}

export function loadSavedVideoChannels(): VideoChannelFeed[] {
  if (typeof window === 'undefined') return [...DEFAULT_VIDEO_CHANNELS];
  try {
    const raw = window.localStorage.getItem(VIDEO_CHANNELS_STORAGE_KEY);
    if (!raw) return [...DEFAULT_VIDEO_CHANNELS];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...DEFAULT_VIDEO_CHANNELS];
    const valid = parsed.filter(
      (c): c is VideoChannelFeed =>
        Boolean(
          c &&
            typeof c === 'object' &&
            typeof (c as VideoChannelFeed).id === 'string' &&
            typeof (c as VideoChannelFeed).title === 'string' &&
            typeof (c as VideoChannelFeed).feedUrl === 'string',
        ),
    );
    return valid;
  } catch {
    return [...DEFAULT_VIDEO_CHANNELS];
  }
}

export function saveVideoChannels(channels: ReadonlyArray<VideoChannelFeed>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VIDEO_CHANNELS_STORAGE_KEY, JSON.stringify(channels));
  } catch {
    // Ignore storage quota errors
  }
}

export function normalizeChannelFeedInput(
  rawInput: string,
  customTitle?: string,
): VideoChannelFeed {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Enter a YouTube channel ID or RSS feed URL.');
  }

  if (YOUTUBE_CHANNEL_ID_RE.test(trimmed)) {
    return {
      id: `yt-${trimmed}`,
      channelId: trimmed,
      title: customTitle?.trim() || trimmed,
      feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${trimmed}`,
    };
  }

  const safeUrl = assertHttpsUrl(trimmed);
  const parsed = new URL(safeUrl);
  const host = parsed.hostname.toLowerCase();

  if (host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com') {
    const paramChannel = parsed.searchParams.get('channel_id')?.trim();
    if (paramChannel && YOUTUBE_CHANNEL_ID_RE.test(paramChannel)) {
      return {
        id: `yt-${paramChannel}`,
        channelId: paramChannel,
        title: customTitle?.trim() || paramChannel,
        feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${paramChannel}`,
      };
    }

    const channelPathMatch = parsed.pathname.match(/\/channel\/(UC[a-zA-Z0-9_-]{20,30})/);
    if (channelPathMatch?.[1]) {
      const chId = channelPathMatch[1];
      return {
        id: `yt-${chId}`,
        channelId: chId,
        title: customTitle?.trim() || chId,
        feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${chId}`,
      };
    }
  }

  return {
    id: `rss-${encodeURIComponent(safeUrl)}`,
    title: customTitle?.trim() || parsed.hostname,
    feedUrl: safeUrl,
  };
}

function extractTagText(parent: Element, localNames: string[]): string {
  for (const name of localNames) {
    const direct = parent.getElementsByTagName(name)[0];
    if (direct?.textContent?.trim()) return direct.textContent.trim();
    const shortName = name.includes(':') ? name.split(':')[1] : name;
    if (shortName) {
      const ns = parent.getElementsByTagNameNS('*', shortName)[0];
      if (ns?.textContent?.trim()) return ns.textContent.trim();
    }
  }
  return '';
}

export function parseYouTubeAtomFeed(
  xmlText: string,
  fallbackChannelTitle: string,
): VideoEssayItem[] {
  if (typeof DOMParser === 'undefined') return [];

  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Unable to parse YouTube RSS XML feed.');
  }

  const feedTitle =
    sanitizePlainText(doc.querySelector('feed > title')?.textContent) || fallbackChannelTitle;
  const entries = Array.from(doc.getElementsByTagName('entry')).slice(0, 10);
  const videos: VideoEssayItem[] = [];

  for (const entry of entries) {
    const rawVideoId = extractTagText(entry, ['yt:videoId', 'videoId']);
    let videoId = rawVideoId.trim();

    if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) {
      const linkHref = entry.getElementsByTagName('link')[0]?.getAttribute('href') ?? '';
      const vMatch = linkHref.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
      if (vMatch?.[1]) videoId = vMatch[1];
    }

    if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) continue;

    const title = sanitizePlainText(extractTagText(entry, ['title'])) || 'Video Essay';
    const authorName = sanitizePlainText(
      entry.getElementsByTagName('author')[0]?.getElementsByTagName('name')[0]?.textContent,
    );
    const published = extractTagText(entry, ['published']).slice(0, 10);
    const description = sanitizePlainText(
      extractTagText(entry, ['media:description', 'description', 'summary']),
    );
    const thumbRaw =
      entry.getElementsByTagName('media:thumbnail')[0]?.getAttribute('url') ??
      entry.getElementsByTagNameNS('*', 'thumbnail')[0]?.getAttribute('url');

    let safeThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    if (thumbRaw) {
      try {
        safeThumb = assertHttpsUrl(thumbRaw);
      } catch {
        // Keep clean HTTPS ytimg fallback
      }
    }

    videos.push({
      id: `yt-vid-${videoId}`,
      videoId,
      title,
      channelTitle: authorName || feedTitle,
      publishedAt: published,
      description,
      thumbnailUrl: safeThumb,
      embedUrl: buildOfficialYouTubeEmbedUrl(videoId),
    });
  }

  return videos;
}

export async function loadVideoEssaysFromChannels(
  channels: ReadonlyArray<VideoChannelFeed>,
  options: {
    fetchTextFn?: typeof remoteFetchText;
    signal?: AbortSignal;
  } = {},
): Promise<{
  items: VideoEssayItem[];
  usedCuratedFallback: boolean;
}> {
  const canFetchYouTubeFeeds =
    Boolean(options.fetchTextFn) || hasNativeHttpBridge() || Boolean(getDiscoverProxyBaseUrl());

  if (!canFetchYouTubeFeeds) {
    // Keep plain web browsers CORS-clean with curated starter YouTube embeds
    return {
      items: [...STARTER_WEB_VIDEO_ESSAYS],
      usedCuratedFallback: true,
    };
  }

  const fetchText = options.fetchTextFn ?? remoteFetchText;
  const settled = await Promise.allSettled(
    channels.map(async (channel) => {
      const xml = await fetchText(channel.feedUrl, {
        ttlMs: 30 * 60 * 1000,
        signal: options.signal,
      });
      return parseYouTubeAtomFeed(xml, channel.title);
    }),
  );

  const combined = settled
    .filter((r): r is PromiseFulfilledResult<VideoEssayItem[]> => r.status === 'fulfilled')
    .flatMap((r) => r.value);

  const uniqueById = new Map<string, VideoEssayItem>();
  for (const item of combined) {
    if (!uniqueById.has(item.videoId)) {
      uniqueById.set(item.videoId, item);
    }
  }

  const sorted = Array.from(uniqueById.values()).sort((a, b) =>
    b.publishedAt.localeCompare(a.publishedAt),
  );

  if (sorted.length === 0) {
    return {
      items: [...STARTER_WEB_VIDEO_ESSAYS],
      usedCuratedFallback: true,
    };
  }

  return {
    items: sorted,
    usedCuratedFallback: false,
  };
}
