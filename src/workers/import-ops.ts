import {
  BlobReader,
  BlobWriter,
  TextWriter,
  ZipReader,
  type FileEntry,
} from '@zip.js/zip.js';
import { parseBlob, type IAudioMetadata } from 'music-metadata';
import {
  classifyImportFile,
  computeImportFingerprint,
  getBaseName,
  MAX_ZIP_ENTRY_BYTES,
  sortImportEntriesNaturally,
  stripFileExtension,
} from '../lib/import/classifier';
import type {
  ImportScanReport,
  LibraryItem,
  MediaCategory,
  ScannedImportEntry,
  TrackChapter,
} from '../types/media';
import { writeStreamAtomicSync, type OpfsDirHandleLike } from './opfs-ops';

export interface PortableBookManifest {
  title?: string;
  author?: string;
  narrator?: string | null;
  year?: number | null;
  mediaCategory?: MediaCategory;
}

export interface StagedTrackSource {
  entry: ScannedImportEntry;
  extension: string;
  virtualChapters: Array<{ title: string; startTimeSec: number; endTimeSec: number }>;
  readStream: () => Promise<{ stream: ReadableStream<Uint8Array>; done: Promise<void> }>;
}

export interface ScannedImportSession {
  report: ImportScanReport;
  stagedTracks: Map<string, StagedTrackSource>;
  coverBytes: Uint8Array | null;
  coverMimeType: string | null;
  fingerprint: string;
  cleanup: () => Promise<void>;
}

export interface ScanOptions {
  existingFingerprints: Map<string, string>; // fingerprint -> itemId
  skipCoverResize?: boolean;
}

export interface CommitImportArgs {
  root: OpfsDirHandleLike;
  scan: ScannedImportSession;
  itemId: string;
  title: string;
  author: string;
  year: number | null;
  mediaCategory: MediaCategory;
  orderedTempIds: string[];
  verifiedTrackIds?: Set<string>;
  onProgress?: (progress: {
    completedCount: number;
    totalCount: number;
    currentFileName: string;
    bytesWritten: number;
    totalBytes: number;
  }) => void;
}

function isZipFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.zip') ||
    file.type === 'application/zip' ||
    file.type === 'application/x-zip-compressed'
  );
}

async function parseMetadataLazy(blob: Blob): Promise<IAudioMetadata | null> {
  try {
    const firstPass = await parseBlob(blob, {
      duration: false,
      estimateCbrDuration: true,
      includeChapters: true,
    });
    if (firstPass.format.duration && firstPass.format.duration > 0) {
      return firstPass;
    }
    // Only scan full file when header/CBR duration is missing and file size is safe
    if (blob.size <= 32 * 1024 * 1024) {
      return await parseBlob(blob, {
        duration: true,
        includeChapters: true,
      });
    }
    return firstPass;
  } catch {
    return null;
  }
}

export async function resizeCoverToJpeg(
  coverBlob: Blob,
  skipResize = false,
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  if (skipResize || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
    return {
      bytes: new Uint8Array(await coverBlob.arrayBuffer()),
      mimeType: coverBlob.type || 'image/jpeg',
    };
  }

  try {
    const bitmap = await createImageBitmap(coverBlob);
    const maxDim = 512;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return {
        bytes: new Uint8Array(await coverBlob.arrayBuffer()),
        mimeType: coverBlob.type || 'image/jpeg',
      };
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    // Standardize strictly on image/jpeg (Safari silently falls back to huge PNG for image/webp)
    const jpegBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
    return {
      bytes: new Uint8Array(await jpegBlob.arrayBuffer()),
      mimeType: jpegBlob.type || 'image/jpeg',
    };
  } catch {
    return {
      bytes: new Uint8Array(await coverBlob.arrayBuffer()),
      mimeType: coverBlob.type || 'image/jpeg',
    };
  }
}

function bytesToReadableStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

function makeZipEntryStream(entry: FileEntry): {
  stream: ReadableStream<Uint8Array>;
  done: Promise<void>;
} {
  const transform = new TransformStream<Uint8Array, Uint8Array>();
  const done = entry.getData(transform.writable).then(() => undefined);
  return { stream: transform.readable, done };
}

