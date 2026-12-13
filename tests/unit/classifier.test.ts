import { describe, expect, it } from 'vitest';
import {
  classifyImportFile,
  computeImportFingerprint,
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
});
