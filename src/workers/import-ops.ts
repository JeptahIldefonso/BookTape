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
import type { BatchCommitSpec } from '../lib/storage/opfs-worker-protocol';
import { createSafeId } from '../lib/storage/id';
import type {
  CompletionState,
  ImportGroupSummary,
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
  coverKey?: string | null;
  readStream: () => Promise<{ stream: ReadableStream<Uint8Array>; done: Promise<void> }>;
}

export interface ScannedImportSession {
  report: ImportScanReport;
  stagedTracks: Map<string, StagedTrackSource>;
  coverBytes: Uint8Array | null;
  coverMimeType: string | null;
  coverCache: Map<string, { bytes: Uint8Array; mimeType: string }>;
  groupCoverKeys: Map<string, string>;
  fingerprint: string;
  manifest: PortableBookManifest | null;
  cleanup: () => Promise<void>;
}

export interface ScanOptions {
  existingFingerprints: Map<string, string>;
  relativePaths?: string[];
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

export interface CommitBatchArgs {
  root: OpfsDirHandleLike;
  scan: ScannedImportSession;
  specs: BatchCommitSpec[];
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

function getDirPath(pathOrName: string): string {
  const normalized = pathOrName.replaceAll('\\', '/');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(0, idx) : '';
}

function parseArtistTitleFallback(rawTitle: string): { author: string | null; title: string } {
  const sepIdx = rawTitle.indexOf(' - ');
  if (sepIdx > 1 && sepIdx < 50) {
    const leftPart = rawTitle.slice(0, sepIdx).trim();
    const rightPart = rawTitle.slice(sepIdx + 3).trim();
    if (rightPart && !/^(?:ch(?:apter)?\s*|part\s*)?\d+$/i.test(leftPart)) {
      return { author: leftPart, title: rightPart };
    }
  }
  return { author: null, title: rawTitle };
}

function computeFastBlobSignature(bytes: Uint8Array, mime: string): string {
  const len = bytes.byteLength;
  let hash = 2166136261;
  const step = Math.max(1, Math.floor(len / 64));
  for (let i = 0; i < len; i += step) {
    hash ^= bytes[i] ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return `${mime}:${len}:${hash >>> 0}`;
}

async function readZipEntryHeaderSample(zipEntry: FileEntry): Promise<Blob> {
  if (zipEntry.uncompressedSize <= 4 * 1024 * 1024) {
    return zipEntry.getData(new BlobWriter());
  }

  // Cap large ZIP metadata sampling at 512 KB via AbortController to prevent RAM spikes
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
  const coverCache = new Map<string, { bytes: Uint8Array; mimeType: string }>();
  const groupCoverKeys = new Map<string, string>();
  const looseFolderCoverKeys = new Map<string, string>();
  const groups: ImportGroupSummary[] = [];

  let firstManifest: PortableBookManifest | null = null;
  let firstCoverKey: string | null = null;
  let globalSuggestedTitle: string | null = null;
  let globalSuggestedAuthor: string | null = null;
  let globalSuggestedYear: number | null = null;
  let totalEntriesScanned = 0;

  async function cacheCoverBytes(
    rawBytes: Uint8Array,
    mimeType: string,
  ): Promise<string> {
    const key = computeFastBlobSignature(rawBytes, mimeType);
    if (!coverCache.has(key)) {
      const copy = new Uint8Array(rawBytes.byteLength);
      copy.set(rawBytes);
      const resized = await resizeCoverToJpeg(
        new Blob([copy], { type: mimeType }),
        options.skipCoverResize,
      );
      coverCache.set(key, resized);
    }
    if (!firstCoverKey) {
      firstCoverKey = key;
    }
    return key;
  }

  async function cacheCoverBlob(blob: Blob): Promise<string | null> {
    try {
      const arr = new Uint8Array(await blob.arrayBuffer());
      if (arr.byteLength === 0) return null;
      return await cacheCoverBytes(arr, blob.type || 'image/jpeg');
    } catch {
      return null;
    }
  }

  async function processMediaSource(params: {
    originalPath: string;
    sizeBytes: number;
    sourceGroupId: string;
    isFromZip: boolean;
    isDirectFile?: boolean;
    readSampleBlob: () => Promise<Blob>;
    readStream: () => Promise<{ stream: ReadableStream<Uint8Array>; done: Promise<void> }>;
    onCoverImage?: (coverKey: string) => void;
  }): Promise<{
    readyEntry: ScannedImportEntry | null;
    trackCoverKey: string | null;
    metaAlbum: string | null;
    metaAlbumArtist: string | null;
    metaYear: number | null;
  }> {
    totalEntriesScanned += 1;
    const classification = classifyImportFile(params.originalPath, params.sizeBytes);
    const tempId = createSafeId();

    if (classification.status === 'cover_image') {
      try {
        const imgBlob = await params.readSampleBlob();
        const key = await cacheCoverBlob(imgBlob);
        if (key) params.onCoverImage?.(key);
      } catch {
        // Ignore unreadable optional cover image
      }
      return {
        readyEntry: null,
        trackCoverKey: null,
        metaAlbum: null,
        metaAlbumArtist: null,
        metaYear: null,
      };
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
        sourceGroupId: params.sourceGroupId,
        isFromZip: params.isFromZip,
      });
      return {
        readyEntry: null,
        trackCoverKey: null,
        metaAlbum: null,
        metaAlbumArtist: null,
        metaYear: null,
      };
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
        reason:
          err instanceof Error ? err.message : 'Unable to read entry (corrupt or encrypted).',
        detectedDiscNumber: null,
        detectedTrackNumber: null,
        detectedTitle: null,
        detectedDurationSec: null,
        hasVideo: false,
        sourceGroupId: params.sourceGroupId,
        isFromZip: params.isFromZip,
      });
      return {
        readyEntry: null,
        trackCoverKey: null,
        metaAlbum: null,
        metaAlbumArtist: null,
        metaYear: null,
      };
    }