function inferTitleFromZipOrFiles(files: File[], readyPaths: string[]): string {
  const firstZip = files.find((f) => isZipFile(f));
  if (firstZip) {
    return stripFileExtension(firstZip.name);
  }
  const firstPath = readyPaths[0];
  if (firstPath) {
    const parts = firstPath.replaceAll('\\', '/').split('/').filter(Boolean);
    if (parts.length > 1 && parts[0]) {
      return parts[0];
    }
    return stripFileExtension(getBaseName(firstPath));
  }
  return 'Untitled Audiobook';
}

export async function scanInputFiles(
  files: File[],
  options: ScanOptions,
): Promise<ScannedImportSession> {
  const scanId = crypto.randomUUID();
  const stagedTracks = new Map<string, StagedTrackSource>();
  const readyEntries: ScannedImportEntry[] = [];
  const ignoredOrUnsupported: ScannedImportEntry[] = [];
  const openReaders: Array<ZipReader<Blob>> = [];

  let manifest: PortableBookManifest | null = null;
  let coverBlobCandidate: Blob | null = null;
  let suggestedTitle: string | null = null;
  let suggestedAuthor: string | null = null;
  let suggestedYear: number | null = null;
  let totalEntriesScanned = 0;

  async function processMediaSource(params: {
    originalPath: string;
    sizeBytes: number;
    readSampleBlob: () => Promise<Blob>;
    readStream: () => Promise<{ stream: ReadableStream<Uint8Array>; done: Promise<void> }>;
  }) {
    totalEntriesScanned += 1;
    const classification = classifyImportFile(params.originalPath, params.sizeBytes);
    const tempId = crypto.randomUUID();

    if (classification.status === 'cover_image') {
      if (!coverBlobCandidate) {
        coverBlobCandidate = await params.readSampleBlob();
      }
      return;
    }

    if (classification.status !== 'ready') {
      ignoredOrUnsupported.push({
        tempId,
        originalPath: params.originalPath,
        fileName: classification.fileName,
        sizeBytes: params.sizeBytes,
        mimeType: classification.mimeType,
        status: classification.status,
        reason: classification.reason,
        detectedTrackNumber: null,
        detectedTitle: null,
        detectedDurationSec: null,
        hasVideo: false,
      });
      return;
    }

    // Read small metadata slice or blob for ID3/MP4 inspection (max 16 MB if standalone, full entry if inside ZIP)
    const sampleBlob = await params.readSampleBlob();
    const meta = await parseMetadataLazy(sampleBlob);

    if (meta?.common.album && !suggestedTitle) {
      suggestedTitle = meta.common.album;
    }
    if ((meta?.common.albumArtist || meta?.common.artist) && !suggestedAuthor) {
      suggestedAuthor = meta.common.albumArtist ?? meta.common.artist ?? null;
    }
    if (meta?.common.year && !suggestedYear) {
      suggestedYear = meta.common.year;
    }
    if (!coverBlobCandidate && meta?.common.picture?.[0]) {
      const pic = meta.common.picture[0];
      const picBytes = new Uint8Array(pic.data.byteLength);
      picBytes.set(pic.data);
      coverBlobCandidate = new Blob([picBytes], { type: pic.format });
    }

    const totalDur = meta?.format.duration ?? 0;
    const m4bChapters: Array<{ title: string; startTimeSec: number; endTimeSec: number }> = [];
    if (meta?.common.chapters && meta.common.chapters.length > 1 && totalDur > 0) {
      for (let i = 0; i < meta.common.chapters.length; i += 1) {
        const ch = meta.common.chapters[i];
        if (!ch) continue;
        const scale = ch.timeScale ?? 1;
        const startSec = ch.start / scale;
        const nextCh = meta.common.chapters[i + 1];
        const endSec =
          ch.end !== undefined
            ? ch.end / scale
            : nextCh
              ? nextCh.start / (nextCh.timeScale ?? 1)
              : totalDur;
        m4bChapters.push({
          title: ch.title || `Chapter ${i + 1}`,
          startTimeSec: startSec,
          endTimeSec: Math.max(startSec, endSec),
        });
      }
    }

    const entry: ScannedImportEntry = {
      tempId,
      originalPath: params.originalPath,
      fileName: classification.fileName,
      sizeBytes: params.sizeBytes,
      mimeType: classification.mimeType,
      status: 'ready',
      reason: null,
      detectedTrackNumber: meta?.common.trackNumber ?? null,
      detectedTitle: meta?.common.title ?? stripFileExtension(classification.fileName),
      detectedDurationSec: totalDur > 0 ? Math.round(totalDur) : null,
      hasVideo: classification.hasVideo,
    };

    readyEntries.push(entry);
    stagedTracks.set(tempId, {
      entry,
      extension: classification.extension,
      virtualChapters: m4bChapters,
      readStream: params.readStream,
    });
  }

  for (const file of files) {
    if (isZipFile(file)) {
      const zipReader = new ZipReader(new BlobReader(file));
      openReaders.push(zipReader);
      const entries = await zipReader.getEntries();

      for (const zipEntry of entries) {
        if (zipEntry.directory) continue;
        if (getBaseName(zipEntry.filename) === 'book.json') {
          try {
            const rawJson = await zipEntry.getData(new TextWriter());
            manifest = JSON.parse(rawJson) as PortableBookManifest;
          } catch {
            // Ignore malformed companion JSON
          }
          continue;
        }
        if (zipEntry.uncompressedSize > MAX_ZIP_ENTRY_BYTES) {
          totalEntriesScanned += 1;
          ignoredOrUnsupported.push({
            tempId: crypto.randomUUID(),
            originalPath: zipEntry.filename,
            fileName: getBaseName(zipEntry.filename),
            sizeBytes: zipEntry.uncompressedSize,
            mimeType: 'application/octet-stream',
            status: 'corrupt_or_empty',
            reason: 'Entry exceeds 1.5 GiB safety ceiling.',
            detectedTrackNumber: null,
            detectedTitle: null,
            detectedDurationSec: null,
            hasVideo: false,
          });
          continue;
        }

        await processMediaSource({
          originalPath: zipEntry.filename,
          sizeBytes: zipEntry.uncompressedSize,
          readSampleBlob: () => zipEntry.getData(new BlobWriter()),
          readStream: () => Promise.resolve(makeZipEntryStream(zipEntry)),
        });
      }
    } else {
      await processMediaSource({
        originalPath: file.name,
        sizeBytes: file.size,
        readSampleBlob: () => Promise.resolve(file),
        readStream: async () => ({
          stream:
            typeof file.stream === 'function'
              ? file.stream()
              : bytesToReadableStream(new Uint8Array(await file.arrayBuffer())),
          done: Promise.resolve(),
        }),
      });
    }
  }

  const sortedReady = sortImportEntriesNaturally(readyEntries);
  const fingerprint = await computeImportFingerprint(
    sortedReady.map((r) => ({ name: r.fileName, size: r.sizeBytes })),
  );
  const duplicateItemId = options.existingFingerprints.get(fingerprint) ?? null;

  let coverBytes: Uint8Array | null = null;
  let coverMimeType: string | null = null;
  if (coverBlobCandidate) {
    const resized = await resizeCoverToJpeg(coverBlobCandidate, options.skipCoverResize);
    coverBytes = resized.bytes;
    coverMimeType = resized.mimeType;
  }

  const anyVideo = sortedReady.some((t) => t.hasVideo);
  const suggestedCategory: MediaCategory =
    manifest?.mediaCategory ?? (anyVideo ? 'podcast_video' : 'audiobook');

  const report: ImportScanReport = {
    scanId,
    suggestedTitle:
      manifest?.title ??
      suggestedTitle ??
      inferTitleFromZipOrFiles(
        files,
        sortedReady.map((r) => r.originalPath),
      ),
    suggestedAuthor: manifest?.author ?? suggestedAuthor ?? 'Unknown Author',
    suggestedYear: manifest?.year ?? suggestedYear ?? null,
    suggestedCategory,
    coverPreviewBlobUrl: null,
    totalEntriesScanned,
    readyTracks: sortedReady,
    ignoredOrUnsupported,
    duplicateItemId,
  };

  return {
    report,
    stagedTracks,
    coverBytes,
    coverMimeType,
    fingerprint,
    cleanup: async () => {
      for (const reader of openReaders) {
        await reader.close();
      }
    },
  };
}

