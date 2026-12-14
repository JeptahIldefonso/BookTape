import { isLikelyYouTubeShort } from './curated-channels';
import {
  assertHttpsUrl,
  getDiscoverProxyBaseUrl,
  hasNativeHttpBridge,
  remoteFetchText,
  sanitizePlainText,
} from './remote-fetch';
import type {
  VideoChannelFeed,
  VideoKnowledgeContentKind,
  VideoKnowledgeItem,
} from './types';

export const VIDEO_CHANNELS_STORAGE_KEY = 'booktape:discover:video-channels:v1';

export const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const YOUTUBE_CHANNEL_ID_RE = /^UC[a-zA-Z0-9_-]{20,30}$/;

export function extractYouTubeVideoId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  if (YOUTUBE_VIDEO_ID_RE.test(trimmed)) return trimmed;

  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProto);
    const host = parsed.hostname.toLowerCase();

    if (host === 'youtu.be' || host === 'www.youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
      return YOUTUBE_VIDEO_ID_RE.test(seg) ? seg : null;
    }

    if (
      host === 'youtube.com' ||
      host === 'www.youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com' ||
      host === 'www.youtube-nocookie.com'
    ) {
      const vParam = parsed.searchParams.get('v')?.trim() ?? '';
      if (YOUTUBE_VIDEO_ID_RE.test(vParam)) return vParam;

      const parts = parsed.pathname.split('/').filter(Boolean);
      const second = parts[1] ?? '';
      if (
        (parts[0] === 'embed' ||
          parts[0] === 'shorts' ||
          parts[0] === 'live' ||
          parts[0] === 'v') &&
        YOUTUBE_VIDEO_ID_RE.test(second)
      ) {
        return second;
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function buildOfficialYouTubeEmbedUrl(videoId: string): string {
  if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) {
    throw new Error('Invalid YouTube video ID.');
  }
  return `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&enablejsapi=1`;
}

export function inferTopicsAndKind(
  title: string,
  descriptionSnippet = '',
  channelTitle = '',
  seedTopics: ReadonlyArray<string> = [],
): {
  topics: string[];
  contentKind: VideoKnowledgeContentKind;
} {
  const text = `${title} ${descriptionSnippet} ${channelTitle}`.toLowerCase();
  const topicSet = new Set<string>(seedTopics);

  if (
    /\b(philosophy|stoic|ethics|mindset|psychology|meaning|existential|nietzsche|kant|plato|aristotle|marcus aurelius|wisdom|consciousness|mental)\b/i.test(
      text,
    )
  ) {
    topicSet.add('philosophy_mindset');
  }

  if (
    /\b(science|physics|biology|quantum|space|cosmos|universe|neuroscience|chemistry|math|mathematics|algorithm|ai|engineering|technology|climate|evolution)\b/i.test(
      text,
    )
  ) {
    topicSet.add('science_tech');
  }

  if (
    /\b(history|ancient|empire|war|civilization|literature|novel|shakespeare|odyssey|homer|frankenstein|poetry|medieval|revolution|century|mythology)\b/i.test(
      text,
    )
  ) {
    topicSet.add('history_literature');
  }

  if (/\b(book|novel|summary|author|chapter|classic|literary|literature)\b/i.test(text)) {
    topicSet.add('book_companion');
  }

  if (topicSet.size === 0) {
    topicSet.add('philosophy_mindset');
  }

  let contentKind: VideoKnowledgeContentKind = 'Explainer';
  if (/\b(lecture|course|seminar|university)\b/i.test(text) || /crash\s*course/i.test(channelTitle)) {
    contentKind = 'Lecture';
  } else if (/\b(documentary|chronicle|history of|fall of|rise of)\b/i.test(text)) {
    contentKind = 'Documentary';
  } else if (/\b(essay|reflections|thinking|meaning|why |how we)\b/i.test(text)) {
    contentKind = 'Essay';
  }

  return {
    topics: Array.from(topicSet),
    contentKind,
  };
}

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

// Fallback starter items if seed JSON fetch is unavailable in isolated unit tests
export const STARTER_WEB_VIDEO_KNOWLEDGE: ReadonlyArray<VideoKnowledgeItem> = [
  {
    id: 'yt-vid-1A_CAkYt3GY',
    videoId: '1A_CAkYt3GY',
    title: 'What is Philosophy?: Crash Course Philosophy #1',
    channelId: 'UCX6b17PVsYBQ0ip5gyeme-Q',
    channelTitle: 'CrashCourse',
    publishedAt: '2016-02-08',
    durationSec: 634,
    descriptionSnippet:
      'Introduction to philosophical inquiry, logic, ethics, and how great thinkers examine meaning.',
    thumbnailUrl: 'https://i.ytimg.com/vi/1A_CAkYt3GY/hqdefault.jpg',
    embedUrl: buildOfficialYouTubeEmbedUrl('1A_CAkYt3GY'),
    embeddable: true,
    topics: ['philosophy_mindset', 'history_literature'],
    audioFriendlyScore: 84,
    shelves: ['trending', 'book_companions'],
    source: 'seed',
    onlineOnly: true,
    contentKind: 'Lecture',
  },
  {
    id: 'yt-vid-MS4jk5kavy4',
    videoId: 'MS4jk5kavy4',
    title: "The Odyssey: Crash Course Literature #201",
    channelId: 'UCX6b17PVsYBQ0ip5gyeme-Q',
    channelTitle: 'CrashCourse',
    publishedAt: '2014-02-27',
    durationSec: 725,
    descriptionSnippet:
      "Exploration of Homer's Odyssey, classic book structure, heroism, and epic poetry.",
    thumbnailUrl: 'https://i.ytimg.com/vi/MS4jk5kavy4/hqdefault.jpg',
    embedUrl: buildOfficialYouTubeEmbedUrl('MS4jk5kavy4'),
    embeddable: true,
    topics: ['history_literature', 'book_companion'],
    audioFriendlyScore: 82,
    shelves: ['trending', 'book_companions'],
    source: 'seed',
    onlineOnly: true,
    contentKind: 'Lecture',
  },
  {
    id: 'yt-vid-SyyrwoCec1k',
    videoId: 'SyyrwoCec1k',
    title: 'Frankenstein Part 1: Crash Course Literature #205',
    channelId: 'UCX6b17PVsYBQ0ip5gyeme-Q',
    channelTitle: 'CrashCourse',
    publishedAt: '2014-03-27',
    durationSec: 760,
    descriptionSnippet:
      "Mary Shelley's Gothic classic novel analysis, ambition, isolation, and ethics of creation.",
    thumbnailUrl: 'https://i.ytimg.com/vi/SyyrwoCec1k/hqdefault.jpg',
    embedUrl: buildOfficialYouTubeEmbedUrl('SyyrwoCec1k'),
    embeddable: true,
    topics: ['history_literature', 'book_companion'],
    audioFriendlyScore: 81,
    shelves: ['book_companions'],
    source: 'seed',
    onlineOnly: true,
    contentKind: 'Lecture',
  },
  {
    id: 'yt-vid-hRDjmyEvmBI',
    videoId: 'hRDjmyEvmBI',
    title: 'Frankenstein Part 2: Crash Course Literature #206',
    channelId: 'UCX6b17PVsYBQ0ip5gyeme-Q',
    channelTitle: 'CrashCourse',
    publishedAt: '2014-04-03',
    durationSec: 710,
    descriptionSnippet:
      'Sympathy, narrative framing, philosophy, and tragic consequences in Frankenstein.',
    thumbnailUrl: 'https://i.ytimg.com/vi/hRDjmyEvmBI/hqdefault.jpg',
    embedUrl: buildOfficialYouTubeEmbedUrl('hRDjmyEvmBI'),
    embeddable: true,
    topics: ['history_literature', 'book_companion'],
    audioFriendlyScore: 80,
    shelves: ['book_companions'],
    source: 'seed',
    onlineOnly: true,
    contentKind: 'Lecture',
  },
];

export function loadSavedVideoChannels(): VideoChannelFeed[] {
  if (typeof window === 'undefined') return [...DEFAULT_VIDEO_CHANNELS];
  try {
    const raw = window.localStorage.getItem(VIDEO_CHANNELS_STORAGE_KEY);
    if (!raw) return [...DEFAULT_VIDEO_CHANNELS];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...DEFAULT_VIDEO_CHANNELS];
    return parsed.filter(
      (c): c is VideoChannelFeed =>
        Boolean(
          c &&
            typeof c === 'object' &&
            typeof (c as VideoChannelFeed).id === 'string' &&
            typeof (c as VideoChannelFeed).title === 'string' &&
            typeof (c as VideoChannelFeed).feedUrl === 'string',
        ),
    );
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
  fallbackChannelId = '',
): VideoKnowledgeItem[] {
  if (typeof DOMParser === 'undefined') return [];

  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Unable to parse YouTube RSS XML feed.');
  }

  const feedTitle =
    sanitizePlainText(doc.querySelector('feed > title')?.textContent) || fallbackChannelTitle;
  const feedChannelId =
    extractTagText(doc.documentElement, ['yt:channelId', 'channelId']) || fallbackChannelId;
  const entries = Array.from(doc.getElementsByTagName('entry')).slice(0, 15);
  const videos: VideoKnowledgeItem[] = [];

  for (const entry of entries) {
    const rawVideoId = extractTagText(entry, ['yt:videoId', 'videoId']);
    let videoId = rawVideoId.trim();

    if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) {
      const linkHref = entry.getElementsByTagName('link')[0]?.getAttribute('href') ?? '';
      const vMatch = linkHref.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
      if (vMatch?.[1]) videoId = vMatch[1];
    }

    if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) continue;

    const title = sanitizePlainText(extractTagText(entry, ['title'])) || 'Knowledge Video';
    const authorName = sanitizePlainText(
      entry.getElementsByTagName('author')[0]?.getElementsByTagName('name')[0]?.textContent,
    );
    const channelId =
      extractTagText(entry, ['yt:channelId', 'channelId']) || feedChannelId;
    const published = extractTagText(entry, ['published']).slice(0, 10);
    const descriptionSnippet = sanitizePlainText(
      extractTagText(entry, ['media:description', 'description', 'summary']),
    );
    if (isLikelyYouTubeShort(title, descriptionSnippet)) continue;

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

    const channelTitle = authorName || feedTitle;
    const { topics, contentKind } = inferTopicsAndKind(title, descriptionSnippet, channelTitle);

    videos.push({
      id: `yt-vid-${videoId}`,
      videoId,
      title,
      channelId,
      channelTitle,
      descriptionSnippet,
      publishedAt: published,
      thumbnailUrl: safeThumb,
      embedUrl: buildOfficialYouTubeEmbedUrl(videoId),
      embeddable: true,
      topics,
      audioFriendlyScore: 70,
      shelves: [],
      source: 'rss',
      onlineOnly: true,
      contentKind,
    });
  }

  return videos;
}

export async function loadVideoKnowledgeFromChannels(
  channels: ReadonlyArray<VideoChannelFeed>,
  options: {
    fetchTextFn?: typeof remoteFetchText;
    signal?: AbortSignal;
  } = {},
): Promise<{
  items: VideoKnowledgeItem[];
  usedCuratedFallback: boolean;
}> {
  const canFetchYouTubeFeeds =
    Boolean(options.fetchTextFn) || hasNativeHttpBridge() || Boolean(getDiscoverProxyBaseUrl());

  if (!canFetchYouTubeFeeds) {
    return {
      items: [...STARTER_WEB_VIDEO_KNOWLEDGE],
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
      return parseYouTubeAtomFeed(xml, channel.title, channel.channelId ?? '');
    }),
  );

  const combined = settled
    .filter((r): r is PromiseFulfilledResult<VideoKnowledgeItem[]> => r.status === 'fulfilled')
    .flatMap((r) => r.value);

  const uniqueById = new Map<string, VideoKnowledgeItem>();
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
      items: [...STARTER_WEB_VIDEO_KNOWLEDGE],
      usedCuratedFallback: true,
    };
  }

  return {
    items: sorted,
    usedCuratedFallback: false,
  };
}
