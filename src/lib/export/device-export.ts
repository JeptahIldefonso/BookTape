import { getExtension } from '../import/classifier';
import { createSafeId } from '../storage/id';
import { readOpfsFile } from '../storage/opfs-client';
import { isLocalMediaSource, type LibraryItem, type TrackChapter } from '../../types/media';

interface AndroidDownloadsBridge {
  hasNativeDownloadsExport?: () => boolean;
  beginPublicDownloadExport?: (id: string, fileName: string, mimeType: string) => string;
  appendPublicDownloadChunk?: (id: string, base64Chunk: string) => string;
  finishPublicDownloadExport?: (id: string, commit: boolean) => string;
}

const EXPORT_CHUNK_BYTES = 192 * 1024; // 192 KB chunk keeps WebView bridge memory flat

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export function hasAndroidPublicDownloadsExport(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = (window as Window & { BookTapeNative?: AndroidDownloadsBridge }).BookTapeNative;
  try {
    return Boolean(bridge?.hasNativeDownloadsExport?.());
  } catch {
    return false;
  }
}

export async function saveBlobToPublicDownloads(
  blob: Blob,
  fileName: string,
  mimeType: string,
): Promise<{ method: 'android_downloads' | 'browser_download'; location: string }> {
  const bridge =
    typeof window !== 'undefined'
      ? (window as Window & { BookTapeNative?: AndroidDownloadsBridge }).BookTapeNative
      : undefined;

  if (bridge?.hasNativeDownloadsExport?.() && bridge.beginPublicDownloadExport) {
    const exportId = `exp_${createSafeId()}`;
    const startRes = bridge.beginPublicDownloadExport(exportId, fileName, mimeType);
    if (!startRes.startsWith('OK')) {
      throw new Error(startRes.replace(/^ERR:/, '') || 'Failed starting Android Downloads export.');
    }

    try {
      for (let offset = 0; offset < blob.size; offset += EXPORT_CHUNK_BYTES) {
        const slice = blob.slice(offset, Math.min(blob.size, offset + EXPORT_CHUNK_BYTES));
        const buf = new Uint8Array(await slice.arrayBuffer());
        const chunkRes = bridge.appendPublicDownloadChunk?.(exportId, bytesToBase64(buf)) ?? 'ERR';
        if (!chunkRes.startsWith('OK')) {
          throw new Error(chunkRes.replace(/^ERR:/, '') || 'Failed writing chunk to Downloads.');
        }
      }
      const doneRes = bridge.finishPublicDownloadExport?.(exportId, true) ?? 'ERR';
      if (!doneRes.startsWith('OK')) {
        throw new Error(doneRes.replace(/^ERR:/, '') || 'Failed finalizing Android download.');
      }
      return {
        method: 'android_downloads',
        location: `Downloads/BookTape/${fileName}`,
      };
    } catch (err) {
      bridge.finishPublicDownloadExport?.(exportId, false);
      throw err;
    }
  }

  const file = new File([blob], fileName, { type: mimeType });
  await deliverFileToDevice(file);
  return {
    method: 'browser_download',
    location: fileName,
  };
}

export interface ExportDeliveryDeps {
  isIosDevice?: boolean;
  canShare?: (data: ShareData) => boolean;
  share?: (data: ShareData) => Promise<void>;
  triggerDownload?: (file: File) => void;
}

export function sanitizeExportFilename(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]/g, '_').trim();
  return cleaned || 'audiobook';
}

function defaultTriggerDownload(file: File): void {
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.name;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function deliverFileToDevice(
  file: File,
  deps: ExportDeliveryDeps = {},
): Promise<'share' | 'download' | 'needs_tap'> {
  const isIos =
    deps.isIosDevice ??
    (typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent));
  const canShare =
    deps.canShare ??
    (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function'
      ? (data: ShareData) => navigator.canShare(data)
      : null);
  const share =
    deps.share ??
    (typeof navigator !== 'undefined' && typeof navigator.share === 'function'
      ? (data: ShareData) => navigator.share(data)
      : null);

  if (isIos && canShare && share && canShare({ files: [file] })) {
    try {
      await share({ files: [file], title: file.name });
      return 'share';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'share';
      }
      if (err instanceof Error && err.name === 'NotAllowedError') {
        // User activation expired during async ZIP/OPFS work; surface fresh-tap Save button for iOS
        return 'needs_tap';
      }
    }
  }

  const triggerDownload = deps.triggerDownload ?? defaultTriggerDownload;
  triggerDownload(file);
  return 'download';
}

const MIME_TO_EXT: Record<string, string> = {
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/aac': '.aac',
  'audio/flac': '.flac',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/ogg': '.ogg',
  'audio/opus': '.opus',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
};

