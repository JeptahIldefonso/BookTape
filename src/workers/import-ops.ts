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
  inferSuggestedMediaCategory,
  MAX_ZIP_ENTRY_BYTES,
  sortImportEntriesNaturally,
  stripFileExtension,
} from '../lib/import/classifier';
import { createSafeId } from '../lib/storage/id';
import type {
  CompletionState,
  ImportScanReport,
  LibraryItem,
  MediaCategory,
  PlaybackProgress,
  ScannedImportEntry,
  TrackChapter,
} from '../types/media';
import { writeStreamAtomicSync, type OpfsDirHandleLike } from './opfs-ops';

export const MAX_TOTAL_ARCHIVE_BYTES = 4 * 1024 * 1024 * 1024; // 4 GiB aggregate ZIP ceiling
const HEADER_SAMPLE_CAP_BYTES = 512 * 1024; // 512 KB header sample for large ZIP entries

export interface PortableBookManifest {
  title?: string;
  author?: string;
  narrator?: string | null;
  year?: number | null;
  mediaCategory?: MediaCategory;
  completionState?: CompletionState;
  progress?: Pick<
    PlaybackProgress,
    'chapterNumber' | 'positionSec' | 'playbackRate' | 'completedChapterIds'
  > | null;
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
  manifest: PortableBookManifest | null;
  cleanup: () => Promise<void>;
}

