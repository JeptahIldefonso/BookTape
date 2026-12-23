import { BlobReader, BlobWriter, ZipWriter } from '@zip.js/zip.js';
import { describe, expect, it } from 'vitest';
import {
  commitBatchImportsToOpfs,
  commitScannedImportToOpfs,
  scanInputFiles,
} from '../../src/workers/import-ops';
import type {
  OpfsDirHandleLike,
  OpfsFileHandleLike,
  OpfsSyncHandleLike,
} from '../../src/workers/opfs-ops';

function createMemoryOpfsRoot() {
  const files = new Map<string, Uint8Array>();

  function makeFileHandle(fullPath: string): OpfsFileHandleLike {
    return {
      name: fullPath.split('/').pop() ?? fullPath,
      getFile(): Promise<File> {
        const bytes = files.get(fullPath) ?? new Uint8Array(0);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        return Promise.resolve(new File([copy], fullPath.split('/').pop() ?? 'file'));
      },
      createSyncAccessHandle(): Promise<OpfsSyncHandleLike> {
        let buffer = new Uint8Array(0);
        return Promise.resolve({
          write(data: AllowSharedBufferSource, writeOpts?: { at?: number }): number {
            const view =
              data instanceof Uint8Array
                ? data
                : ArrayBuffer.isView(data)
                  ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
                  : new Uint8Array(data);
            const at = writeOpts?.at ?? 0;
            const next = new Uint8Array(Math.max(buffer.byteLength, at + view.byteLength));
            next.set(buffer);
            next.set(view, at);
            buffer = next;
            return view.byteLength;
          },
          flush(): void {
            files.set(fullPath, new Uint8Array(buffer));
          },
          close(): void {
            files.set(fullPath, new Uint8Array(buffer));
          },
          truncate(size: number): void {
            buffer = buffer.slice(0, size);
          },
        });
      },
      move(newName: string): Promise<void> {
        const existing = files.get(fullPath) ?? new Uint8Array(0);
        const dirPrefix = fullPath.includes('/')
          ? fullPath.slice(0, fullPath.lastIndexOf('/') + 1)
          : '';
        files.delete(fullPath);
        files.set(`${dirPrefix}${newName}`, existing);
        return Promise.resolve();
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
      removeEntry(name: string): Promise<void> {
        files.delete(prefix ? `${prefix}/${name}` : name);
        return Promise.resolve();
      },
    };
  }

  return { root: makeDirHandle(''), files };
}

async function makeTestAudiobookZip(): Promise<File> {
  const writer = new ZipWriter(new BlobWriter('application/zip'));
  await writer.add('__MACOSX/._01.mp3', new BlobReader(new Blob([new Uint8Array([1, 2, 3])])));
  await writer.add('MyBook/10_Final.mp3', new BlobReader(new Blob([new Uint8Array(64).fill(10)])));
  await writer.add('MyBook/02_Middle.mp3', new BlobReader(new Blob([new Uint8Array(64).fill(2)])));
  await writer.add('MyBook/01_Start.mp3', new BlobReader(new Blob([new Uint8Array(64).fill(1)])));
  await writer.add('MyBook/bonus.ogg', new BlobReader(new Blob([new Uint8Array(32).fill(9)])));
  await writer.add('MyBook/cover.jpg', new BlobReader(new Blob([new Uint8Array([0xff, 0xd8, 0xff])])));
  const zipBlob = await writer.close();
  return new File([zipBlob], 'MyBook.zip', { type: 'application/zip' });
}

describe('streaming ZIP scan & OPFS commit', () => {
  it('scans ZIP without dropping or hiding entries and transfers ordered extensioned files', async () => {
    const zipFile = await makeTestAudiobookZip();
    const scanned = await scanInputFiles([zipFile], {
      existingFingerprints: new Map(),
      skipCoverResize: true,
    });

    expect(scanned.report.readyTracks.map((t) => t.fileName)).toEqual([
      '01_Start.mp3',
      '02_Middle.mp3',
      '10_Final.mp3',
    ]);
    expect(scanned.report.ignoredOrUnsupported.map((e) => e.fileName)).toEqual(
      expect.arrayContaining(['._01.mp3', 'bonus.ogg']),
    );
    expect(scanned.report.suggestedTitle).toBe('MyBook');

    const { root, files } = createMemoryOpfsRoot();
    const committed = await commitScannedImportToOpfs({
      root,
      scan: scanned,
      itemId: 'book-zip-1',
      title: 'MyBook',
      author: 'Jane Doe',
      year: 2024,
      mediaCategory: 'audiobook',
      orderedTempIds: scanned.report.readyTracks.map((t) => t.tempId),
    });

    expect(committed.chapters).toHaveLength(3);
    expect(committed.chapters.every((ch) => ch.source.kind === 'opfs' && ch.source.path.endsWith('.mp3'))).toBe(true);
    expect(committed.chapters.every((ch) => ch.transferState === 'verified')).toBe(true);
    expect(files.has('books/book-zip-1/cover.jpg')).toBe(true);
  });

  it('splits folder/loose audio files individually as audiobooks while keeping audiobook ZIP chapters grouped cleanly', async () => {
    // 10 MPEG-1 Layer III frames (~0.26s)
    const mp3Bytes = new Uint8Array(417 * 10);
    for (let i = 0; i < 10; i += 1) {
      const o = i * 417;
      mp3Bytes[o] = 0xff;
      mp3Bytes[o + 1] = 0xfb;
      mp3Bytes[o + 2] = 0x90;
      mp3Bytes[o + 3] = 0x00;
    }

    const clip1 = new File([mp3Bytes], 'Marcus Aurelius - Meditations Part 1.mp3', {
      type: 'audio/mpeg',
    });
    const clip2 = new File([mp3Bytes], 'Seneca - Letters on Ethics.mp3', { type: 'audio/mpeg' });
    const bookZip = await makeTestAudiobookZip();

    // Standalone multi-file audio selection recommends 'split' into separate Audiobook items
    const scannedClipsOnly = await scanInputFiles([clip1, clip2], {
      existingFingerprints: new Map(),
      relativePaths: [
        'Audio/Marcus Aurelius - Meditations Part 1.mp3',
        'Audio/Seneca - Letters on Ethics.mp3',
      ],
      skipCoverResize: true,
    });
    expect(scannedClipsOnly.report.recommendedMode).toBe('split');
    expect(scannedClipsOnly.report.groups).toHaveLength(2);
    expect(scannedClipsOnly.report.groups.every((g) => g.mediaCategory === 'audiobook')).toBe(true);
    expect(scannedClipsOnly.report.groups.map((g) => g.title)).toEqual([
      'Meditations Part 1',
      'Letters on Ethics',
    ]);
    expect(scannedClipsOnly.report.groups.map((g) => g.author)).toEqual([
      'Marcus Aurelius',
      'Seneca',
    ]);

    // Mixed selection (audiobook ZIP + loose audio files) keeps ZIP chapters together while splitting loose files
    const scannedMixed = await scanInputFiles([bookZip, clip1, clip2], {
      existingFingerprints: new Map(),
      skipCoverResize: true,
    });
    expect(scannedMixed.report.recommendedMode).toBe('split');
    expect(scannedMixed.report.groups).toHaveLength(3);
    const zipGroup = scannedMixed.report.groups.find((g) => g.isFromZip);
    expect(zipGroup?.trackTempIds).toHaveLength(3);

    const { root } = createMemoryOpfsRoot();
    const committedBatch = await commitBatchImportsToOpfs({
      root,
      scan: scannedMixed,
      specs: scannedMixed.report.groups.map((grp, i) => ({
        itemId: `batch-${i + 1}`,
        title: grp.title,
        author: grp.author,
        year: grp.year,
        mediaCategory: grp.mediaCategory,
        orderedTempIds: grp.trackTempIds,
        fingerprint: grp.fingerprint,
      })),
    });

    expect(committedBatch).toHaveLength(3);
    expect(committedBatch.every((r) => r.item.mediaCategory === 'audiobook')).toBe(true);
    expect(committedBatch.find((r) => r.chapters.length === 3)?.item.title).toBe('MyBook');
    expect(committedBatch.filter((r) => r.chapters.length === 1)).toHaveLength(2);
  });
});