export async function exportChapterToDevice(
  chapter: TrackChapter,
): Promise<{ method: 'share' | 'download' | 'needs_tap'; file: File }> {
  let blob: Blob;
  let extSourcePath: string;

  if (isLocalMediaSource(chapter.source)) {
    blob = await readOpfsFile(chapter.source.path, chapter.source.mimeType ?? chapter.mimeType);
    extSourcePath = chapter.source.path;
  } else if (chapter.source.kind === 'remote' && chapter.source.url.includes('/_capacitor_')) {
    const response = await fetch(chapter.source.url);
    if (!response.ok) {
      throw new Error(`Unable to read local device track (${response.status}).`);
    }
    blob = await response.blob();
    extSourcePath = decodeURIComponent(chapter.source.url.split('?')[0] ?? '');
  } else {
    throw new Error('Only locally stored offline chapters can be exported in v1.');
  }

  const ext = getExtension(extSourcePath) || MIME_TO_EXT[chapter.mimeType.toLowerCase()] || '.mp3';
  const fileName = `${String(chapter.chapterNumber).padStart(2, '0')} - ${sanitizeExportFilename(chapter.title)}${ext}`;
  const namedFile = new File([blob], fileName, { type: chapter.mimeType });
  if (hasAndroidPublicDownloadsExport()) {
    await saveBlobToPublicDownloads(namedFile, fileName, chapter.mimeType);
    return { method: 'download', file: namedFile };
  }
  const method = await deliverFileToDevice(namedFile);
  return { method, file: namedFile };
}

export async function exportTrackAndCoverToDownloads(params: {
  item: Pick<LibraryItem, 'title' | 'coverSource' | 'coverMimeType'>;
  chapter: Pick<TrackChapter, 'chapterNumber' | 'title' | 'mimeType' | 'source'>;
  audioBlob?: Blob;
  coverBlob?: Blob | null;
}): Promise<{ audioLocation: string; savedCover: boolean }> {
  const { item, chapter } = params;
  let audioBlob = params.audioBlob;
  let extSourcePath = '';

  if (!audioBlob) {
    if (isLocalMediaSource(chapter.source)) {
      audioBlob = await readOpfsFile(
        chapter.source.path,
        chapter.source.mimeType ?? chapter.mimeType,
      );
      extSourcePath = chapter.source.path;
    } else if (chapter.source.kind === 'remote' && chapter.source.url.includes('/_capacitor_')) {
      const response = await fetch(chapter.source.url);
      if (!response.ok) {
        throw new Error(`Unable to read local track (${response.status}).`);
      }
      audioBlob = await response.blob();
      extSourcePath = decodeURIComponent(chapter.source.url.split('?')[0] ?? '');
    } else {
      throw new Error('Only locally downloaded tracks or stream-fetched blobs can be exported.');
    }
  }

  const ext = getExtension(extSourcePath) || MIME_TO_EXT[chapter.mimeType.toLowerCase()] || '.mp3';
  const baseTitle = `${sanitizeExportFilename(item.title)} - ${String(chapter.chapterNumber).padStart(2, '0')} - ${sanitizeExportFilename(chapter.title)}`;
  const audioFileName = `${baseTitle}${ext}`;
  const audioResult = await saveBlobToPublicDownloads(
    audioBlob,
    audioFileName,
    chapter.mimeType || 'audio/mpeg',
  );

  let savedCover = false;
  let coverBlob = params.coverBlob ?? null;
  if (!coverBlob && item.coverSource) {
    try {
      if (isLocalMediaSource(item.coverSource)) {
        coverBlob = await readOpfsFile(
          item.coverSource.path,
          item.coverSource.mimeType ?? item.coverMimeType ?? 'image/jpeg',
        );
      } else if (item.coverSource.kind === 'remote') {
        const res = await fetch(item.coverSource.url);
        if (res.ok) coverBlob = await res.blob();
      }
    } catch {
      coverBlob = null;
    }
  }

  if (coverBlob && coverBlob.size > 0) {
    try {
      const coverMime = coverBlob.type || item.coverMimeType || 'image/jpeg';
      const coverExt = coverMime.includes('png')
        ? '.png'
        : coverMime.includes('webp')
          ? '.webp'
          : '.jpg';
      await saveBlobToPublicDownloads(
        coverBlob,
        `${sanitizeExportFilename(item.title)} - Cover${coverExt}`,
        coverMime,
      );
      savedCover = true;
    } catch {
      savedCover = false;
    }
  }

  return {
    audioLocation: audioResult.location,
    savedCover,
  };
}
