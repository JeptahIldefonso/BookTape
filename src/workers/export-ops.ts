import { BlobReader, TextReader, Writer, ZipWriter } from '@zip.js/zip.js';
import { sanitizeExportFilename } from '../lib/export/device-export';
import { getExtension } from '../lib/import/classifier';
import { isLocalMediaSource, type LibraryItem, type PlaybackProgress, type TrackChapter } from '../types/media';
import { readTypedOpfsFile, type OpfsDirHandleLike } from './opfs-ops';

const BLOB_FLUSH_THRESHOLD_BYTES = 16 * 1024 * 1024;

/**
 * Avoids zip.js BlobWriter's internal `new Response(stream).blob()`, which fails with
 * `TypeError: Failed to fetch` (aborted as `undefined`) in Chromium when OPFS already holds
 * large media archives. Flushes 16 MiB chunks into native Blob segments to keep JS heap flat.
 */
class ChunkedBlobWriter extends Writer<Blob> {
  private pendingChunks: BlobPart[] = [];
  private pendingBytes = 0;
  private blobParts: Blob[] = [];
  private resultBlob: Blob | null = null;
  private readonly mimeType: string;

  constructor(mimeType: string) {
    super();
    this.mimeType = mimeType;
  }

  override writeUint8Array(chunk: Uint8Array): void {
    if (chunk.byteLength === 0) return;
    const copy = new Uint8Array(chunk.byteLength);
    copy.set(chunk);
    this.pendingChunks.push(copy);
    this.pendingBytes += copy.byteLength;
    this.size += copy.byteLength;
    if (this.pendingBytes >= BLOB_FLUSH_THRESHOLD_BYTES) {
      this.blobParts.push(new Blob(this.pendingChunks));
      this.pendingChunks = [];
      this.pendingBytes = 0;
    }
  }

  override getData(): Promise<Blob> {
    if (!this.resultBlob) {
      if (this.pendingChunks.length > 0) {
        this.blobParts.push(new Blob(this.pendingChunks));
        this.pendingChunks = [];
        this.pendingBytes = 0;
      }
      this.resultBlob = new Blob(this.blobParts, { type: this.mimeType });
      this.blobParts = [];
    }
    return Promise.resolve(this.resultBlob);
  }
}

export async function buildPortableBookZip(
  root: OpfsDirHandleLike,
  item: LibraryItem,
  chapters: TrackChapter[],
  progress?: PlaybackProgress | null,
): Promise<File> {
  const writer = new ZipWriter(new ChunkedBlobWriter('application/zip'), { level: 0 });
  const safeBookName = sanitizeExportFilename(item.title);
  let closed = false;
  let step = 'manifest';

  try {
    const manifest = {
      title: item.title,
      author: item.author,
      narrator: item.narrator,
      year: item.year,
      mediaCategory: item.mediaCategory,
      completionState: item.completionState,
      progress: progress
        ? {
            chapterNumber: progress.chapterNumber,
            positionSec: progress.positionSec,
            playbackRate: progress.playbackRate,
            completedChapterIds: progress.completedChapterIds,
          }
        : null,
    };
    await writer.add('book.json', new TextReader(JSON.stringify(manifest, null, 2)), { level: 0 });

    if (item.coverSource && isLocalMediaSource(item.coverSource)) {
      step = 'cover';
      try {
        const mime = item.coverSource.mimeType ?? item.coverMimeType ?? 'image/jpeg';
        const coverFile = await readTypedOpfsFile(root, item.coverSource.path, mime);
        const coverExt = getExtension(item.coverSource.path) || '.jpg';
        await writer.add(`cover${coverExt}`, new BlobReader(coverFile), { level: 0 });
      } catch {
        // Ignore missing optional cover file
      }
    }

    const packedPaths = new Set<string>();
    const usedEntryNames = new Set<string>();
    const ordered = [...chapters].sort((a, b) => a.chapterNumber - b.chapterNumber);

    for (const ch of ordered) {
      if (!isLocalMediaSource(ch.source)) continue;
      if (packedPaths.has(ch.source.path)) continue;
      packedPaths.add(ch.source.path);

      step = `read:${ch.source.path}`;
      const file = await readTypedOpfsFile(root, ch.source.path, ch.source.mimeType ?? ch.mimeType);
      const ext = getExtension(ch.source.path) || '.mp3';
      const baseEntry = `${String(ch.chapterNumber).padStart(2, '0')}_${sanitizeExportFilename(ch.title)}`;
      let entryName = `${baseEntry}${ext}`;
      let suffix = 2;
      while (usedEntryNames.has(entryName.toLowerCase())) {
        entryName = `${baseEntry}_${suffix}${ext}`;
        suffix += 1;
      }
      usedEntryNames.add(entryName.toLowerCase());
      step = `add:${entryName}`;
      await writer.add(entryName, new BlobReader(file), { level: 0 });
    }

    step = 'writer.close';
    const zipBlob = await writer.close();
    closed = true;
    step = 'newFile';
    return new File([zipBlob], `${safeBookName}.zip`, { type: 'application/zip' });
  } catch (err) {
    throw err instanceof Error ? err : new Error(`ZIP export failed during ${step} (${String(err)})`);
  } finally {
    if (!closed) {
      await writer.close().catch(() => {});
    }
  }
}
