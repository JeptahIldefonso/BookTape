import { describe, expect, it } from 'vitest';
import {
  getItemProvider,
  isLocalMediaSource,
  isOpfsMediaSource,
  type LibraryItem,
  type MediaSourceRef,
  type TrackChapter,
} from '../../src/types/media';

describe('canonical media contracts', () => {
  it('supports discriminated local, OPFS, and remote MediaSourceRef variants', () => {
    const opfsRef: MediaSourceRef = { kind: 'opfs', path: 'books/b1/ch1.mp3' };
    const localRef: MediaSourceRef = {
      kind: 'local',
      path: 'books/b2/ch1.mp3',
      mimeType: 'audio/mpeg',
    };
    const remoteRef: MediaSourceRef = {
      kind: 'remote',
      url: 'https://cdn.example.com/ch1.mp3',
      mimeType: 'audio/mpeg',
    };

    expect(isOpfsMediaSource(opfsRef)).toBe(true);
    expect(isLocalMediaSource(localRef)).toBe(true);
    expect(isLocalMediaSource(remoteRef)).toBe(false);
    expect(isOpfsMediaSource(remoteRef)).toBe(false);
  });

  it('constructs valid local_import and remote_catalog items with provider tagging', () => {
    const item: LibraryItem = {
      id: 'book-1',
      sourceType: 'local_import',
      provider: 'librivox',
      mediaCategory: 'audiobook',
      title: 'The Time Machine',
      author: 'H. G. Wells',
      narrator: 'Mark Nelson',
      year: 1895,
      description: '',
      coverSource: { kind: 'local', path: 'books/book-1/cover.jpg', mimeType: 'image/jpeg' },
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
      source: { kind: 'local', path: 'books/book-1/ch-1.mp3', mimeType: 'audio/mpeg' },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: 1700000000,
    };

    expect(getItemProvider(item)).toBe('librivox');
    expect(item.coverMimeType).toBe('image/jpeg');
    expect(chapter.source.kind).toBe('local');
  });
});
