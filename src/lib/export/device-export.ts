import { getExtension } from '../import/classifier';
import { readOpfsFile } from '../storage/opfs-client';
import { isLocalMediaSource, type TrackChapter } from '../../types/media';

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
  const method = await deliverFileToDevice(namedFile);
  return { method, file: namedFile };
}
