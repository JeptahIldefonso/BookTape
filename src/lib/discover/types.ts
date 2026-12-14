import type { CatalogProviderId } from '../../types/media';

export type DiscoverMode = 'audiobooks' | 'podcasts';

export type DiscoverSortOrder = 'popular' | 'title_asc' | 'year_asc' | 'year_desc';

export interface DiscoverSortOption {
  id: DiscoverSortOrder;
  label: string;
}

export const DISCOVER_SORT_OPTIONS: ReadonlyArray<DiscoverSortOption> = [
  { id: 'popular', label: 'All Available' },
  { id: 'title_asc', label: 'A–Z' },
  { id: 'year_asc', label: 'Chronological (Oldest)' },
  { id: 'year_desc', label: 'Chronological (Newest)' },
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
  mode: DiscoverMode;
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
  chapters: DiscoverChapter[];
}

export interface CatalogProvider {
  readonly id: Extract<CatalogProviderId, 'librivox' | 'podcast'>;
  search(params: {
    query: string;
    sort: DiscoverSortOrder;
    page?: number;
    signal?: AbortSignal;
  }): Promise<DiscoverCatalogItem[]>;
  loadChapters(item: DiscoverCatalogItem, signal?: AbortSignal): Promise<DiscoverCatalogItem>;
}
