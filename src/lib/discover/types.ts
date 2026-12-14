import type { CatalogProviderId } from '../../types/media';

export type DiscoverMode = 'audiobooks' | 'podcasts' | 'video_essays';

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
  mode: 'audiobooks' | 'podcasts';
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

export interface VideoEssayItem {
  id: string;
  videoId: string;
  title: string;
  channelTitle: string;
  publishedAt: string;
  description: string;
  thumbnailUrl: string;
  embedUrl: string;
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
