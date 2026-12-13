import { describe, expect, it, vi } from 'vitest';
import {
  advanceShuffle,
  createShuffleSession,
  jumpShuffleToIndex,
  MAX_SHUFFLE_HISTORY,
  peekNextShuffleIndex,
  stepBackShuffle,
} from '../../src/lib/player/shuffle';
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

describe('24/7 CSPRNG shuffle bag mechanism', () => {
  it('plays every track once per cycle without seam repeats and bounds history over 1000+ tracks', () => {
    const n = 12;
    let session = createShuffleSession(n, 3);
    const played: number[] = [3];
    let prev = 3;

    // Simulate 1,200 consecutive track transitions (100 full 24/7 cycles)
    for (let step = 0; step < 1200; step += 1) {
      const peeked = peekNextShuffleIndex(session);
      const advanced = advanceShuffle(session);
      expect(advanced).not.toBeNull();
      if (!advanced) return;

      expect(peeked).toBe(advanced.nextIndex);
      expect(advanced.nextIndex).not.toBe(prev);
      expect(advanced.session.history.length).toBeLessThanOrEqual(MAX_SHUFFLE_HISTORY);

      played.push(advanced.nextIndex);
      prev = advanced.nextIndex;
      session = advanced.session;
    }

    // First cycle (first 12 played tracks) contains every index 0..11 exactly once
    expect(new Set(played.slice(0, n)).size).toBe(n);

    // Every subsequent complete cycle of 12 tracks covers all 12 songs with no mid-round duplicates
    for (let offset = n; offset + n <= played.length; offset += n) {
      const cycle = played.slice(offset, offset + n);
      expect(new Set(cycle).size).toBe(n);
    }

    // Re-shuffles produce fresh non-repeating orders across rounds rather than looping a fixed list
    const c1 = played.slice(0, n).join(',');
    const c2 = played.slice(n, n * 2).join(',');
    const c3 = played.slice(n * 2, n * 3).join(',');
    expect(new Set([c1, c2, c3]).size).toBeGreaterThan(1);
  });

  it('walks backward through exact shuffled history and removes manually jumped tracks from current deck', () => {
    let session = createShuffleSession(6, 0);
    const s1 = advanceShuffle(session);
    expect(s1).not.toBeNull();
    if (!s1) return;
    session = s1.session;
    const secondPlayed = s1.nextIndex;

    const s2 = advanceShuffle(session);
    expect(s2).not.toBeNull();
    if (!s2) return;
    session = s2.session;
    const thirdPlayed = s2.nextIndex;

    const back1 = stepBackShuffle(session);
    expect(back1?.prevIndex).toBe(secondPlayed);
    const back2 = back1 ? stepBackShuffle(back1.session) : null;
    expect(back2?.prevIndex).toBe(0);
    expect(back2 ? stepBackShuffle(back2.session) : null).toBeNull();

    // Jumping directly removes target from upcoming deck so it will not repeat immediately in this round
    const remainingTarget = session.deck.find((idx) => idx !== thirdPlayed) ?? 1;
    const jumped = jumpShuffleToIndex(session, remainingTarget);
    expect(jumped.deck.includes(remainingTarget)).toBe(false);
  });
});