    const meta = await parseMetadataLazy(sampleBlob, Boolean(params.isDirectFile));

    if (meta?.common.album && !globalSuggestedTitle) {
      globalSuggestedTitle = meta.common.album;
    }
    if ((meta?.common.albumArtist || meta?.common.artist) && !globalSuggestedAuthor) {
      globalSuggestedAuthor = meta.common.albumArtist ?? meta.common.artist ?? null;
    }
    if (meta?.common.year && !globalSuggestedYear) {
      globalSuggestedYear = meta.common.year;
    }

    let trackCoverKey: string | null = null;
    const embeddedPic = meta?.common.picture?.[0];
    if (embeddedPic) {
      trackCoverKey = await cacheCoverBytes(embeddedPic.data, embeddedPic.format);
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

    const fileBaseTitle = stripFileExtension(classification.fileName);
    const parsedFallback = parseArtistTitleFallback(fileBaseTitle);
    const detectedTitle = meta?.common.title ?? parsedFallback.title;
    const detectedAuthor =
      meta?.common.artist ?? meta?.common.albumArtist ?? parsedFallback.author ?? null;
    const detectedYear = meta?.common.year ?? null;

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
      detectedTitle,
      detectedAuthor,
      detectedAlbum: meta?.common.album ?? null,
      detectedYear,
      detectedDurationSec: totalDur > 0 ? Math.max(1, Math.round(totalDur)) : null,
      hasVideo: classification.hasVideo,
      sourceGroupId: params.sourceGroupId,
      isFromZip: params.isFromZip,
    };

    readyEntries.push(entry);
    stagedTracks.set(tempId, {
      entry,
      extension: classification.extension,
      virtualChapters: m4bChapters,
      coverKey: trackCoverKey,
      readStream: params.readStream,
    });

