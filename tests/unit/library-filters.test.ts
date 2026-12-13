import { describe, expect, it } from 'vitest';
import {
  computeBookProgressSummary,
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

  it('computes overall progress, completed chapter counts, and continue target accurately', () => {
    const m4bBook: LibraryItem = {
      id: 'm4b-1',
      sourceType: 'local_import',
      mediaCategory: 'audiobook',
      title: 'Ethics',
      author: 'Aristotle',
      narrator: null,
      year: null,
      description: '',
      coverSource: null,
      coverMimeType: null,
      totalDurationSec: 3000,
      chapterCount: 3,
      fingerprint: 'fp-ethics',
      completionState: 'in_progress',
      createdAt: 1,
      updatedAt: 2,
    };
    const m4bChapters: TrackChapter[] = [
      {
        id: 'ec1',
        itemId: 'm4b-1',
        chapterNumber: 1,
        title: 'Book I',
        durationSec: 1000,
        fileSizeBytes: 100,
        mimeType: 'audio/mp4',
        source: { kind: 'opfs', path: 'books/m4b-1/all.m4b' },
        hasVideo: false,
        startTimeSec: 0,
        endTimeSec: 1000,
        transferState: 'verified',
        updatedAt: 1,
      },
      {
        id: 'ec2',
        itemId: 'm4b-1',
        chapterNumber: 2,
        title: 'Book II',
        durationSec: 1000,
        fileSizeBytes: 100,
        mimeType: 'audio/mp4',
        source: { kind: 'opfs', path: 'books/m4b-1/all.m4b' },
        hasVideo: false,
        startTimeSec: 1000,
        endTimeSec: 2000,
        transferState: 'verified',
        updatedAt: 1,
      },
      {
        id: 'ec3',
        itemId: 'm4b-1',
        chapterNumber: 3,
        title: 'Book III',
        durationSec: 1000,
        fileSizeBytes: 100,
        mimeType: 'audio/mp4',
        source: { kind: 'opfs', path: 'books/m4b-1/all.m4b' },
        hasVideo: false,
        startTimeSec: 2000,
        endTimeSec: 3000,
        transferState: 'verified',
        updatedAt: 1,
      },
    ];
    const progress: PlaybackProgress = {
      itemId: 'm4b-1',
      chapterId: 'ec2',
      chapterNumber: 2,
      positionSec: 1500, // 500s into virtual Book II
      playbackRate: 1,
      completedChapterIds: ['ec1'],
      updatedAt: 100,
    };

    const summary = computeBookProgressSummary(m4bBook, m4bChapters, progress);
    expect(summary.completedChaptersCount).toBe(1);
    expect(summary.totalChapters).toBe(3);
    expect(summary.listenedSec).toBe(1500);
    expect(summary.remainingSec).toBe(1500);
    expect(summary.overallPct).toBe(50);
    expect(summary.continueChapter?.id).toBe('ec2');
    expect(summary.continueOffsetSec).toBe(500);
    expect(summary.continueRemainingSec).toBe(500);
    expect(summary.byChapterId.get('ec1')?.isDone).toBe(true);
    expect(summary.byChapterId.get('ec2')?.fraction).toBe(0.5);

    const liveSummary = computeBookProgressSummary(m4bBook, m4bChapters, progress, {
      chapterId: 'ec2',
      elapsedSec: 750,
    });
    expect(liveSummary.listenedSec).toBe(1750);
    expect(liveSummary.continueOffsetSec).toBe(750);
  });
});
