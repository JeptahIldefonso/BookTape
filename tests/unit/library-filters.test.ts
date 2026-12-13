import { describe, expect, it } from 'vitest';
import {
  filterLibraryItems,
  formatDurationHuman,
  formatTimestamp,
  getAvailableAuthors,
  getAvailableYears,
} from '../../src/lib/library/filters';
import type { LibraryItem, PlaybackProgress, TrackChapter } from '../../src/types/media';

const items: LibraryItem[] = [
  {
    id: 'b1',
    sourceType: 'local_import',
    mediaCategory: 'audiobook',
    title: 'The Odyssey',
    author: 'Homer',
    narrator: null,
    year: 2020,
    description: '',
    coverSource: null,
    coverMimeType: null,
    totalDurationSec: 7200,
    chapterCount: 2,
    fingerprint: 'fp1',
    completionState: 'in_progress',
    createdAt: 100,
    updatedAt: 200,
  },
  {
    id: 'b2',
    sourceType: 'local_import',
    mediaCategory: 'audiobook',
    title: 'Frankenstein',
    author: 'Mary Shelley',
    narrator: null,
    year: 2022,
    description: '',
    coverSource: null,
    coverMimeType: null,
    totalDurationSec: 3600,
    chapterCount: 1,
    fingerprint: 'fp2',
    completionState: 'completed',
    createdAt: 150,
    updatedAt: 300,
  },
  {
    id: 'p1',
    sourceType: 'local_import',
    mediaCategory: 'podcast_video',
    title: 'Systems Podcast Ep 5',
    author: 'Systems Lab',
    narrator: null,
    year: 2024,
    description: '',
    coverSource: null,
    coverMimeType: null,
    totalDurationSec: 1800,
    chapterCount: 1,
    fingerprint: 'fp3',
    completionState: 'not_started',
    createdAt: 250,
    updatedAt: 250,
  },
  {
    id: 'm1',
    sourceType: 'local_import',
    mediaCategory: 'music',
    title: 'Channel Orange',
    author: 'Frank Ocean',
    narrator: null,
    year: 2012,
    description: '',
    coverSource: null,
    coverMimeType: null,
    totalDurationSec: 3200,
    chapterCount: 17,
    fingerprint: 'fp4',
    completionState: 'not_started',
    createdAt: 260,
    updatedAt: 260,
  },
];

const chaptersByItem = new Map<string, TrackChapter[]>([
  [
    'b1',
    [
      {
        id: 'c1',
        itemId: 'b1',
        chapterNumber: 1,
        title: 'Cyclops Cave',
        durationSec: 3600,
        fileSizeBytes: 100,
        mimeType: 'audio/mpeg',
        source: { kind: 'opfs', path: 'books/b1/c1.mp3' },
        hasVideo: false,
        startTimeSec: null,
        endTimeSec: null,
        transferState: 'verified',
        updatedAt: 200,
      },
    ],
  ],
]);

const progressByItem = new Map<string, PlaybackProgress>([
  [
    'b1',
    {
      itemId: 'b1',
      chapterId: 'c1',
      chapterNumber: 1,
      positionSec: 400,
      playbackRate: 1,
      completedChapterIds: [],
      updatedAt: 999,
    },
  ],
]);

describe('library filters & time formatting', () => {
  it('filters by completionState, author, year, mediaCategory, and chapter search', () => {
    expect(
      filterLibraryItems(items, progressByItem, chaptersByItem, {
        category: 'music',
        progress: 'all',
        author: 'all',
        year: 'all',
        query: '',
      }).map((i) => i.id),
    ).toEqual(['m1']);

    expect(
      filterLibraryItems(items, progressByItem, chaptersByItem, {
        category: 'podcasts',
        progress: 'all',
        author: 'all',
        year: 'all',
        query: '',
      }).map((i) => i.id),
    ).toEqual(['p1']);

    expect(
      filterLibraryItems(items, progressByItem, chaptersByItem, {
        category: 'all',
        progress: 'completed',
        author: 'Mary Shelley',
        year: 2022,
        query: '',
      }).map((i) => i.id),
    ).toEqual(['b2']);

    expect(
      filterLibraryItems(items, progressByItem, chaptersByItem, {
        category: 'all',
        progress: 'continue',
        author: 'all',
        year: 'all',
        query: '',
      }).map((i) => i.id),
    ).toEqual(['b1']);

    expect(
      filterLibraryItems(items, progressByItem, chaptersByItem, {
        category: 'all',
        progress: 'all',
        author: 'all',
        year: 'all',
        query: 'cyclops',
      }).map((i) => i.id),
    ).toEqual(['b1']);
  });

  it('extracts sorted authors and years and formats durations cleanly', () => {
    expect(getAvailableAuthors(items)).toEqual(['Frank Ocean', 'Homer', 'Mary Shelley', 'Systems Lab']);
    expect(getAvailableYears(items)).toEqual([2024, 2022, 2020, 2012]);
    expect(formatTimestamp(65)).toBe('01:05');
    expect(formatTimestamp(3665)).toBe('1:01:05');
    expect(formatDurationHuman(5400)).toBe('1h 30m');
  });
});