    return {
      readyEntry: entry,
      trackCoverKey,
      metaAlbum: meta?.common.album ?? null,
      metaAlbumArtist: meta?.common.albumArtist ?? meta?.common.artist ?? null,
      metaYear: detectedYear,
    };
  }

  try {
    let aggregateZipBytes = 0;
    const looseItemsPendingFolderCover: Array<{ entry: ScannedImportEntry; folder: string }> = [];

    for (let fileIdx = 0; fileIdx < files.length; fileIdx += 1) {
      const file = files[fileIdx];
      if (!file) continue;

      if (isZipFile(file)) {
        const zipGroupId = createSafeId();
        const zipEntries: ScannedImportEntry[] = [];
        let zipManifest: PortableBookManifest | null = null;
        let zipTitle: string | null = null;
        let zipAuthor: string | null = null;
        let zipYear: number | null = null;
        let zipCoverKey: string | null = null;

        const zipReader = new ZipReader(new BlobReader(file));
        openReaders.push(zipReader);
        const entries = await zipReader.getEntries();

        for (const zipEntry of entries) {
          if (zipEntry.directory) continue;
          if (getBaseName(zipEntry.filename) === 'book.json') {
            try {
              const rawJson = await zipEntry.getData(new TextWriter());
              zipManifest = JSON.parse(rawJson) as PortableBookManifest;
              if (!firstManifest) firstManifest = zipManifest;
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
              sourceGroupId: zipGroupId,
              isFromZip: true,
            });
            continue;
          }

          const processed = await processMediaSource({
            originalPath: zipEntry.filename,
            sizeBytes: zipEntry.uncompressedSize,
            sourceGroupId: zipGroupId,
            isFromZip: true,
            readSampleBlob: () => readZipEntryHeaderSample(zipEntry),
            readStream: () => Promise.resolve(makeZipEntryStream(zipEntry)),
            onCoverImage: (key) => {
              if (!zipCoverKey) zipCoverKey = key;
            },
          });

          if (processed.readyEntry) {
            zipEntries.push(processed.readyEntry);
            if (processed.metaAlbum && !zipTitle) zipTitle = processed.metaAlbum;
            if (processed.metaAlbumArtist && !zipAuthor) zipAuthor = processed.metaAlbumArtist;
            if (processed.metaYear && !zipYear) zipYear = processed.metaYear;
            if (processed.trackCoverKey && !zipCoverKey) zipCoverKey = processed.trackCoverKey;
          }
        }

        if (zipEntries.length > 0) {
          const sortedZip = sortImportEntriesNaturally(zipEntries);
          if (zipCoverKey) {
            groupCoverKeys.set(zipGroupId, zipCoverKey);
            for (const ze of sortedZip) {
              const staged = stagedTracks.get(ze.tempId);
              if (staged && !staged.coverKey) {
                staged.coverKey = zipCoverKey;
              }
            }
          }
          const finalZipTitle = zipManifest?.title ?? zipTitle ?? stripFileExtension(file.name);
          const finalZipAuthor = zipManifest?.author ?? zipAuthor ?? 'Unknown Author';
          const zipCategory = inferSuggestedMediaCategory({
            tracks: sortedZip,
            inferredTitle: finalZipTitle,
            manifestCategory: zipManifest?.mediaCategory,
          });
          const zipFingerprint = await computeImportFingerprint(
            sortedZip.map((r) => ({ name: r.fileName, size: r.sizeBytes })),
          );
          groups.push({
            groupId: zipGroupId,
            title: finalZipTitle,
            author: finalZipAuthor,
            year: zipManifest?.year ?? zipYear ?? null,
            mediaCategory: zipCategory,
            trackTempIds: sortedZip.map((r) => r.tempId),
            isFromZip: true,
            duplicateItemId: options.existingFingerprints.get(zipFingerprint) ?? null,
            fingerprint: zipFingerprint,
          });
        }
      } else {
        const rawRelPath =
          options.relativePaths?.[fileIdx] ||
          (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
          file.name;
        const folderPath = getDirPath(rawRelPath);
        const trackGroupId = createSafeId();

        const processed = await processMediaSource({
          originalPath: rawRelPath,
          sizeBytes: file.size,
          sourceGroupId: trackGroupId,
          isFromZip: false,
          isDirectFile: true,
          readSampleBlob: () => Promise.resolve(file),
          readStream: async () => ({
            stream:
              typeof file.stream === 'function'
                ? file.stream()
                : bytesToReadableStream(new Uint8Array(await file.arrayBuffer())),
            done: Promise.resolve(),
          }),
          onCoverImage: (key) => {
            if (!looseFolderCoverKeys.has(folderPath)) {
              looseFolderCoverKeys.set(folderPath, key);
            }
          },
        });

        if (processed.readyEntry) {
          const entry = processed.readyEntry;
          if (processed.trackCoverKey) {
            groupCoverKeys.set(trackGroupId, processed.trackCoverKey);
          } else {
            looseItemsPendingFolderCover.push({ entry, folder: folderPath });
          }

          const trackTitle = entry.detectedTitle ?? stripFileExtension(entry.fileName);
          const trackAuthor = entry.detectedAuthor ?? 'Unknown Author';
          const trackCategory = inferSuggestedMediaCategory({
            tracks: [entry],
            inferredTitle: trackTitle,
          });
          const trackFp = await computeImportFingerprint([
            { name: entry.fileName, size: entry.sizeBytes },
          ]);
          groups.push({
            groupId: trackGroupId,
            title: trackTitle,
            author: trackAuthor,
            year: entry.detectedYear ?? null,
            mediaCategory: trackCategory,
            trackTempIds: [entry.tempId],
            isFromZip: false,
            duplicateItemId: options.existingFingerprints.get(trackFp) ?? null,
            fingerprint: trackFp,
          });
        }
      }
    }

    // Backfill folder cover art onto loose tracks in the same directory when embedded art is absent
    for (const pending of looseItemsPendingFolderCover) {
      const folderCover = looseFolderCoverKeys.get(pending.folder);
      if (!folderCover) continue;
      const staged = stagedTracks.get(pending.entry.tempId);
      if (staged && !staged.coverKey) {
        staged.coverKey = folderCover;
      }
      if (pending.entry.sourceGroupId && !groupCoverKeys.has(pending.entry.sourceGroupId)) {
        groupCoverKeys.set(pending.entry.sourceGroupId, folderCover);
      }
    }

    const sortedReady = sortImportEntriesNaturally(readyEntries);
    const fingerprint = await computeImportFingerprint(
      sortedReady.map((r) => ({ name: r.fileName, size: r.sizeBytes })),
    );
    const duplicateItemId = options.existingFingerprints.get(fingerprint) ?? null;

    const firstCover = firstCoverKey ? (coverCache.get(firstCoverKey) ?? null) : null;

    const rawSuggestedTitle =
      firstManifest?.title ??
      globalSuggestedTitle ??
      inferTitleFromZipOrFiles(
        files,
        sortedReady.map((r) => r.originalPath),
      );
    let finalSuggestedTitle = rawSuggestedTitle;
    let finalSuggestedAuthor = firstManifest?.author ?? globalSuggestedAuthor ?? null;

    if (!finalSuggestedAuthor && !files.some((f) => isZipFile(f)) && sortedReady.length === 1) {
      const fallback = parseArtistTitleFallback(rawSuggestedTitle);
      finalSuggestedAuthor = fallback.author;
      finalSuggestedTitle = fallback.title;
    }

    const suggestedCategory = inferSuggestedMediaCategory({
      tracks: sortedReady,
      inferredTitle: finalSuggestedTitle,
      manifestCategory: firstManifest?.mediaCategory,
    });

    const zipGroupsCount = groups.filter((g) => g.isFromZip).length;
    const looseReadyCount = sortedReady.filter((r) => !r.isFromZip).length;
    const distinctLooseAuthors = new Set(
      sortedReady
        .filter((r) => !r.isFromZip && r.detectedAuthor)
        .map((r) => r.detectedAuthor!.trim().toLowerCase()),
    );

    let recommendedMode: 'single' | 'split' = 'single';
    if (zipGroupsCount > 1 || (zipGroupsCount >= 1 && looseReadyCount > 0)) {
      recommendedMode = 'split';
    } else if (
      zipGroupsCount === 0 &&
      looseReadyCount > 1 &&
      (suggestedCategory === 'music' || distinctLooseAuthors.size > 1)
    ) {
      recommendedMode = 'split';
    }

    const report: ImportScanReport = {
      scanId,
      suggestedTitle: finalSuggestedTitle,
      suggestedAuthor: finalSuggestedAuthor ?? 'Unknown Author',
      suggestedYear: firstManifest?.year ?? globalSuggestedYear ?? null,
      suggestedCategory,
      coverPreviewBlobUrl: null,
      totalEntriesScanned,
      readyTracks: sortedReady,
      ignoredOrUnsupported,
      duplicateItemId,
      groups,
      recommendedMode,
    };

    return {
      report,
      stagedTracks,
      coverBytes: firstCover?.bytes ?? null,
      coverMimeType: firstCover?.mimeType ?? null,
      coverCache,
      groupCoverKeys,
      fingerprint,
      manifest: firstManifest,
      cleanup: async () => {
        await Promise.allSettled(openReaders.map((reader) => reader.close()));
      },
    };
  } catch (err) {
    await Promise.allSettled(openReaders.map((reader) => reader.close()));
    throw err;
  }
}

