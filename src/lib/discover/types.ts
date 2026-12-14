import type { CatalogProviderId } from '../../types/media';

export type DiscoverMode = 'audiobooks' | 'podcasts';

export type DiscoverGenreId =
  | 'popular_classics'
  | 'sci_fi_fantasy'
  | 'mystery'
  | 'philosophy_history';

export interface DiscoverGenreOption {
  id: DiscoverGenreId;
  label: string;
  librivoxGenre: string;
  archiveQuery: string;
  podcastQuery: string;
}

export const DISCOVER_GENRES: ReadonlyArray<DiscoverGenreOption> = [
  {
    id: 'popular_classics',
    label: 'Popular Classics',
    librivoxGenre: 'Literature',
    archiveQuery: 'collection:librivoxaudio AND subject:(fiction OR classics OR literature)',
    podcastQuery: 'classic literature audiobook stories',
  },
  {
    id: 'sci_fi_fantasy',
    label: 'Sci-Fi & Fantasy',
    librivoxGenre: 'Science Fiction',
    archiveQuery: 'collection:librivoxaudio AND subject:("science fiction" OR fantasy)',
    podcastQuery: 'science fiction fantasy audio drama',
  },
  {
    id: 'mystery',
    label: 'Mystery',
    librivoxGenre: 'Mystery',
    archiveQuery: 'collection:librivoxaudio AND subject:(mystery OR detective)',
    podcastQuery: 'mystery crime detective storytelling',
  },
  {
    id: 'philosophy_history',
    label: 'Philosophy & History',
    librivoxGenre: 'Philosophy',
    archiveQuery: 'collection:librivoxaudio AND subject:(philosophy OR history)',
    podcastQuery: 'philosophy history podcast',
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
    genre: DiscoverGenreId;
    signal?: AbortSignal;
  }): Promise<DiscoverCatalogItem[]>;
  loadChapters(item: DiscoverCatalogItem, signal?: AbortSignal): Promise<DiscoverCatalogItem>;
}
