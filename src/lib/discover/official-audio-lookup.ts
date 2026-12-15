import {
  getOfficialAudioLookup,
  saveOfficialAudioLookup,
  updateVideoKnowledgeCacheMatch,
} from '../storage/discover-db';
import { extractArchiveChaptersFromMetadata } from './audiobooks-catalog';
import { parsePodcastRssFeed } from './podcasts-catalog';
import {
  assertHttpsUrl,
  remoteFetchJson,
  remoteFetchText,
  sanitizePlainText,
} from './remote-fetch';
import type {
  DiscoverCatalogItem,
  OfficialAudioLookupResult,
  VideoKnowledgeItem,
} from './types';
import {
  buildOfficialYouTubeEmbedUrl,
  extractYouTubeVideoId,
} from './video-knowledge-catalog';
import { fetchYouTubeVideoMetadataOnly } from './youtube-api';

const PODCAST_INDEX_KEY_STORAGE = 'booktape:podcastindex:key';
const PODCAST_INDEX_SECRET_STORAGE = 'booktape:podcastindex:secret';

export const OFFICIAL_AUDIO_MIN_CONFIDENCE = 0.72;
export const OFFICIAL_AUDIO_MAX_DURATION_DIFF_RATIO = 0.35;

export interface PodcastIndexConfig {
  apiKey: string;
  apiSecret: string;
}

export function getSavedPodcastIndexConfig(): PodcastIndexConfig {
  if (typeof window === 'undefined') return { apiKey: '', apiSecret: '' };
  try {
    return {
      apiKey: window.localStorage.getItem(PODCAST_INDEX_KEY_STORAGE)?.trim() ?? '',
      apiSecret: window.localStorage.getItem(PODCAST_INDEX_SECRET_STORAGE)?.trim() ?? '',
    };
  } catch {
    return { apiKey: '', apiSecret: '' };
  }
}

