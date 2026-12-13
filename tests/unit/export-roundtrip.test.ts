import { describe, expect, it, vi } from 'vitest';
import { deliverFileToDevice } from '../../src/lib/export/device-export';
import type { LibraryItem, TrackChapter } from '../../src/types/media';
import { buildPortableBookZip } from '../../src/workers/export-ops';
import { scanInputFiles } from '../../src/workers/import-ops';
import type {
  OpfsDirHandleLike,
  OpfsFileHandleLike,
  OpfsSyncHandleLike,
} from '../../src/workers/opfs-ops';

function createMemoryOpfs(seed: Record<string, Uint8Array>): OpfsDirHandleLike {
  const files = new Map<string, Uint8Array>(Object.entries(seed));

  function makeFileHandle(fullPath: string): OpfsFileHandleLike {
    return {
      name: fullPath.split('/').pop() ?? fullPath,
      getFile(): Promise<File> {
        const bytes = files.get(fullPath);
        if (!bytes) {
          const err = new Error('Missing');
          err.name = 'NotFoundError';
          return Promise.reject(err);
        }
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        return Promise.resolve(new File([copy], fullPath.split('/').pop() ?? 'file'));
      },
      createSyncAccessHandle(): Promise<OpfsSyncHandleLike> {
        return Promise.reject(new Error('Unused'));
      },
    };
  }

  function makeDirHandle(prefix: string): OpfsDirHandleLike {
    return {
      getDirectoryHandle(name: string): Promise<OpfsDirHandleLike> {
        return Promise.resolve(makeDirHandle(prefix ? `${prefix}/${name}` : name));
      },
      getFileHandle(name: string): Promise<OpfsFileHandleLike> {
        return Promise.resolve(makeFileHandle(prefix ? `${prefix}/${name}` : name));
      },
      removeEntry(): Promise<void> {
        return Promise.resolve();
      },
    };
  }

  return makeDirHandle('');
}

describe('streaming ZIP export & portable round-trip', () => {
  it('packs chapters, cover, and book.json with level 0 store and re-imports cleanly', async () => {
    const item: LibraryItem = {
      id: 'exp-1',
      sourceType: 'local_import',
      mediaCategory: 'audiobook',
      title: 'Treasure Island',
      author: 'Robert Louis Stevenson',
      narrator: null,
      year: 1883,
      description: '',
      coverSource: { kind: 'opfs', path: 'books/exp-1/cover.jpg' },
      coverMimeType: 'image/jpeg',
      totalDurationSec: 240,
      chapterCount: 2,
      fingerprint: 'fp-treasure',
      completionState: 'in_progress',
      createdAt: 1000,
      updatedAt: 2000,
    };

    const chapters: TrackChapter[] = [
      {
        id: 'ch-1',
        itemId: 'exp-1',
        chapterNumber: 1,
        title: 'The Old Sea Dog',
        durationSec: 120,
        fileSizeBytes: 64,
        mimeType: 'audio/mpeg',
        source: { kind: 'opfs', path: 'books/exp-1/ch-1.mp3' },
        hasVideo: false,
        startTimeSec: null,
        endTimeSec: null,
        transferState: 'verified',
        updatedAt: 2000,
      },
      {
        id: 'ch-2',
        itemId: 'exp-1',
        chapterNumber: 2,
        title: 'Black Dog Appears',
        durationSec: 120,
        fileSizeBytes: 64,
        mimeType: 'audio/mpeg',
        source: { kind: 'opfs', path: 'books/exp-1/ch-2.mp3' },
        hasVideo: false,
        startTimeSec: null,
        endTimeSec: null,
        transferState: 'verified',
        updatedAt: 2000,
      },
    ];

    const root = createMemoryOpfs({
      'books/exp-1/ch-1.mp3': new Uint8Array(64).fill(1),
      'books/exp-1/ch-2.mp3': new Uint8Array(64).fill(2),
      'books/exp-1/cover.jpg': new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
    });

    const exportedZip = await buildPortableBookZip(root, item, chapters);
    expect(exportedZip.name).toBe('Treasure Island.zip');
    expect(exportedZip.type).toBe('application/zip');

    const reScanned = await scanInputFiles([exportedZip], {
      existingFingerprints: new Map(),
      skipCoverResize: true,
    });

    expect(reScanned.report.suggestedTitle).toBe('Treasure Island');
    expect(reScanned.report.suggestedAuthor).toBe('Robert Louis Stevenson');
    expect(reScanned.report.suggestedYear).toBe(1883);
    expect(reScanned.report.readyTracks).toHaveLength(2);
    expect(reScanned.report.ignoredOrUnsupported).toEqual([]);
  });

  it('uses navigator.share on iOS when supported and falls back to anchor download on desktop', async () => {
    const sample = new File([new Uint8Array([1, 2, 3])], 'chapter1.mp3', { type: 'audio/mpeg' });
    const shareFn = vi.fn().mockResolvedValue(undefined);

    const methodIos = await deliverFileToDevice(sample, {
      isIosDevice: true,
      canShare: () => true,
      share: shareFn,
      triggerDownload: vi.fn(),
    });
    expect(methodIos).toBe('share');
    expect(shareFn).toHaveBeenCalledTimes(1);

    const anchorDownload = vi.fn();
    const methodDesktop = await deliverFileToDevice(sample, {
      isIosDevice: false,
      canShare: () => true,
      share: vi.fn(),
      triggerDownload: anchorDownload,
    });
    expect(methodDesktop).toBe('download');
    expect(anchorDownload).toHaveBeenCalledWith(sample);
  });
});
