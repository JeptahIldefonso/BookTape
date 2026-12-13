import { describe, expect, it } from 'vitest';
import {
  isOpfsMediaSource,
  type LibraryItem,
  type MediaSourceRef,
  type TrackChapter,
} from '../../src/types/media';

describe('canonical media contracts', () => {
  it('supports discriminated OPFS and reserved remote MediaSourceRef variants', () => {
    const opfsRef: MediaSourceRef = { kind: 'opfs', path: 'books/b1/ch1.mp3' };
    const remoteRef: MediaSourceRef = { kind: 'remote', url: 'https://cdn.example.com/ch1.mp3' };

    expect(isOpfsMediaSource(opfsRef)).toBe(true);
    expect(isOpfsMediaSource(remoteRef)).toBe(false);
  });

  it('constructs valid local_import LibraryItem and TrackChapter records', () => {
    const item: LibraryItem = {
      id: 'book-1',
      sourceType: 'local_import',
      mediaCategory: 'audiobook',
      title: 'The Time Machine',
      author: 'H. G. Wells',
      narrator: null,
      year: 1895,
      description: '',
      coverSource: { kind: 'opfs', path: 'books/book-1/cover.jpg' },
      coverMimeType: 'image/jpeg',
      totalDurationSec: 3600,
      chapterCount: 1,
      fingerprint: 'sha256-sample',
      completionState: 'not_started',
      createdAt: 1700000000,
      updatedAt: 1700000000,
    };

    const chapter: TrackChapter = {
      id: 'ch-1',
      itemId: item.id,
      chapterNumber: 1,
      title: 'Chapter 1',
      durationSec: 3600,
      fileSizeBytes: 1024000,
      mimeType: 'audio/mpeg',
      source: { kind: 'opfs', path: 'books/book-1/ch-1.mp3' },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: 1700000000,
    };

    expect(item.coverMimeType).toBe('image/jpeg');
    expect(chapter.source.kind).toBe('opfs');
  });
});
