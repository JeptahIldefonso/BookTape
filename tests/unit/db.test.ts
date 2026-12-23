import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  deleteItem,
  findItemByFingerprint,
  getItem,
  getProgress,
  listChaptersByItem,
  listItems,
  resetDatabaseForTests,
  saveItemWithChapters,
  saveProgress,
} from '../../src/lib/storage/db';
import type { LibraryItem, MediaCategory, PlaybackProgress, TrackChapter } from '../../src/types/media';

function makeItem(overrides: Partial<LibraryItem> = {}): LibraryItem {
  return {
    id: 'book-1',
    sourceType: 'local_import',
    mediaCategory: 'audiobook',
    title: 'Frankenstein',
    author: 'Mary Shelley',
    narrator: 'LibriVox Volunteer',
    year: 1818,
    description: 'Classic novel',
    coverSource: { kind: 'opfs', path: 'books/book-1/cover.jpg' },
    coverMimeType: 'image/jpeg',
    totalDurationSec: 3600,
    chapterCount: 2,
    fingerprint: 'fp-frankenstein',
    completionState: 'not_started',
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function makeChapters(itemId: string): TrackChapter[] {
  return [
    {
      id: `${itemId}-ch2`,
      itemId,
      chapterNumber: 2,
      title: 'Chapter 2',
      durationSec: 1800,
      fileSizeBytes: 2048,
      mimeType: 'audio/mpeg',
      source: { kind: 'opfs', path: `books/${itemId}/ch2.mp3` },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: 1000,
    },
    {
      id: `${itemId}-ch1`,
      itemId,
      chapterNumber: 1,
      title: 'Chapter 1',
      durationSec: 1800,
      fileSizeBytes: 2048,
      mimeType: 'audio/mpeg',
      source: { kind: 'opfs', path: `books/${itemId}/ch1.mp3` },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: 1000,
    },
  ];
}

describe('IndexedDB repositories', () => {
  beforeEach(async () => {
    await resetDatabaseForTests();
  });

  it('saves item + chapters atomically and returns chapters sorted by chapterNumber', async () => {
    const item = makeItem();
    const chapters = makeChapters(item.id);
    await saveItemWithChapters(item, chapters);

    const fetched = await getItem(item.id);
    expect(fetched?.title).toBe('Frankenstein');

    const storedChapters = await listChaptersByItem(item.id);
    expect(storedChapters.map((c) => c.chapterNumber)).toEqual([1, 2]);
    expect(await findItemByFingerprint('fp-frankenstein')).toMatchObject({ id: 'book-1' });
  });

  it('lists items and cascades deletion across chapters and progress', async () => {
    await saveItemWithChapters(makeItem(), makeChapters('book-1'));
    await saveItemWithChapters(
      makeItem({ id: 'book-2', title: 'Moby Dick', fingerprint: 'fp-moby' }),
      makeChapters('book-2'),
    );

    const progress: PlaybackProgress = {
      itemId: 'book-1',
      chapterId: 'book-1-ch1',
      chapterNumber: 1,
      positionSec: 125,
      playbackRate: 1.25,
      completedChapterIds: [],
      updatedAt: 2000,
    };
    await saveProgress(progress);

    expect((await listItems()).length).toBe(2);
    expect((await getProgress('book-1'))?.positionSec).toBe(125);

    await deleteItem('book-1');

    expect(await getItem('book-1')).toBeUndefined();
    expect(await listChaptersByItem('book-1')).toEqual([]);
    expect(await getProgress('book-1')).toBeUndefined();
  });

  it('normalizes legacy stored music category records to audiobook on read', async () => {
    const legacyCategory = 'music' as unknown as MediaCategory;
    await saveItemWithChapters(
      makeItem({
        id: 'legacy-1',
        title: 'Legacy Entry',
        fingerprint: 'fp-legacy-1',
        mediaCategory: legacyCategory,
      }),
      makeChapters('legacy-1'),
    );

    expect((await getItem('legacy-1'))?.mediaCategory).toBe('audiobook');
    expect((await listItems()).find((i) => i.id === 'legacy-1')?.mediaCategory).toBe('audiobook');
    expect((await findItemByFingerprint('fp-legacy-1'))?.mediaCategory).toBe('audiobook');
  });

  it('removes stale chapters when saveItemWithChapters replaces an existing item chapter list', async () => {
    const item = makeItem({ id: 'book-replace', fingerprint: 'fp-replace' });
    await saveItemWithChapters(item, makeChapters('book-replace'));
    expect(await listChaptersByItem('book-replace')).toHaveLength(2);

    const firstChapter = makeChapters('book-replace')[0];
    expect(firstChapter).toBeDefined();
    if (!firstChapter) return;
    const replacementOnly = [
      {
        ...firstChapter,
        id: 'book-replace-new-ch1',
        title: 'Revised Opening',
      },
    ];
    await saveItemWithChapters({ ...item, chapterCount: 1 }, replacementOnly);

    const stored = await listChaptersByItem('book-replace');
    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).toBe('book-replace-new-ch1');
  });
});
