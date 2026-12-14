import type { FollowedChannelRecord } from '../storage/discover-db';

export type VideoDiscoveryPresetId =
  | 'followed'
  | 'philosophy_mindset'
  | 'science_tech'
  | 'history_literature'
  | 'book_companion'
  | 'watch_later';

export interface VideoDiscoveryPreset {
  id: VideoDiscoveryPresetId;
  label: string;
  queries: ReadonlyArray<string>;
}

export const VIDEO_DISCOVERY_PRESETS: ReadonlyArray<VideoDiscoveryPreset> = [
  {
    id: 'followed',
    label: 'Followed Channels',
    queries: [],
  },
  {
    id: 'philosophy_mindset',
    label: 'Philosophy & Mindset',
    queries: ['philosophy lecture essay', 'stoicism psychology explained'],
  },
  {
    id: 'science_tech',
    label: 'Science & Tech',
    queries: ['science documentary explained', 'physics engineering breakdown'],
  },
  {
    id: 'history_literature',
    label: 'History & Literature',
    queries: ['history documentary literature analysis', 'book summary history'],
  },
  {
    id: 'book_companion',
    label: 'Book Companions',
    queries: ['book summary philosophy analysis', 'classic literature lecture'],
  },
  {
    id: 'watch_later',
    label: 'Watch Later',
    queries: [],
  },
];

export interface SeedChannelSpec {
  id: string;
  title: string;
  handle?: string;
  channelId?: string;
  searchHint?: string;
}

/**
 * Starter seed of audio-friendly lecture, philosophy, science, history, and explainer channels.
 * Used as cold-start RSS + seed pool; never restricts global search or Official Audio Lookup.
 */
export const CURATED_KNOWLEDGE_CHANNELS: ReadonlyArray<SeedChannelSpec> = [
  {
    id: 'seed-alastair',
    title: 'Alastair',
    handle: '@whoisalastair',
    channelId: 'UCl1E5-Fm5q7VB4dKbbDyIOA',
  },
  {
    id: 'seed-kurzgesagt',
    title: 'Kurzgesagt – In a Nutshell',
    handle: '@kurzgesagt',
    channelId: 'UCsXVk37bltHxD1rDPwtNM8Q',
  },
  {
    id: 'seed-th-inspiration',
    title: 'T&H - Inspiration & Motivation',
    handle: '@tradgedyandhope',
    channelId: 'UCFyAgi9phA7ErVY_bPC1Cjg',
  },
  {
    id: 'seed-crashcourse',
    title: 'CrashCourse',
    handle: '@crashcourse',
    channelId: 'UCX6b17PVsYBQ0ip5gyeme-Q',
  },
  {
    id: 'seed-teded',
    title: 'TED-Ed',
    handle: '@TEDEd',
    channelId: 'UCsooa4yRKGN_zEE8iknghZA',
  },
  {
    id: 'seed-school-of-life',
    title: 'The School of Life',
    handle: '@theschooloflifetv',
    channelId: 'UC7IcJI8PUf5Z3zKxnZvTBog',
  },
  {
    id: 'seed-veritasium',
    title: 'Veritasium',
    handle: '@veritasium',
    channelId: 'UCHnyfMqiRRG1u-2MsSQLbXA',
  },
  {
    id: 'seed-pursuit-of-wonder',
    title: 'Pursuit of Wonder',
    handle: '@PursuitofWonder',
    channelId: 'UC-tLyAaPbRZiYrOJxAGB7dQ',
  },
  {
    id: 'seed-oversimplified',
    title: 'OverSimplified',
    handle: '@OverSimplified',
    channelId: 'UCNIuvl7V8zACPpTmmNIqP2A',
  },
  {
    id: 'seed-wendover',
    title: 'Wendover Productions',
    handle: '@Wendoverproductions',
    channelId: 'UC9RM-iSvTu1uPJb8X5yp3EQ',
  },
  {
    id: 'seed-history-matters',
    title: 'History Matters',
    handle: '@HistoryMatters',
    channelId: 'UC22BdTgxefuvUivrjesETjg',
  },
  {
    id: 'seed-philosophy-tube',
    title: 'Philosophy Tube',
    handle: '@PhilosophyTube',
    channelId: 'UC2PA-AKmVpU6NKCGtZq_rKQ',
  },
  {
    id: 'seed-wisecrack',
    title: 'Wisecrack',
    handle: '@Wisecrack',
    channelId: 'UC6-ymYjG0SU0jUWnWh9ZzEQ',
  },
  {
    id: 'seed-extra-history',
    title: 'Extra History',
    handle: '@extrahistory',
    channelId: 'UCCODtTcd5M1JavPCOr_Uydg',
  },
  {
    id: 'seed-cgp-grey',
    title: 'CGP Grey',
    handle: '@CGPGrey',
    channelId: 'UC2C_jShtL725hvbm1arSV9w',
  },
  {
    id: 'seed-3b1b',
    title: '3Blue1Brown',
    handle: '@3blue1brown',
    channelId: 'UCYO_jab_esuFRV4b17AJtAw',
  },
  {
    id: 'seed-modern-ideas',
    title: 'Modern Ideas',
    handle: '@modernideastv',
    searchHint: 'Modern Ideas documentary lecture',
  },
  {
    id: 'seed-verse-creates',
    title: 'Verse Creates',
    handle: '@versecreates',
    searchHint: 'Verse Creates philosophy analysis',
  },
  {
    id: 'seed-final-somow',
    title: 'Final Somow',
    handle: '@finalsomow',
    searchHint: 'Final Somow psychology mindset',
  },
  {
    id: 'seed-ziggy',
    title: 'Ziggy',
    searchHint: 'Ziggy philosophy mindset',
  },
];

