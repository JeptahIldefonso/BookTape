import type { CatalogProviderId } from '../../types/media';

export type DiscoverMode = 'audiobooks' | 'podcasts' | 'video_knowledge';

export type DiscoverSortOrder = 'popular' | 'title_asc' | 'year_asc' | 'year_desc';

export type DiscoverTopicId =
  | 'trending'
  | 'philosophy'
  | 'scifi'
  | 'mystery'
  | 'history'
  | 'self_improvement'
  | 'short_stories'
  | 'poetry_classics';

export interface DiscoverSortOption {
  id: DiscoverSortOrder;
  label: string;
}

export interface DiscoverTopicOption {
  id: DiscoverTopicId;
  label: string;
  archiveSubjectClause: string | null;
}

export const DISCOVER_SORT_OPTIONS: ReadonlyArray<DiscoverSortOption> = [
  { id: 'popular', label: 'Most Popular' },
  { id: 'title_asc', label: 'A–Z' },
  { id: 'year_asc', label: 'Chronological (Oldest)' },
  { id: 'year_desc', label: 'Chronological (Newest)' },
];

export const DISCOVER_TOPICS: ReadonlyArray<DiscoverTopicOption> = [
  { id: 'trending', label: 'Trending', archiveSubjectClause: null },
  { id: 'philosophy', label: 'Philosophy', archiveSubjectClause: 'subject:(philosophy OR ethics)' },
  { id: 'scifi', label: 'Sci-Fi', archiveSubjectClause: 'subject:("science fiction" OR scifi OR fantasy)' },
  { id: 'mystery', label: 'Mystery', archiveSubjectClause: 'subject:(mystery OR detective OR crime)' },
  { id: 'history', label: 'History', archiveSubjectClause: 'subject:(history OR biography)' },
  {
    id: 'self_improvement',
    label: 'Self-Improvement',
    archiveSubjectClause: 'subject:("self-improvement" OR "self help" OR psychology OR stoicism)',
  },
  {
    id: 'short_stories',
    label: 'Short Stories',
    archiveSubjectClause: 'subject:("short stories" OR "short fiction")',
  },
  {
    id: 'poetry_classics',
    label: 'Poetry & Classics',
    archiveSubjectClause: 'subject:(poetry OR classics OR literature)',
  },
];

export interface DiscoverChapter {
  chapterNumber: number;
  title: string;
  durationSec: number;
  streamUrl: string;
  mimeType: string;
  fileSizeBytes: number;
  hasVideo: boolean;
  narrator: string | null;
}

export interface DiscoverCatalogItem {
  id: string;
  provider: Extract<CatalogProviderId, 'librivox' | 'podcast'>;
  mode: 'audiobooks' | 'podcasts' | 'video_knowledge';
  videoId?: string;
  title: string;
  author: string;
  narrator: string | null;
  year: number | null;
  description: string;
  coverUrl: string | null;
  totalDurationSec: number;
  chapterCount: number;
  feedUrl: string | null;
  archiveIdentifier: string | null;
  fingerprintHint: string;
  downloads?: number;
  isSoloRecording?: boolean;
  chapters: DiscoverChapter[];
}

export interface CatalogPageResult {
  items: DiscoverCatalogItem[];
  hasMore: boolean;
}

export interface PodcastShelf {
  id: 'book_summaries' | 'essays_philosophy' | 'top_podcasts';
  title: string;
  subtitle: string;
  items: DiscoverCatalogItem[];
}

export interface VideoChannelFeed {
  id: string;
  title: string;
  feedUrl: string;
  channelId?: string;
}

export interface OfficialAudioMatchInfo {
  matched: boolean;
  confidence: number;
  source: 'itunes' | 'archive' | 'rss' | 'podcast_index';
  feedUrl: string;
  episodeTitle?: string;
  enclosureUrl?: string;
  mimeType?: string;
  showTitle?: string;
  coverUrl?: string | null;
  attribution?: string;
  matchedAt: string;
}

export type VideoKnowledgeContentKind = 'Lecture' | 'Essay' | 'Explainer' | 'Documentary';

export type VideoKnowledgeFilterId =
  | 'all'
  | 'offline_ready'
  | 'long_form'
  | 'philosophy_mindset'
  | 'science_tech'
  | 'history_literature'
  | 'followed'
  | 'watch_later';

export type VideoKnowledgeSortId =
  | 'recommended'
  | 'newest'
  | 'longest'
  | 'most_audio_friendly';

export interface VideoKnowledgeItem {
  id: string;
  videoId: string; // 11-char YouTube ID
  title: string;
  channelId: string;
  channelTitle: string;
  descriptionSnippet: string; // sanitized plain text
  publishedAt: string; // ISO8601
  durationSec?: number; // optional for RSS/oEmbed
  thumbnailUrl: string; // https://i.ytimg.com/vi/{id}/hqdefault.jpg
  embedUrl: string; // https://www.youtube-nocookie.com/embed/{id}?...
  viewCount?: number;
  likeCount?: number;
  embeddable: boolean;
  topics: string[];
  audioFriendlyScore: number; // 0..100
  shelves: string[];
  source: 'seed' | 'rss' | 'youtube_api';
  officialAudioMatch?: OfficialAudioMatchInfo;
  onlineOnly: boolean;
  watchLater?: boolean;
  contentKind?: VideoKnowledgeContentKind;
}

export interface OfficialAudioLookupResult {
  video: {
    videoId: string;
    title: string;
    channelTitle: string;
    thumbnailUrl?: string;
    durationSec?: number;
    embedUrl: string;
  };
  match: null | {
    confidence: number;
    source: 'itunes' | 'archive' | 'rss' | 'podcast_index';
    showTitle: string;
    episodeTitle: string;
    feedUrl: string;
    enclosureUrl: string;
    mimeType?: string;
    durationSec?: number;
    coverUrl?: string | null;
    attribution: string;
  };
  onlineOnly: boolean;
  deepLinks: {
    youtubePremium: string;
    youtubeMusic: string;
    applePodcasts?: string;
    spotify?: string;
  };
  lookedUpAt?: number;
}

export interface VideoKnowledgeFeedResponse {
  items: VideoKnowledgeItem[];
  shelves: Record<string, VideoKnowledgeItem[]>;
  page: number;
  hasMore: boolean;
  totalPoolSize: number;
  updatedAt: string;
}

export interface CatalogSearchParams {
  query: string;
  sort: DiscoverSortOrder;
  topic?: DiscoverTopicId;
  page?: number;
  signal?: AbortSignal;
}

export interface CatalogProvider {
  readonly id: Extract<CatalogProviderId, 'librivox' | 'podcast'>;
  search(params: CatalogSearchParams): Promise<DiscoverCatalogItem[]>;
  searchPage?(params: CatalogSearchParams): Promise<CatalogPageResult>;
  loadChapters(item: DiscoverCatalogItem, signal?: AbortSignal): Promise<DiscoverCatalogItem>;
}
