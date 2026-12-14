import { CURATED_CHANNEL_AUTHORITY_IDS, isLikelyYouTubeShort } from './curated-channels';
import type {
  VideoKnowledgeFilterId,
  VideoKnowledgeItem,
  VideoKnowledgeSortId,
} from './types';
import {
  getUserAffinityProfile,
  saveUserAffinityProfile,
  type UserAffinityProfile,
} from '../storage/discover-db';
import type { LibraryItem } from '../../types/media';

export const SPEECH_CENTRIC_KEYWORDS = [
  'lecture',
  'philosophy',
  'history',
  'science',
  'essay',
  'explained',
  'documentary',
  'literature',
  'psychology',
  'book',
  'summary',
  'analysis',
  'podcast',
  'theory',
  'economics',
  'physics',
  'biology',
  'stoicism',
  'ethics',
  'politics',
  'art',
] as const;

export const PENALTY_KEYWORDS = [
  'shorts',
  'trailer',
  'teaser',
  'music video',
  'gameplay',
  'reaction',
  'unboxing',
  'highlights',
  'meme',
] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

export function shouldIncludeKnowledgeVideo(item: VideoKnowledgeItem): boolean {
  if (item.embeddable === false) return false;
  if (isLikelyYouTubeShort(item.title, item.descriptionSnippet)) return false;

  const text = `${item.title} ${item.descriptionSnippet}`.toLowerCase();
  if (/\b#?shorts\b/i.test(text)) return false;

  // Duration Filter Override: ONLY apply durationSec filter when durationSec is defined
  if (typeof item.durationSec === 'number' && Number.isFinite(item.durationSec)) {
    if (item.durationSec < 120) return false; // Strip < 2m Shorts/teasers
    if (item.durationSec < 240 || item.durationSec > 7200) return false;
  }

  return true;
}

export function speechCentricKeywordScore(textInput: string): number {
  const lower = textInput.toLowerCase();
  let hits = 0;
  for (const kw of SPEECH_CENTRIC_KEYWORDS) {
    if (lower.includes(kw)) hits += 1;
  }
  let penalties = 0;
  for (const bad of PENALTY_KEYWORDS) {
    if (lower.includes(bad)) penalties += 1;
  }
  const positive = clamp01(hits / 3.5);
  return clamp01(positive - penalties * 0.25);
}

export function normalizedLogViews(viewCount: number): number {
  if (!Number.isFinite(viewCount) || viewCount <= 0) return 0;
  // log10(10^7) ~= 7 -> normalize 1k..5M range cleanly to 0..1
  return clamp01((Math.log10(viewCount + 1) - 2.5) / 4.2);
}

export function likeRatioScore(likeCount: number, viewCount: number): number {
  if (!Number.isFinite(likeCount) || !Number.isFinite(viewCount) || viewCount <= 0) return 0;
  // 4% likes/views is strong quality signal for spoken essays
  return clamp01((likeCount / viewCount) / 0.05);
}

export function durationFitScore(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  const mins = durationSec / 60;
  if (mins < 4) return clamp01((mins / 4) * 0.25);
  if (mins >= 10 && mins <= 75) return 1;
  if (mins < 10) return clamp01(0.4 + ((mins - 4) / 6) * 0.6);
  // Gently decay between 75m and 120m
  return clamp01(1 - (mins - 75) / 90);
}

export function recencyDecayScore(publishedAt: string, now = Date.now()): number {
  const parsed = Date.parse(publishedAt);
  if (!Number.isFinite(parsed)) return 0.5;
  const ageDays = Math.max(0, (now - parsed) / DAY_MS);
  // 180-day half-life + 0.35 evergreen floor so classic CrashCourse/SchoolOfLife essays stay relevant
  const halfLife = Math.pow(0.5, ageDays / 180);
  return clamp01(0.35 + 0.65 * halfLife);
}

export function channelAuthorityScore(channelId: string): number {
  if (channelId && CURATED_CHANNEL_AUTHORITY_IDS.has(channelId)) return 1;
  return 0.45;
}

export function userAffinityScore(
  item: VideoKnowledgeItem,
  profile: UserAffinityProfile | null | undefined,
): number {
  if (!profile) return 0;
  const chWeight = profile.channelWeights[item.channelId] ?? 0;
  let topicMax = 0;
  for (const topic of item.topics) {
    topicMax = Math.max(topicMax, profile.topicWeights[topic] ?? 0);
  }
  const offlineBoost =
    item.officialAudioMatch?.matched && profile.offlinePreference > 0
      ? clamp01(profile.offlinePreference / 5) * 0.25
      : 0;

  return clamp01(chWeight * 0.55 + topicMax * 0.45 + offlineBoost);
}

/**
 * Scores a VideoKnowledgeItem (0..100).
 * Keyless RSS / oEmbed items missing durationSec and/or likeCount are NEVER dropped;
 * missing weights are skipped and remaining weights re-normalize cleanly.
 */
export function scoreVideoKnowledgeItem(
  item: VideoKnowledgeItem,
  profile?: UserAffinityProfile | null,
  now = Date.now(),
): number {
  const speechScore = speechCentricKeywordScore(`${item.title} ${item.descriptionSnippet}`);
  const recencyScore = recencyDecayScore(item.publishedAt, now);
  const authorityScore = channelAuthorityScore(item.channelId);
  const affinityScore = userAffinityScore(item, profile);
  const officialBonus = item.officialAudioMatch?.matched ? 1 : 0;

  const hasFullStats =
    typeof item.durationSec === 'number' &&
    Number.isFinite(item.durationSec) &&
    typeof item.likeCount === 'number' &&
    Number.isFinite(item.likeCount) &&
    typeof item.viewCount === 'number' &&
    Number.isFinite(item.viewCount);

  if (hasFullStats) {
    const raw =
      0.30 * normalizedLogViews(item.viewCount ?? 0) +
      0.20 * likeRatioScore(item.likeCount ?? 0, item.viewCount ?? 1) +
      0.20 * durationFitScore(item.durationSec ?? 0) +
      0.15 * speechScore +
      0.10 * recencyScore +
      0.05 * authorityScore +
      0.25 * officialBonus +
      0.20 * affinityScore;
    return Math.round(clamp01(raw) * 100);
  }

  // Keyless fallback score (when durationSec and/or likeCount omitted)
  const fallbackRaw =
    0.35 * speechScore +
    0.25 * recencyScore +
    0.20 * authorityScore +
    0.20 * affinityScore +
    0.30 * officialBonus;
  return Math.round(clamp01(fallbackRaw) * 100);
}

/**
 * Enforces MMR-style diversity: maximum `maxConsecutive` videos in a row from one channel.
 */
export function applyChannelDiversity(
  sortedItems: ReadonlyArray<VideoKnowledgeItem>,
  maxConsecutive = 2,
): VideoKnowledgeItem[] {
  const limit = Math.max(1, maxConsecutive);
  const pool = [...sortedItems];
  const output: VideoKnowledgeItem[] = [];

  while (pool.length > 0) {
    let trailingChannel: string | null = null;
    if (output.length >= limit) {
      const slice = output.slice(-limit);
      const firstKey = slice[0] ? slice[0].channelId || slice[0].channelTitle : '';
      if (firstKey && slice.every((it) => (it.channelId || it.channelTitle) === firstKey)) {
        trailingChannel = firstKey;
      }
    }

    let pickIdx = 0;
    if (trailingChannel) {
      const alternateIdx = pool.findIndex(
        (candidate) => (candidate.channelId || candidate.channelTitle) !== trailingChannel,
      );
      if (alternateIdx !== -1) pickIdx = alternateIdx;
    }

    const picked = pool.splice(pickIdx, 1)[0];
    if (picked) output.push(picked);
  }

  return output;
}

export function rankVideoKnowledgePool(
  items: ReadonlyArray<VideoKnowledgeItem>,
  profile?: UserAffinityProfile | null,
  now = Date.now(),
): VideoKnowledgeItem[] {
  const filtered = items
    .filter(shouldIncludeKnowledgeVideo)
    .map((item) => ({
      ...item,
      audioFriendlyScore: scoreVideoKnowledgeItem(item, profile, now),
    }))
    .sort((a, b) => b.audioFriendlyScore - a.audioFriendlyScore);

  return applyChannelDiversity(filtered, 2);
}

export function isLongFormKnowledgeVideo(item: VideoKnowledgeItem): boolean {
  if (typeof item.durationSec === 'number') {
    return item.durationSec >= 1200;
  }
  const text = `${item.title} ${item.descriptionSnippet}`.toLowerCase();
  return (
    item.contentKind === 'Documentary' ||
    item.contentKind === 'Lecture' ||
    /\b(full|deep dive|documentary|lecture|part \d+|complete history|audiobook)\b/i.test(text)
  );
}

export function buildVideoKnowledgeShelves(
  rankedPool: ReadonlyArray<VideoKnowledgeItem>,
  options: {
    followedChannelIds?: ReadonlySet<string>;
    watchLaterIds?: ReadonlySet<string>;
    localLibraryItems?: ReadonlyArray<LibraryItem>;
  } = {},
): Record<string, VideoKnowledgeItem[]> {
  const followed = options.followedChannelIds ?? new Set<string>();
  const watchLater = options.watchLaterIds ?? new Set<string>();
  const libraryKeywords = new Set<string>();

  for (const lib of options.localLibraryItems ?? []) {
    for (const token of `${lib.title} ${lib.author}`.toLowerCase().split(/\W+/)) {
      if (token.length >= 4) libraryKeywords.add(token);
    }
  }

  const availableOffline = rankedPool.filter((v) => Boolean(v.officialAudioMatch?.matched)).slice(0, 12);
  const trending = rankedPool.slice(0, 15);
  const deepDives = rankedPool.filter(isLongFormKnowledgeVideo).slice(0, 12);
  const bookCompanions = rankedPool
    .filter(
      (v) =>
        v.topics.includes('book_companion') ||
        v.topics.includes('history_literature') ||
        /\b(book|novel|summary|literature|classic|philosophy)\b/i.test(
          `${v.title} ${v.descriptionSnippet}`,
        ),
    )
    .slice(0, 12);
  const fromFollowed =
    followed.size > 0
      ? rankedPool.filter((v) => followed.has(v.channelId)).slice(0, 12)
      : [];
  const becauseYouListened =
    libraryKeywords.size > 0
      ? rankedPool
          .filter((v) => {
            const words = `${v.title} ${v.descriptionSnippet}`.toLowerCase().split(/\W+/);
            return words.some((w) => libraryKeywords.has(w));
          })
          .slice(0, 12)
      : rankedPool.filter((v) => v.topics.includes('philosophy_mindset')).slice(0, 12);
  const watchLaterItems = rankedPool
    .filter((v) => v.watchLater || watchLater.has(v.videoId))
    .slice(0, 12);

  return {
    available_offline: availableOffline,
    trending,
    deep_dives: deepDives,
    book_companions: bookCompanions,
    from_followed: fromFollowed,
    because_you_listened: becauseYouListened,
    watch_later: watchLaterItems,
  };
}

export function filterAndSortVideoKnowledge(
  items: ReadonlyArray<VideoKnowledgeItem>,
  options: {
    filter: VideoKnowledgeFilterId;
    sort: VideoKnowledgeSortId;
    query: string;
    followedChannelIds?: ReadonlySet<string>;
    watchLaterIds?: ReadonlySet<string>;
  },
): VideoKnowledgeItem[] {
  const q = options.query.trim().toLowerCase();
  const followed = options.followedChannelIds ?? new Set<string>();
  const watchLater = options.watchLaterIds ?? new Set<string>();

  const filtered = items.filter((v) => {
    if (options.filter === 'offline_ready' && !v.officialAudioMatch?.matched) return false;
    if (options.filter === 'long_form' && !isLongFormKnowledgeVideo(v)) return false;
    if (
      (options.filter === 'philosophy_mindset' ||
        options.filter === 'science_tech' ||
        options.filter === 'history_literature') &&
      !v.topics.includes(options.filter)
    ) {
      return false;
    }
    if (options.filter === 'followed' && followed.size > 0 && !followed.has(v.channelId)) {
      return false;
    }
    if (options.filter === 'watch_later' && !(v.watchLater || watchLater.has(v.videoId))) {
      return false;
    }
    if (q) {
      const hay = `${v.title} ${v.channelTitle} ${v.descriptionSnippet}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (options.sort === 'newest') {
    return [...filtered].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  }
  if (options.sort === 'longest') {
    return [...filtered].sort((a, b) => (b.durationSec ?? 0) - (a.durationSec ?? 0));
  }
  if (options.sort === 'most_audio_friendly') {
    return [...filtered].sort((a, b) => b.audioFriendlyScore - a.audioFriendlyScore);
  }
  return filtered;
}

export async function recordVideoAffinity(event: {
  topics?: ReadonlyArray<string>;
  channelId?: string;
  offlineDownloaded?: boolean;
}): Promise<void> {
  try {
    const profile = await getUserAffinityProfile();
    const nextTopics = { ...profile.topicWeights };
    const nextChannels = { ...profile.channelWeights };

    for (const topic of event.topics ?? []) {
      nextTopics[topic] = clamp01((nextTopics[topic] ?? 0) + 0.15);
    }
    if (event.channelId) {
      nextChannels[event.channelId] = clamp01((nextChannels[event.channelId] ?? 0) + 0.2);
    }

    await saveUserAffinityProfile({
      id: 'profile',
      topicWeights: nextTopics,
      channelWeights: nextChannels,
      offlinePreference: event.offlineDownloaded
        ? profile.offlinePreference + 1
        : profile.offlinePreference,
      updatedAt: Date.now(),
    });
  } catch {
    // Non-blocking affinity logging
  }
}
