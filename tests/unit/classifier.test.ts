import { describe, expect, it } from 'vitest';
import {
  classifyImportFile,
  computeImportFingerprint,
  inferSuggestedMediaCategory,
  MAX_ZIP_ENTRY_BYTES,
  sortImportEntriesNaturally,
} from '../../src/lib/import/classifier';
import type { ScannedImportEntry } from '../../src/types/media';

describe('zero-drop import classifier & natural sorting', () => {
  it('classifies audio, video podcasts, covers, junk, and unsupported formats explicitly', () => {
    expect(classifyImportFile('__MACOSX/._01.mp3', 128)).toMatchObject({
      status: 'ignored_junk',
    });
    expect(classifyImportFile('Book/.DS_Store', 6148)).toMatchObject({
      status: 'ignored_junk',
    });
    expect(classifyImportFile('Book/readme.txt', 420)).toMatchObject({
      status: 'ignored_junk',
    });
    expect(classifyImportFile('Book/cover.jpg', 5000)).toMatchObject({
      status: 'cover_image',
      mimeType: 'image/jpeg',
    });
    expect(classifyImportFile('Book/ch1.mp3', 4096)).toMatchObject({
      status: 'ready',
      mimeType: 'audio/mpeg',
      hasVideo: false,
    });
    expect(classifyImportFile('Podcast/ep12.mp4', 8192)).toMatchObject({
      status: 'ready',
      mimeType: 'video/mp4',
      hasVideo: true,
    });
    expect(classifyImportFile('Book/legacy.ogg', 4096)).toMatchObject({
      status: 'unsupported_format',
    });
    expect(classifyImportFile('Book/audible.aax', 4096)).toMatchObject({
      status: 'unsupported_format',
    });
    expect(classifyImportFile('Book/empty.mp3', 0)).toMatchObject({
      status: 'corrupt_or_empty',
    });
    expect(classifyImportFile('Book/zipbomb.mp3', MAX_ZIP_ENTRY_BYTES + 1)).toMatchObject({
      status: 'corrupt_or_empty',
    });
  });

  it('sorts chapters naturally by track number first, then numeric filename', () => {
    const entries: ScannedImportEntry[] = [
      {
        tempId: '3',
        originalPath: 'Book/ch10.mp3',
        fileName: 'ch10.mp3',
        sizeBytes: 100,
        mimeType: 'audio/mpeg',
        status: 'ready',
        reason: null,
        detectedDiscNumber: null,
        detectedTrackNumber: null,
        detectedTitle: 'ch10',
        detectedDurationSec: 60,
        hasVideo: false,
      },
      {
        tempId: '2',
        originalPath: 'Book/ch2.mp3',
        fileName: 'ch2.mp3',
        sizeBytes: 100,
        mimeType: 'audio/mpeg',
        status: 'ready',
        reason: null,
        detectedDiscNumber: null,
        detectedTrackNumber: null,
        detectedTitle: 'ch2',
        detectedDurationSec: 60,
        hasVideo: false,
      },
      {
        tempId: '1',
        originalPath: 'Book/ch1.mp3',
        fileName: 'ch1.mp3',
        sizeBytes: 100,
        mimeType: 'audio/mpeg',
        status: 'ready',
        reason: null,
        detectedDiscNumber: null,
        detectedTrackNumber: null,
        detectedTitle: 'ch1',
        detectedDurationSec: 60,
        hasVideo: false,
      },
    ];

    const sorted = sortImportEntriesNaturally(entries);
    expect(sorted.map((e) => e.fileName)).toEqual(['ch1.mp3', 'ch2.mp3', 'ch10.mp3']);
  });

  it('falls back to natural path ordering when ID3 track tags are only partially present', () => {
    const mk = (fileName: string, track: number | null): ScannedImportEntry => ({
      tempId: fileName,
      originalPath: `Kant/${fileName}`,
      fileName,
      sizeBytes: 100,
      mimeType: 'audio/mpeg',
      status: 'ready',
      reason: null,
      detectedDiscNumber: null,
      detectedTrackNumber: track,
      detectedTitle: fileName,
      detectedDurationSec: 60,
      hasVideo: false,
    });

    // Matches real LibriVox archive where chapters 05 & 09 have ID3 track tags while 01, 02, 44 do not
    const entries = [
      mk('critique_09_kant.mp3', 9),
      mk('critique_44_kant.mp3', null),
      mk('critique_02_kant.mp3', null),
      mk('critique_05_kant.mp3', 5),
      mk('critique_01_kant.mp3', null),
    ];

    const sorted = sortImportEntriesNaturally(entries);
    expect(sorted.map((e) => e.fileName)).toEqual([
      'critique_01_kant.mp3',
      'critique_02_kant.mp3',
      'critique_05_kant.mp3',
      'critique_09_kant.mp3',
      'critique_44_kant.mp3',
    ]);
  });

  it('computes order-independent fingerprint for duplicate detection', async () => {
    const a = await computeImportFingerprint([
      { name: 'ch2.mp3', size: 200 },
      { name: 'ch1.mp3', size: 100 },
    ]);
    const b = await computeImportFingerprint([
      { name: 'ch1.mp3', size: 100 },
      { name: 'ch2.mp3', size: 200 },
    ]);
    expect(a).toBe(b);
    expect(a.length).toBeGreaterThan(16);
  });

  it('infers music under 15 minutes, audiobook at 15+ minutes or book-summary videos, and podcast for video talks', () => {
    expect(
      inferSuggestedMediaCategory({
        tracks: [{ hasVideo: false, detectedDurationSec: 278, originalPath: 'song.mp3' }],
        inferredTitle: 'Toronto 2014 (Official Audio)',
      }),
    ).toBe('music');

    expect(
      inferSuggestedMediaCategory({
        tracks: [{ hasVideo: false, detectedDurationSec: 240, originalPath: 'track.mp3' }],
        inferredTitle: 'Untitled Track',
      }),
    ).toBe('music');

    expect(
      inferSuggestedMediaCategory({
        tracks: [{ hasVideo: false, detectedDurationSec: 1200, originalPath: 'part1.mp3' }],
        inferredTitle: 'Lecture on Ethics',
      }),
    ).toBe('audiobook');

    expect(
      inferSuggestedMediaCategory({
        tracks: [
          {
            hasVideo: true,
            detectedDurationSec: 9619,
            originalPath: 'The 48 Laws of Power _ Animated Book Summary.mp4',
          },
        ],
        inferredTitle: 'The 48 Laws of Power by Robert Greene _ Animated Book Summary',
      }),
    ).toBe('audiobook');

    expect(
      inferSuggestedMediaCategory({
        tracks: [{ hasVideo: true, detectedDurationSec: 3600, originalPath: 'Interview.mp4' }],
        inferredTitle: 'Founders Talk',
      }),
    ).toBe('podcast_video');

    // Multi-track 42m music album (avg 3.5m/track) should stay Music, not flip to Audiobook
    expect(
      inferSuggestedMediaCategory({
        tracks: Array.from({ length: 12 }, (_, idx) => ({
          hasVideo: false,
          detectedDurationSec: 210,
          originalPath: `Songs/0${idx + 1} - Track ${idx + 1}.mp3`,
        })),
        inferredTitle: 'Late Night Drive',
      }),
    ).toBe('music');

    // Multi-chapter .m4b or LibriVox _64kb files stay Audiobook
    expect(
      inferSuggestedMediaCategory({
        tracks: [
          {
            hasVideo: false,
            detectedDurationSec: 360,
            originalPath: 'goodandevil_01_nietzsche_64kb.mp3',
          },
          {
            hasVideo: false,
            detectedDurationSec: 420,
            originalPath: 'goodandevil_02_nietzsche_64kb.mp3',
          },
        ],
        inferredTitle: 'Beyond Good and Evil',
      }),
    ).toBe('audiobook');
  });
});
