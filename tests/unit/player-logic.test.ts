import { describe, expect, it, vi } from 'vitest';
import { resolveChapterMediaSource } from '../../src/lib/player/source-resolver';
import { computeSleepEndsAt, shouldSleepPause } from '../../src/lib/player/sleep-timer';
import type { TrackChapter } from '../../src/types/media';

describe('timeupdate sleep timer logic', () => {
  it('computes future epoch timestamp and triggers strictly on timeupdate comparisons', () => {
    const start = 1_700_000_000_000;
    const endsAt = computeSleepEndsAt('15m', start);
    expect(endsAt).toBe(start + 15 * 60 * 1000);

    expect(
      shouldSleepPause({
        mode: '15m',
        sleepEndsAtMs: endsAt,
        nowMs: start + 14 * 60 * 1000,
        chapterEnded: false,
      }),
    ).toBe(false);

    expect(
      shouldSleepPause({
        mode: '15m',
        sleepEndsAtMs: endsAt,
        nowMs: start + 15 * 60 * 1000,
        chapterEnded: false,
      }),
    ).toBe(true);
  });

  it('supports end_of_chapter and off modes cleanly', () => {
    expect(computeSleepEndsAt('end_of_chapter', 1000)).toBeNull();
    expect(
      shouldSleepPause({
        mode: 'end_of_chapter',
        sleepEndsAtMs: null,
        nowMs: 999999,
        chapterEnded: false,
      }),
    ).toBe(false);
    expect(
      shouldSleepPause({
        mode: 'end_of_chapter',
        sleepEndsAtMs: null,
        nowMs: 999999,
        chapterEnded: true,
      }),
    ).toBe(true);
    expect(
      shouldSleepPause({
        mode: 'off',
        sleepEndsAtMs: null,
        nowMs: 999999,
        chapterEnded: true,
      }),
    ).toBe(false);
  });
});

describe('MediaSourceResolver (local OPFS + no #t= fragments)', () => {
  it('resolves OPFS file into typed ObjectURL without #t= fragment and revokes cleanly', async () => {
    const chapter: TrackChapter = {
      id: 'c1',
      itemId: 'b1',
      chapterNumber: 1,
      title: 'Chapter 1',
      durationSec: 120,
      fileSizeBytes: 512,
      mimeType: 'audio/mpeg',
      source: { kind: 'opfs', path: 'books/b1/c1.mp3' },
      hasVideo: false,
      startTimeSec: 15,
      endTimeSec: 60,
      transferState: 'verified',
      updatedAt: 1000,
    };

    const readOpfs = vi
      .fn<(path: string, mime: string) => Promise<File>>()
      .mockResolvedValue(new File([new Uint8Array([1, 2, 3])], 'c1.mp3', { type: 'audio/mpeg' }));
    const createUrl = vi.fn(() => 'blob:https://app.local/1234');
    const revokeUrl = vi.fn();

    const resolved = await resolveChapterMediaSource(chapter, {
      readOpfs,
      createObjectUrl: createUrl,
      revokeObjectUrl: revokeUrl,
    });

    expect(readOpfs).toHaveBeenCalledWith('books/b1/c1.mp3', 'audio/mpeg');
    expect(resolved.url).toBe('blob:https://app.local/1234');
    expect(resolved.url.includes('#t=')).toBe(false);

    resolved.revoke();
    expect(revokeUrl).toHaveBeenCalledWith('blob:https://app.local/1234');
  });
});