export const CURATED_CHANNEL_AUTHORITY_IDS = new Set(
  CURATED_KNOWLEDGE_CHANNELS.map((c) => c.channelId).filter((id): id is string => Boolean(id)),
);

export function channelIdToUploadsPlaylistId(channelId: string): string | undefined {
  const trimmed = channelId.trim();
  if (/^UC[a-zA-Z0-9_-]{20,30}$/.test(trimmed)) {
    return `UU${trimmed.slice(2)}`;
  }
  return undefined;
}

export function channelIdToRssUrl(channelId: string): string | undefined {
  const trimmed = channelId.trim();
  if (/^UC[a-zA-Z0-9_-]{20,30}$/.test(trimmed)) {
    return `https://www.youtube.com/feeds/videos.xml?channel_id=${trimmed}`;
  }
  return undefined;
}

export function toFollowedChannelRecord(
  spec: SeedChannelSpec,
  now = Date.now(),
): FollowedChannelRecord {
  const uploadsPlaylistId = spec.channelId
    ? channelIdToUploadsPlaylistId(spec.channelId)
    : undefined;
  const feedUrl = spec.channelId ? channelIdToRssUrl(spec.channelId) : undefined;
  return {
    id: spec.id,
    title: spec.title,
    handle: spec.handle,
    channelId: spec.channelId,
    uploadsPlaylistId,
    feedUrl,
    searchHint: spec.searchHint,
    websubTopicUrl: feedUrl,
    isSeeded: true,
    lastSyncedAt: 0,
    updatedAt: now,
  };
}

export function isLikelyYouTubeShort(title: string, description = ''): boolean {
  const combined = `${title} ${description}`.toLowerCase();
  return /#shorts\b|\/shorts\//i.test(combined);
}

// Optional WebSub push-notification registration hook for external integration
export interface WebSubPushHook {
  subscribeChannel?: (channel: FollowedChannelRecord) => Promise<void> | void;
  unsubscribeChannel?: (channel: FollowedChannelRecord) => Promise<void> | void;
}

let activeWebSubHook: WebSubPushHook | null = null;

export function registerWebSubPushHook(hook: WebSubPushHook | null): void {
  activeWebSubHook = hook;
}

export async function notifyWebSubFollowed(channel: FollowedChannelRecord): Promise<void> {
  if (!activeWebSubHook?.subscribeChannel || !channel.websubTopicUrl) return;
  try {
    await activeWebSubHook.subscribeChannel(channel);
  } catch {
    // WebSub registration is optional; RSS/API polling still operates
  }
}

export async function notifyWebSubUnfollowed(channel: FollowedChannelRecord): Promise<void> {
  if (!activeWebSubHook?.unsubscribeChannel || !channel.websubTopicUrl) return;
  try {
    await activeWebSubHook.unsubscribeChannel(channel);
  } catch {
    // Ignore optional webhook failure
  }
}