export interface ScanOptions {
  existingFingerprints: Map<string, string>;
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
  skipCoverWrite?: boolean;
  verifiedTrackIds?: Set<string>;
  onChapterVerified?: (tempId: string) => void;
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

function bytesToReadableStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

function mimeToImageExtension(mimeType: string): string {
  if (mimeType === 'image/png') return '.png';
  if (mimeType === 'image/webp') return '.webp';
  return '.jpg';
}

async function readZipEntryHeaderSample(zipEntry: FileEntry): Promise<Blob> {
  if (zipEntry.uncompressedSize <= 4 * 1024 * 1024) {
    return zipEntry.getData(new BlobWriter());
  }

  // Cap large ZIP metadata sampling at 512 KB via AbortController to prevent multi-hundred-MB RAM spikes
  const controller = new AbortController();
  const chunks: Uint8Array[] = [];
  let collected = 0;

  const sink = new WritableStream<Uint8Array>({
    write(chunk) {
      const remaining = HEADER_SAMPLE_CAP_BYTES - collected;
      if (remaining > 0) {
        const slice = chunk.byteLength > remaining ? chunk.slice(0, remaining) : chunk;
        chunks.push(slice);
        collected += slice.byteLength;
      }
      if (collected >= HEADER_SAMPLE_CAP_BYTES) {
        controller.abort();
      }
    },
  });

  try {
    await zipEntry.getData(sink, { signal: controller.signal });
  } catch (err) {
    if (!controller.signal.aborted) {
      throw err;
    }
  }

  return new Blob(chunks as BlobPart[]);
}

async function parseMetadataLazy(
  blob: Blob,
  isDirectFile = false,
): Promise<IAudioMetadata | null> {
  try {
    const firstPass = await parseBlob(blob, {
      duration: false,
      estimateCbrDuration: true,
      includeChapters: true,
    });
    if (firstPass.format.duration && firstPass.format.duration > 0) {
      return firstPass;
    }
    // Direct File objects support random-access range slicing without buffering into RAM
    if (isDirectFile || blob.size <= 32 * 1024 * 1024) {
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
  const fallbackMime = coverBlob.type || 'image/jpeg';
  if (skipResize || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
    return {
      bytes: new Uint8Array(await coverBlob.arrayBuffer()),
      mimeType: fallbackMime,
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
        mimeType: fallbackMime,
      };
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
    return {
      bytes: new Uint8Array(await outBlob.arrayBuffer()),
      mimeType: outBlob.type || 'image/jpeg',
    };
  } catch {
    return {
      bytes: new Uint8Array(await coverBlob.arrayBuffer()),
      mimeType: fallbackMime,
    };
  }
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
  const scanId = createSafeId();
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
    isDirectFile?: boolean;
    readSampleBlob: () => Promise<Blob>;
    readStream: () => Promise<{ stream: ReadableStream<Uint8Array>; done: Promise<void> }>;
  }) {
    totalEntriesScanned += 1;
    const classification = classifyImportFile(params.originalPath, params.sizeBytes);
    const tempId = createSafeId();

    if (classification.status === 'cover_image') {
      if (!coverBlobCandidate) {
        try {
          coverBlobCandidate = await params.readSampleBlob();
        } catch {
          // Ignore unreadable optional cover image
        }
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
        detectedDiscNumber: null,
        detectedTrackNumber: null,
        detectedTitle: null,
        detectedDurationSec: null,
        hasVideo: false,
      });
      return;
    }

    let sampleBlob: Blob;
    try {
      sampleBlob = await params.readSampleBlob();
    } catch (err) {
      ignoredOrUnsupported.push({
        tempId,
        originalPath: params.originalPath,
        fileName: classification.fileName,
        sizeBytes: params.sizeBytes,
        mimeType: classification.mimeType,
        status: 'corrupt_or_empty',
        reason: err instanceof Error ? err.message : 'Unable to read entry (corrupt or encrypted).',
        detectedDiscNumber: null,
        detectedTrackNumber: null,
        detectedTitle: null,
        detectedDurationSec: null,
        hasVideo: false,
      });
      return;
    }

    const meta = await parseMetadataLazy(sampleBlob, Boolean(params.isDirectFile));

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

    let totalDur = meta?.format.duration ?? 0;
    if (
      params.sizeBytes > sampleBlob.size &&
      !meta?.format.numberOfSamples &&
      meta?.format.bitrate &&
      meta.format.bitrate > 0
    ) {
      const bitrateEstimatedSec = (params.sizeBytes * 8) / meta.format.bitrate;
      if (totalDur <= 0 || totalDur < bitrateEstimatedSec * 0.5) {
        totalDur = bitrateEstimatedSec;
      }
    }
    const m4bChapters: Array<{ title: string; startTimeSec: number; endTimeSec: number }> = [];
    if (meta?.common.chapters && meta.common.chapters.length > 1) {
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
              : totalDur > startSec
                ? totalDur
                : startSec;
        m4bChapters.push({
          title: ch.title || `Chapter ${i + 1}`,
          startTimeSec: startSec,
          endTimeSec: Math.max(startSec, endSec),
        });
      }
      if (totalDur <= 0 && m4bChapters.length > 0) {
        totalDur = m4bChapters[m4bChapters.length - 1]?.endTimeSec ?? 0;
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
      detectedDiscNumber: meta?.common.discNumber ?? null,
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

  try {
    let aggregateZipBytes = 0;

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

          aggregateZipBytes += zipEntry.uncompressedSize;
          if (
            zipEntry.uncompressedSize > MAX_ZIP_ENTRY_BYTES ||
            aggregateZipBytes > MAX_TOTAL_ARCHIVE_BYTES
          ) {
            totalEntriesScanned += 1;
            ignoredOrUnsupported.push({
              tempId: createSafeId(),
              originalPath: zipEntry.filename,
              fileName: getBaseName(zipEntry.filename),
              sizeBytes: zipEntry.uncompressedSize,
              mimeType: 'application/octet-stream',
              status: 'corrupt_or_empty',
              reason: 'Entry exceeds single-file (1.5 GiB) or archive (4 GiB) safety ceiling.',
              detectedDiscNumber: null,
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
            readSampleBlob: () => readZipEntryHeaderSample(zipEntry),
            readStream: () => Promise.resolve(makeZipEntryStream(zipEntry)),
          });
        }
      } else {
        await processMediaSource({
          originalPath: file.name,
          sizeBytes: file.size,
          isDirectFile: true,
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

    const rawSuggestedTitle =
      manifest?.title ??
      suggestedTitle ??
      inferTitleFromZipOrFiles(
        files,
        sortedReady.map((r) => r.originalPath),
      );
    let finalSuggestedTitle = rawSuggestedTitle;
    let finalSuggestedAuthor = manifest?.author ?? suggestedAuthor ?? null;

    if (!finalSuggestedAuthor && !files.some((f) => isZipFile(f)) && sortedReady.length === 1) {
      const sepIdx = rawSuggestedTitle.indexOf(' - ');
      if (sepIdx > 1 && sepIdx < 50) {
        const leftPart = rawSuggestedTitle.slice(0, sepIdx).trim();
        const rightPart = rawSuggestedTitle.slice(sepIdx + 3).trim();
        if (rightPart && !/^(?:ch(?:apter)?\s*|part\s*)?\d+$/i.test(leftPart)) {
          finalSuggestedAuthor = leftPart;
          finalSuggestedTitle = rightPart;
        }
      }
    }

    const suggestedCategory = inferSuggestedMediaCategory({
      tracks: sortedReady,
      inferredTitle: finalSuggestedTitle,
      manifestCategory: manifest?.mediaCategory,
    });

    const report: ImportScanReport = {
      scanId,
      suggestedTitle: finalSuggestedTitle,
      suggestedAuthor: finalSuggestedAuthor ?? 'Unknown Author',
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
      manifest,
      cleanup: async () => {
        await Promise.allSettled(openReaders.map((reader) => reader.close()));
      },
    };
  } catch (err) {
    await Promise.allSettled(openReaders.map((reader) => reader.close()));
    throw err;
  }
}

export async function commitScannedImportToOpfs(
  args: CommitImportArgs,
): Promise<{ item: LibraryItem; chapters: TrackChapter[] }> {
  const { root, scan, itemId, orderedTempIds, verifiedTrackIds, onChapterVerified, onProgress } =
    args;
  const now = Date.now();

  let coverSource: LibraryItem['coverSource'] = null;
  let finalCoverMime: string | null = null;
  if (!args.skipCoverWrite && scan.coverBytes && scan.coverBytes.byteLength > 0) {
    finalCoverMime = scan.coverMimeType ?? 'image/jpeg';
    const coverExt = mimeToImageExtension(finalCoverMime);
    const coverPath = `books/${itemId}/cover${coverExt}`;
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
              completedCount: i + 1,
              totalCount: orderedTempIds.length,
              currentFileName: staged.entry.fileName,
              bytesWritten,
              totalBytes: staged.entry.sizeBytes,
            });
          },
        ),
        done,
      ]);
      onChapterVerified?.(tempId);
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
    narrator: scan.manifest?.narrator ?? null,
    year: args.year,
    description: '',
    coverSource,
    coverMimeType: finalCoverMime,
    totalDurationSec,
    chapterCount: chapters.length,
    fingerprint: scan.fingerprint,
    completionState: scan.manifest?.completionState ?? 'not_started',
    createdAt: now,
    updatedAt: now,
  };

  return { item, chapters };
}