async function writeCommittedItemToOpfs(params: {
  root: OpfsDirHandleLike;
  scan: ScannedImportSession;
  itemId: string;
  title: string;
  author: string;
  year: number | null;
  mediaCategory: MediaCategory;
  orderedTempIds: string[];
  fingerprint: string;
  coverBytes: Uint8Array | null;
  coverMimeType: string | null;
  skipCoverWrite?: boolean;
  verifiedTrackIds?: Set<string>;
  onChapterVerified?: (tempId: string) => void;
  globalOffset: number;
  globalTotalCount: number;
  onProgress?: CommitImportArgs['onProgress'];
}): Promise<{ item: LibraryItem; chapters: TrackChapter[] }> {
  const { root, scan, itemId, orderedTempIds, verifiedTrackIds, onChapterVerified, onProgress } =
    params;
  const now = Date.now();

  let coverSource: LibraryItem['coverSource'] = null;
  let finalCoverMime: string | null = null;
  if (!params.skipCoverWrite && params.coverBytes && params.coverBytes.byteLength > 0) {
    finalCoverMime = params.coverMimeType ?? 'image/jpeg';
    const coverExt = mimeToImageExtension(finalCoverMime);
    const coverPath = `books/${itemId}/cover${coverExt}`;
    const copy = new Uint8Array(params.coverBytes.byteLength);
    copy.set(params.coverBytes);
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

    const currentCompleted = params.globalOffset + i + 1;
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
              completedCount: currentCompleted,
              totalCount: params.globalTotalCount,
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
      completedCount: currentCompleted,
      totalCount: params.globalTotalCount,
      currentFileName: staged.entry.fileName,
      bytesWritten: staged.entry.sizeBytes,
      totalBytes: staged.entry.sizeBytes,
    });
  }

  const item: LibraryItem = {
    id: itemId,
    sourceType: 'local_import',
    mediaCategory: params.mediaCategory,
    title: params.title.trim() || 'Untitled Audiobook',
    author: params.author.trim() || 'Unknown Author',
    narrator: scan.manifest?.narrator ?? null,
    year: params.year,
    description: '',
    coverSource,
    coverMimeType: finalCoverMime,
    totalDurationSec,
    chapterCount: chapters.length,
    fingerprint: params.fingerprint,
    completionState: scan.manifest?.completionState ?? 'not_started',
    createdAt: now,
    updatedAt: now,
  };

  return { item, chapters };
}