export async function commitScannedImportToOpfs(
  args: CommitImportArgs,
): Promise<{ item: LibraryItem; chapters: TrackChapter[] }> {
  const { root, scan, itemId, orderedTempIds, verifiedTrackIds, onProgress } = args;
  const now = Date.now();

  let coverSource: LibraryItem['coverSource'] = null;
  if (scan.coverBytes && scan.coverBytes.byteLength > 0) {
    const coverPath = `books/${itemId}/cover.jpg`;
    const copy = new Uint8Array(scan.coverBytes.byteLength);
    copy.set(scan.coverBytes);
    await writeStreamAtomicSync(root, coverPath, bytesToReadableStream(copy), copy.byteLength);
    coverSource = { kind: 'opfs', path: coverPath };
  }

  const chapters: TrackChapter[] = [];
  let runningChapterNum = 1;
  let totalDurationSec = 0;

  for (let i = 0; i < orderedTempIds.length; i += 1) {
    const tempId = orderedTempIds[i];
    if (!tempId) continue;
    const staged = scan.stagedTracks.get(tempId);
    if (!staged) continue;

    const fileOpfsPath = `books/${itemId}/${tempId}${staged.extension}`;
    if (!verifiedTrackIds?.has(tempId)) {
      const { stream, done } = await staged.readStream();
      await Promise.all([
        writeStreamAtomicSync(
          root,
          fileOpfsPath,
          stream,
          staged.entry.sizeBytes,
          (bytesWritten) => {
            onProgress?.({
              completedCount: i,
              totalCount: orderedTempIds.length,
              currentFileName: staged.entry.fileName,
              bytesWritten,
              totalBytes: staged.entry.sizeBytes,
            });
          },
        ),
        done,
      ]);
    }

    if (staged.virtualChapters.length > 1) {
      for (const vc of staged.virtualChapters) {
        const dur = Math.max(1, Math.round(vc.endTimeSec - vc.startTimeSec));
        totalDurationSec += dur;
        chapters.push({
          id: `${tempId}-part-${runningChapterNum}`,
          itemId,
          chapterNumber: runningChapterNum,
          title: vc.title,
          durationSec: dur,
          fileSizeBytes: staged.entry.sizeBytes,
          mimeType: staged.entry.mimeType,
          source: { kind: 'opfs', path: fileOpfsPath },
          hasVideo: staged.entry.hasVideo,
          startTimeSec: vc.startTimeSec,
          endTimeSec: vc.endTimeSec,
          transferState: 'verified',
          updatedAt: now,
        });
        runningChapterNum += 1;
      }
    } else {
      const dur = staged.entry.detectedDurationSec ?? 0;
      totalDurationSec += dur;
      chapters.push({
        id: tempId,
        itemId,
        chapterNumber: runningChapterNum,
        title: staged.entry.detectedTitle ?? stripFileExtension(staged.entry.fileName),
        durationSec: dur,
        fileSizeBytes: staged.entry.sizeBytes,
        mimeType: staged.entry.mimeType,
        source: { kind: 'opfs', path: fileOpfsPath },
        hasVideo: staged.entry.hasVideo,
        startTimeSec: null,
        endTimeSec: null,
        transferState: 'verified',
        updatedAt: now,
      });
      runningChapterNum += 1;
    }

    onProgress?.({
      completedCount: i + 1,
      totalCount: orderedTempIds.length,
      currentFileName: staged.entry.fileName,
      bytesWritten: staged.entry.sizeBytes,
      totalBytes: staged.entry.sizeBytes,
    });
  }

  const item: LibraryItem = {
    id: itemId,
    sourceType: 'local_import',
    mediaCategory: args.mediaCategory,
    title: args.title.trim() || 'Untitled Audiobook',
    author: args.author.trim() || 'Unknown Author',
    narrator: null,
    year: args.year,
    description: '',
    coverSource,
    coverMimeType: coverSource ? 'image/jpeg' : null,
    totalDurationSec,
    chapterCount: chapters.length,
    fingerprint: scan.fingerprint,
    completionState: 'not_started',
    createdAt: now,
    updatedAt: now,
  };

  return { item, chapters };
}