export function savePodcastIndexConfig(config: PodcastIndexConfig): void {
  if (typeof window === 'undefined') return;
  try {
    const key = config.apiKey.trim();
    const secret = config.apiSecret.trim();
    if (!key || !secret) {
      window.localStorage.removeItem(PODCAST_INDEX_KEY_STORAGE);
      window.localStorage.removeItem(PODCAST_INDEX_SECRET_STORAGE);
    } else {
      window.localStorage.setItem(PODCAST_INDEX_KEY_STORAGE, key);
      window.localStorage.setItem(PODCAST_INDEX_SECRET_STORAGE, secret);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function hasPodcastIndexConfig(explicit?: PodcastIndexConfig): boolean {
  const cfg = explicit ?? getSavedPodcastIndexConfig();
  return Boolean(cfg.apiKey.trim() && cfg.apiSecret.trim());
}

export function normalizeMatchTitle(rawTitle: string): string {
  return rawTitle
    .toLowerCase()
    .replace(/\((official\s*(video|audio|hd)?|part\s*\d+|full\s*episode|4k|hd)\)/gi, ' ')
    .replace(/\[(official\s*(video|audio|hd)?|part\s*\d+|full\s*episode|4k|hd)\]/gi, ' ')
    .replace(/\b(official\s*(video|audio)|full\s*episode|part\s*\d+|hd|4k)\b/gi, ' ')
    .replace(/\s*[|–—-]\s*[^|–—-]{2,35}$/g, (tail: string, offset: number, full: string) => {
      // Strip trailing channel/series suffix only if substantial prefix remains
      return offset >= full.length * 0.45 ? ' ' : tail;
    })
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCreatorName(rawName: string): string {
  return rawName
    .toLowerCase()
    .replace(/\b(official|channel|podcast|show|tv|media)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeWords(normalized: string): Set<string> {
  return new Set(normalized.split(' ').filter((w) => w.length >= 2));
}

export function computeTextSimilarity(aRaw: string, bRaw: string, isCreator = false): number {
  const a = isCreator ? normalizeCreatorName(aRaw) : normalizeMatchTitle(aRaw);
  const b = isCreator ? normalizeCreatorName(bRaw) : normalizeMatchTitle(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 1;

  const setA = tokenizeWords(a);
  const setB = tokenizeWords(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = new Set([...setA, ...setB]).size;
  const jaccard = union > 0 ? intersection / union : 0;
  const dice = (2 * intersection) / (setA.size + setB.size);

  let containment = 0;
  if (a.includes(b) || b.includes(a)) {
    containment = Math.min(a.length, b.length) / Math.max(a.length, b.length);
  }

  return Math.max(jaccard, dice * 0.92, containment * 0.9);
}

function isValidAudioUrlAndMime(rawUrl: string | undefined | null, rawMime?: string | null): {
  valid: boolean;
  url: string;
  mimeType: string;
} {
  if (!rawUrl) return { valid: false, url: '', mimeType: '' };
  try {
    const safeUrl = assertHttpsUrl(rawUrl);
    const mime = (rawMime ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    const pathLower = safeUrl.split('?')[0]?.toLowerCase() ?? '';
    const audioMimeAllowed =
      mime === 'audio/mpeg' ||
      mime === 'audio/mp3' ||
      mime === 'audio/mp4' ||
      mime === 'audio/x-m4a' ||
      mime === 'audio/aac' ||
      mime === 'audio/ogg' ||
      (!mime && /\.(mp3|m4a|m4b|aac|ogg)$/i.test(pathLower)) ||
      (mime.startsWith('audio/') && !mime.includes('mpegurl'));

    if (!audioMimeAllowed) return { valid: false, url: '', mimeType: '' };
    return {
      valid: true,
      url: safeUrl,
      mimeType: mime || (pathLower.endsWith('.m4a') || pathLower.endsWith('.m4b') ? 'audio/mp4' : 'audio/mpeg'),
    };
  } catch {
    return { valid: false, url: '', mimeType: '' };
  }
}

interface CandidateMatchInput {
  source: 'itunes' | 'archive' | 'rss' | 'podcast_index';
  showTitle: string;
  episodeTitle: string;
  creatorName: string;
  feedUrl: string;
  enclosureUrl: string;
  mimeType?: string;
  durationSec?: number;
  coverUrl?: string | null;
}

export function scoreAudioCandidate(
  video: { title: string; channelTitle: string; durationSec?: number },
  candidate: CandidateMatchInput,
): { accepted: boolean; confidence: number } {
  const checked = isValidAudioUrlAndMime(candidate.enclosureUrl, candidate.mimeType);
  if (!checked.valid) return { accepted: false, confidence: 0 };

  const normVideo = normalizeMatchTitle(video.title);
  const normEp = normalizeMatchTitle(candidate.episodeTitle);
  const exactTitleMatch = Boolean(normVideo && normVideo === normEp);

  const titleSim = computeTextSimilarity(video.title, candidate.episodeTitle, false);
  const creatorSim = Math.max(
    computeTextSimilarity(video.channelTitle, candidate.creatorName, true),
    computeTextSimilarity(video.channelTitle, candidate.showTitle, true),
  );

  const hasBothDurations =
    typeof video.durationSec === 'number' &&
    video.durationSec > 0 &&
    typeof candidate.durationSec === 'number' &&
    candidate.durationSec > 0;

  let confidence: number;
  if (hasBothDurations) {
    const vDur = video.durationSec ?? 0;
    const cDur = candidate.durationSec ?? 0;
    const diffRatio = Math.abs(cDur - vDur) / Math.max(cDur, vDur);
    if (diffRatio > OFFICIAL_AUDIO_MAX_DURATION_DIFF_RATIO && !exactTitleMatch) {
      return { accepted: false, confidence: 0 };
    }
    const durationCloseness = Math.max(0, 1 - diffRatio);
    confidence = 0.55 * titleSim + 0.25 * creatorSim + 0.2 * durationCloseness;
  } else {
    confidence = 0.7 * titleSim + 0.3 * creatorSim;
  }

  return {
    accepted: confidence >= OFFICIAL_AUDIO_MIN_CONFIDENCE,
    confidence,
  };
}

function buildDeepLinks(videoId: string, title: string): OfficialAudioLookupResult['deepLinks'] {
  const q = encodeURIComponent(title);
  return {
    youtubePremium: `https://www.youtube.com/watch?v=${videoId}`,
    youtubeMusic: `https://music.youtube.com/watch?v=${videoId}`,
    applePodcasts: `https://podcasts.apple.com/search?term=${q}`,
    spotify: `https://open.spotify.com/search/${q}`,
  };
}

function buildFeedAttribution(showTitle: string, feedUrl: string, enclosureUrl: string): string {
  let domain: string;
  try {
    domain = new URL(feedUrl || enclosureUrl).hostname.replace(/^www\./, '');
  } catch {
    domain = 'official-feed';
  }
  return `Matched from official feed: ${showTitle} · ${domain}`;
}

interface ItunesEpisodeApiItem {
  wrapperType?: string;
  collectionName?: string;
  trackName?: string;
  artistName?: string;
  collectionViewUrl?: string;
  feedUrl?: string;
  episodeUrl?: string;
  episodeContentType?: string;
  episodeFileExtension?: string;
  trackTimeMillis?: number;
  artworkUrl600?: string;
  artworkUrl160?: string;
}

interface ItunesShowApiItem {
  collectionName?: string;
  artistName?: string;
  feedUrl?: string;
  artworkUrl600?: string;
  artworkUrl100?: string;
}

interface ArchiveLookupDoc {
  identifier?: string;
  title?: string;
  creator?: string | string[];
}

async function searchItunesCandidates(
  queries: ReadonlyArray<string>,
  video: { title: string; channelTitle: string; durationSec?: number },
  fetchJsonFn: typeof remoteFetchJson,
  fetchTextFn: typeof remoteFetchText,
  signal?: AbortSignal,
): Promise<CandidateMatchInput[]> {
  const candidates: CandidateMatchInput[] = [];
  const episodeQuery = queries[0] ?? video.title;
  const showQuery = queries[1] ?? video.channelTitle;

  const epUrl = new URL('https://itunes.apple.com/search');
  epUrl.searchParams.set('term', episodeQuery);
  epUrl.searchParams.set('entity', 'podcastEpisode');
  epUrl.searchParams.set('limit', '10');

  const showUrl = new URL('https://itunes.apple.com/search');
  showUrl.searchParams.set('term', showQuery);
  showUrl.searchParams.set('entity', 'podcast');
  showUrl.searchParams.set('limit', '4');

  const [epRes, showRes] = await Promise.allSettled([
    fetchJsonFn<{ results?: ItunesEpisodeApiItem[] }>(epUrl.toString(), { signal }),
    fetchJsonFn<{ results?: ItunesShowApiItem[] }>(showUrl.toString(), { signal }),
  ]);

  if (epRes.status === 'fulfilled') {
    for (const r of epRes.value.results ?? []) {
      const ext = r.episodeFileExtension?.toLowerCase() ?? '';
      const mime =
        ext === 'm4a' || ext === 'mp4'
          ? 'audio/mp4'
          : ext === 'aac'
            ? 'audio/aac'
            : ext === 'ogg'
              ? 'audio/ogg'
              : 'audio/mpeg';
      if (r.episodeUrl && r.trackName) {
        candidates.push({
          source: 'itunes',
          showTitle: sanitizePlainText(r.collectionName) || sanitizePlainText(r.artistName) || 'Podcast',
          episodeTitle: sanitizePlainText(r.trackName),
          creatorName: sanitizePlainText(r.artistName) || sanitizePlainText(r.collectionName),
          feedUrl: r.feedUrl || r.collectionViewUrl || '',
          enclosureUrl: r.episodeUrl,
          mimeType: mime,
          durationSec:
            typeof r.trackTimeMillis === 'number' && r.trackTimeMillis > 0
              ? Math.round(r.trackTimeMillis / 1000)
              : undefined,
          coverUrl: r.artworkUrl600 || r.artworkUrl160 || null,
        });
      }
    }
  }

  // Also parse RSS feeds of top creator shows when iTunes returns matching shows
  if (showRes.status === 'fulfilled') {
    const relevantShows = (showRes.value.results ?? [])
      .filter((s) => s.feedUrl && s.feedUrl.startsWith('https://'))
      .filter((s) => {
        const cSim = computeTextSimilarity(
          video.channelTitle,
          `${s.artistName ?? ''} ${s.collectionName ?? ''}`,
          true,
        );
        return cSim >= 0.45;
      })
      .slice(0, 2);

    const rssResults = await Promise.allSettled(
      relevantShows.map(async (show) => {
        const xml = await fetchTextFn(show.feedUrl ?? '', { signal });
        const parsed = parsePodcastRssFeed(xml, sanitizePlainText(show.artistName) || '');
        return parsed.episodes.map(
          (ep): CandidateMatchInput => ({
            source: 'rss',
            showTitle: sanitizePlainText(show.collectionName) || 'Podcast RSS',
            episodeTitle: ep.title,
            creatorName: sanitizePlainText(show.artistName) || sanitizePlainText(show.collectionName),
            feedUrl: show.feedUrl ?? '',
            enclosureUrl: ep.streamUrl,
            mimeType: ep.mimeType,
            durationSec: ep.durationSec > 0 ? ep.durationSec : undefined,
            coverUrl: show.artworkUrl600 || show.artworkUrl100 || null,
          }),
        );
      }),
    );

    for (const r of rssResults) {
      if (r.status === 'fulfilled') {
        candidates.push(...r.value);
      }
    }
  }

  return candidates;
}

async function searchArchiveCandidates(
  cleanedTitle: string,
  channelTitle: string,
  fetchJsonFn: typeof remoteFetchJson,
  signal?: AbortSignal,
): Promise<CandidateMatchInput[]> {
  if (!cleanedTitle) return [];
  const searchUrl = new URL('https://archive.org/advancedsearch.php');
  const qWords = cleanedTitle
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 6)
    .join(' ');
  if (!qWords) return [];

  searchUrl.searchParams.set(
    'q',
    `mediatype:(audio) AND title:(${qWords})`,
  );
  searchUrl.searchParams.set('fl[]', 'identifier,title,creator');
  searchUrl.searchParams.set('sort[]', 'downloads desc');
  searchUrl.searchParams.set('rows', '3');
  searchUrl.searchParams.set('output', 'json');

  try {
    const res = await fetchJsonFn<{ response?: { docs?: ArchiveLookupDoc[] } }>(
      searchUrl.toString(),
      { signal },
    );
    const docs = res.response?.docs ?? [];
    const candidates: CandidateMatchInput[] = [];

    for (const doc of docs.slice(0, 2)) {
      if (!doc.identifier) continue;
      const metaUrl = `https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`;
      try {
        const meta = await fetchJsonFn<Parameters<typeof extractArchiveChaptersFromMetadata>[1]>(
          metaUrl,
          { signal },
        );
        const creatorStr = Array.isArray(doc.creator)
          ? (doc.creator[0] ?? channelTitle)
          : (doc.creator ?? channelTitle);
        const extracted = extractArchiveChaptersFromMetadata(doc.identifier, meta, creatorStr);
        const firstTrack = extracted.chapters[0];
        if (!firstTrack) continue;
        candidates.push({
          source: 'archive',
          showTitle: sanitizePlainText(doc.title) || 'Internet Archive',
          episodeTitle: sanitizePlainText(doc.title) || firstTrack.title,
          creatorName: sanitizePlainText(creatorStr) || 'Internet Archive',
          feedUrl: `https://archive.org/details/${encodeURIComponent(doc.identifier)}`,
          enclosureUrl: firstTrack.streamUrl,
          mimeType: firstTrack.mimeType,
          durationSec: firstTrack.durationSec > 0 ? firstTrack.durationSec : undefined,
          coverUrl:
            extracted.coverUrl ??
            `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
        });
      } catch {
        // Ignore single metadata error
      }
    }
    return candidates;
  } catch {
    return [];
  }
}

async function sha1Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function searchPodcastIndexIfConfigured(
  query: string,
  config: PodcastIndexConfig,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<CandidateMatchInput[]> {
  if (!hasPodcastIndexConfig(config) || typeof crypto === 'undefined' || !crypto.subtle) {
    return [];
  }
  try {
    const authTime = Math.floor(Date.now() / 1000);
    const authHash = await sha1Hex(`${config.apiKey}${config.apiSecret}${authTime}`);
    const url = new URL('https://api.podcastindex.org/api/1.0/search/byterm');
    url.searchParams.set('q', query);
    url.searchParams.set('max', '5');

    const res = await fetchFn(url.toString(), {
      headers: {
        'X-Auth-Date': String(authTime),
        'X-Auth-Key': config.apiKey,
        Authorization: authHash,
        'User-Agent': 'BookTape/1.0',
      },
      signal,
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      feeds?: Array<{ title?: string; author?: string; url?: string; image?: string }>;
    };
    const feeds = (json.feeds ?? []).filter((f) => f.url?.startsWith('https://')).slice(0, 2);
    const candidates: CandidateMatchInput[] = [];
    for (const f of feeds) {
      try {
        const xml = await remoteFetchText(f.url ?? '', { signal });
        const parsed = parsePodcastRssFeed(xml, sanitizePlainText(f.author) || '');
        for (const ep of parsed.episodes.slice(0, 8)) {
          candidates.push({
            source: 'podcast_index',
            showTitle: sanitizePlainText(f.title) || 'Podcast Index',
            episodeTitle: ep.title,
            creatorName: sanitizePlainText(f.author) || 'Creator',
            feedUrl: f.url ?? '',
            enclosureUrl: ep.streamUrl,
            mimeType: ep.mimeType,
            durationSec: ep.durationSec > 0 ? ep.durationSec : undefined,
            coverUrl: f.image ?? null,
          });
        }
      } catch {
        // Ignore single RSS failure
      }
    }
    return candidates;
  } catch {
    return [];
  }
}

export async function lookupOfficialAudio(
  input: string | VideoKnowledgeItem,
  options: {
    forceRefresh?: boolean;
    apiKey?: string;
    podcastIndexConfig?: PodcastIndexConfig;
    fetchJsonFn?: typeof remoteFetchJson;
    fetchTextFn?: typeof remoteFetchText;
    signal?: AbortSignal;
  } = {},
): Promise<OfficialAudioLookupResult> {
  const knownItem = typeof input === 'string' ? undefined : input;
  const videoId = knownItem ? knownItem.videoId : extractYouTubeVideoId(typeof input === 'string' ? input : '');
  if (!videoId) {
    throw new Error('Enter a valid YouTube URL or 11-character video ID.');
  }

  if (!options.forceRefresh) {
    const cached = await getOfficialAudioLookup(videoId);
    if (cached) return cached;
  }

  const fetchJsonFn = options.fetchJsonFn ?? remoteFetchJson;
  const fetchTextFn = options.fetchTextFn ?? remoteFetchText;

  const meta = knownItem
    ? {
        videoId: knownItem.videoId,
        title: knownItem.title,
        channelTitle: knownItem.channelTitle,
        thumbnailUrl: knownItem.thumbnailUrl,
        durationSec: knownItem.durationSec,
      }
    : await fetchYouTubeVideoMetadataOnly(videoId, {
        apiKey: options.apiKey,
        fetchJsonFn,
        signal: options.signal,
      });

  const cleanTitle = normalizeMatchTitle(meta.title) || meta.title;
  const queries = [
    `${cleanTitle} ${meta.channelTitle}`.trim(),
    meta.channelTitle.trim(),
    cleanTitle,
  ];

  const piCfg = options.podcastIndexConfig ?? getSavedPodcastIndexConfig();

  const [itunesList, archiveList, podcastIndexList] = await Promise.all([
    searchItunesCandidates(queries, meta, fetchJsonFn, fetchTextFn, options.signal),
    searchArchiveCandidates(cleanTitle, meta.channelTitle, fetchJsonFn, options.signal),
    hasPodcastIndexConfig(piCfg)
      ? searchPodcastIndexIfConfigured(queries[0] ?? cleanTitle, piCfg, fetch, options.signal)
      : Promise.resolve([]),
  ]);

  const allCandidates = [...itunesList, ...archiveList, ...podcastIndexList];
  let bestCandidate: CandidateMatchInput | null = null;
  let bestConfidence = 0;

  for (const cand of allCandidates) {
    const { accepted, confidence } = scoreAudioCandidate(meta, cand);
    if (accepted && confidence > bestConfidence) {
      bestConfidence = confidence;
      bestCandidate = cand;
    }
  }

  const embedUrl = buildOfficialYouTubeEmbedUrl(videoId);
  const deepLinks = buildDeepLinks(videoId, meta.title);

  if (bestCandidate) {
    const checkedUrl = assertHttpsUrl(bestCandidate.enclosureUrl);
    const checkedFeed = bestCandidate.feedUrl ? bestCandidate.feedUrl : checkedUrl;
    const attribution = buildFeedAttribution(
      bestCandidate.showTitle,
      checkedFeed,
      checkedUrl,
    );

    const result: OfficialAudioLookupResult = {
      video: {
        videoId,
        title: meta.title,
        channelTitle: meta.channelTitle,
        thumbnailUrl: meta.thumbnailUrl,
        durationSec: meta.durationSec,
        embedUrl,
      },
      match: {
        confidence: Number(bestConfidence.toFixed(2)),
        source: bestCandidate.source,
        showTitle: bestCandidate.showTitle,
        episodeTitle: bestCandidate.episodeTitle,
        feedUrl: checkedFeed,
        enclosureUrl: checkedUrl,
        mimeType: bestCandidate.mimeType || 'audio/mpeg',
        durationSec: bestCandidate.durationSec,
        coverUrl: bestCandidate.coverUrl ?? meta.thumbnailUrl,
        attribution,
      },
      onlineOnly: false,
      deepLinks,
    };

    await saveOfficialAudioLookup(videoId, result);
    await updateVideoKnowledgeCacheMatch(videoId, {
      matched: true,
      confidence: result.match?.confidence ?? bestConfidence,
      source: bestCandidate.source,
      feedUrl: checkedFeed,
      episodeTitle: bestCandidate.episodeTitle,
      enclosureUrl: checkedUrl,
      mimeType: result.match?.mimeType,
      showTitle: bestCandidate.showTitle,
      coverUrl: result.match?.coverUrl,
      attribution,
      matchedAt: new Date().toISOString(),
    });
    return result;
  }

  const noMatchResult: OfficialAudioLookupResult = {
    video: {
      videoId,
      title: meta.title,
      channelTitle: meta.channelTitle,
      thumbnailUrl: meta.thumbnailUrl,
      durationSec: meta.durationSec,
      embedUrl,
    },
    match: null,
    onlineOnly: true,
    deepLinks,
  };

  await saveOfficialAudioLookup(videoId, noMatchResult);
  await updateVideoKnowledgeCacheMatch(videoId, undefined);
  return noMatchResult;
}

export function isExpiredEnclosureStatusError(err: unknown): boolean {
  if (err && typeof err === 'object' && 'status' in err) {
    const status = (err as { status?: unknown }).status;
    if (status === 403 || status === 404 || status === 410) return true;
  }
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return /\b(403|404|410)\b/.test(msg);
}

export async function resolveFreshOfficialMatch(
  current: OfficialAudioLookupResult,
  options: {
    forceFullLookup?: boolean;
    fetchJsonFn?: typeof remoteFetchJson;
    fetchTextFn?: typeof remoteFetchText;
    signal?: AbortSignal;
  } = {},
): Promise<OfficialAudioLookupResult> {
  if (!current.match) return current;
  const fetchTextFn = options.fetchTextFn ?? remoteFetchText;
  const fetchJsonFn = options.fetchJsonFn ?? remoteFetchJson;
  const m = current.match;

  if (
    !options.forceFullLookup &&
    m.feedUrl &&
    m.feedUrl !== m.enclosureUrl &&
    !m.feedUrl.includes('archive.org/details/')
  ) {
    try {
      const xml = await fetchTextFn(m.feedUrl, { skipCache: true, signal: options.signal });
      const parsed = parsePodcastRssFeed(xml, current.video.channelTitle);
      const targetTitle = normalizeMatchTitle(m.episodeTitle || current.video.title);
      let bestEp = parsed.episodes.find(
        (ep) => normalizeMatchTitle(ep.title) === targetTitle,
      );
      if (!bestEp) {
        let topScore = 0;
        for (const ep of parsed.episodes) {
          const scored = scoreAudioCandidate(current.video, {
            source: m.source,
            showTitle: m.showTitle,
            episodeTitle: ep.title,
            creatorName: current.video.channelTitle,
            feedUrl: m.feedUrl,
            enclosureUrl: ep.streamUrl,
            mimeType: ep.mimeType,
            durationSec: ep.durationSec > 0 ? ep.durationSec : undefined,
            coverUrl: m.coverUrl ?? null,
          });
          if (scored.accepted && scored.confidence > topScore) {
            topScore = scored.confidence;
            bestEp = ep;
          }
        }
      }
      if (bestEp?.streamUrl) {
        const freshUrl = assertHttpsUrl(bestEp.streamUrl);
        const refreshed: OfficialAudioLookupResult = {
          ...current,
          match: {
            ...m,
            enclosureUrl: freshUrl,
            mimeType: bestEp.mimeType || m.mimeType,
            coverUrl: m.coverUrl,
            durationSec: bestEp.durationSec > 0 ? bestEp.durationSec : m.durationSec,
          },
        };
        await saveOfficialAudioLookup(current.video.videoId, refreshed);
        await updateVideoKnowledgeCacheMatch(current.video.videoId, {
          matched: true,
          confidence: refreshed.match?.confidence ?? m.confidence,
          source: m.source,
          feedUrl: m.feedUrl,
          episodeTitle: m.episodeTitle,
          enclosureUrl: freshUrl,
          mimeType: refreshed.match?.mimeType,
          showTitle: m.showTitle,
          coverUrl: refreshed.match?.coverUrl,
          attribution: m.attribution,
          matchedAt: new Date().toISOString(),
        });
        return refreshed;
      }
    } catch (err) {
      if (options.signal?.aborted) throw err;
    }
  }

  try {
    return await lookupOfficialAudio(current.video.videoId, {
      forceRefresh: true,
      fetchJsonFn,
      fetchTextFn,
      signal: options.signal,
    });
  } catch {
    return current;
  }
}

export async function markOfficialAudioNotAMatch(
  current: OfficialAudioLookupResult,
): Promise<OfficialAudioLookupResult> {
  const rejected: OfficialAudioLookupResult = {
    ...current,
    match: null,
    onlineOnly: true,
  };
  await saveOfficialAudioLookup(current.video.videoId, rejected);
  await updateVideoKnowledgeCacheMatch(current.video.videoId, undefined);
  return rejected;
}

export function buildCatalogItemFromOfficialMatch(
  result: OfficialAudioLookupResult,
): DiscoverCatalogItem {
  if (!result.match) {
    throw new Error('No official audio match available to download.');
  }

  const m = result.match;
  return {
    id: `official-match-${result.video.videoId}`,
    provider: m.source === 'archive' ? 'librivox' : 'podcast',
    mode: 'video_knowledge',
    videoId: result.video.videoId,
    title: result.video.title || m.episodeTitle || 'Video Knowledge Audio',
    author: result.video.channelTitle,
    narrator: m.attribution,
    year: new Date().getFullYear(),
    description: m.episodeTitle && m.episodeTitle !== result.video.title
      ? `${m.attribution} · Episode: ${m.episodeTitle}`
      : m.attribution,
    coverUrl: m.coverUrl ?? result.video.thumbnailUrl ?? null,
    totalDurationSec: m.durationSec ?? result.video.durationSec ?? 0,
    chapterCount: 1,
    feedUrl: m.feedUrl,
    archiveIdentifier: null,
    fingerprintHint: `discover:official-match:${result.video.videoId}`,
    chapters: [
      {
        chapterNumber: 1,
        title: m.episodeTitle || result.video.title,
        durationSec: m.durationSec ?? result.video.durationSec ?? 0,
        streamUrl: m.enclosureUrl,
        mimeType: m.mimeType || 'audio/mpeg',
        fileSizeBytes: 0,
        hasVideo: false,
        narrator: m.attribution,
      },
    ],
  };
}