export async function commitScannedImportToOpfs(
  args: CommitImportArgs,
): Promise<{ item: LibraryItem; chapters: TrackChapter[] }> {
  return writeCommittedItemToOpfs({
    root: args.root,
    scan: args.scan,
    itemId: args.itemId,
    title: args.title,
    author: args.author,
    year: args.year,
    mediaCategory: args.mediaCategory,
    orderedTempIds: args.orderedTempIds,
    fingerprint: args.scan.fingerprint,
    coverBytes: args.scan.coverBytes,
    coverMimeType: args.scan.coverMimeType,
    skipCoverWrite: args.skipCoverWrite,
    verifiedTrackIds: args.verifiedTrackIds,
    onChapterVerified: args.onChapterVerified,
    globalOffset: 0,
    globalTotalCount: args.orderedTempIds.length,
    onProgress: args.onProgress,
  });
}

export async function commitBatchImportsToOpfs(
  args: CommitBatchArgs,
): Promise<Array<{ item: LibraryItem; chapters: TrackChapter[] }>> {
  const globalTotalCount = args.specs.reduce((sum, s) => sum + s.orderedTempIds.length, 0);
  const results: Array<{ item: LibraryItem; chapters: TrackChapter[] }> = [];
  let offset = 0;

  for (const spec of args.specs) {
    const firstTempId = spec.orderedTempIds[0];
    const stagedFirst = firstTempId ? args.scan.stagedTracks.get(firstTempId) : undefined;
    const groupCoverKey =
      (stagedFirst?.entry.sourceGroupId
        ? args.scan.groupCoverKeys.get(stagedFirst.entry.sourceGroupId)
        : undefined) ??
      stagedFirst?.coverKey ??
      null;
    const coverEntry = groupCoverKey ? (args.scan.coverCache.get(groupCoverKey) ?? null) : null;

    const committed = await writeCommittedItemToOpfs({
      root: args.root,
      scan: args.scan,
      itemId: spec.itemId,
      title: spec.title,
      author: spec.author,
      year: spec.year,
      mediaCategory: spec.mediaCategory,
      orderedTempIds: spec.orderedTempIds,
      fingerprint: spec.fingerprint,
      coverBytes: coverEntry?.bytes ?? null,
      coverMimeType: coverEntry?.mimeType ?? null,
      verifiedTrackIds: args.verifiedTrackIds,
      onChapterVerified: args.onChapterVerified,
      globalOffset: offset,
      globalTotalCount,
      onProgress: args.onProgress,
    });

    results.push(committed);
    offset += spec.orderedTempIds.length;
  }

  return results;
}
