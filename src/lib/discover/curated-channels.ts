import type { FollowedChannelRecord } from '../storage/discover-db';

export type VideoDiscoveryPresetId =
  | 'followed'
  | 'philosophy_mindset'
  | 'infographics_science'
  | 'documentary_deep_dives'
  | 'inspiration_books'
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
    queries: ['philosophy video essay', 'stoicism psychology essay'],
  },
  {
    id: 'infographics_science',
    label: 'Infographics & Science',
    queries: ['infographics explained documentary', 'science animation essay'],
  },
  {
    id: 'documentary_deep_dives',
    label: 'Documentary & Deep Dives',
    queries: ['mini documentary audio essay', 'history breakdown'],
  },
  {
    id: 'inspiration_books',
    label: 'Inspiration & Book Ideas',
    queries: ['self improvement video essay', 'book summary philosophy'],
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
 * Starter seed of audio-friendly essay, philosophy, science, and documentary channels.
 * Never limits discovery — search.list and "More Like This" explore across all of YouTube.
 */
export const CURATED_ESSAY_CHANNELS: ReadonlyArray<SeedChannelSpec> = [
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
    id: 'seed-modern-ideas',
    title: 'Modern Ideas',
    handle: '@modernideastv',
    searchHint: 'Modern Ideas video essay',
  },
  {
    id: 'seed-verse-creates',
    title: 'Verse Creates',
    handle: '@versecreates',
    searchHint: 'Verse Creates video essay',
  },
  {
    id: 'seed-final-somow',
    title: 'Final Somow',
    handle: '@finalsomow',
    searchHint: 'Final Somow video essay',
  },
  {
    id: 'seed-ziggy',
    title: 'Ziggy',
    searchHint: 'Ziggy philosophy video essay',
  },
];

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

// Optional WebSub push-notification registration hook for external backend integration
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
