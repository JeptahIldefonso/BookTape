import type { MediaCategory, ScannedEntryStatus, ScannedImportEntry } from '../../types/media';

export const MUSIC_MAX_DURATION_SEC = 15 * 60; // < 15 minutes defaults to Music unless explicit book/podcast cues

export const MAX_ZIP_ENTRY_BYTES = 1.5 * 1024 * 1024 * 1024; // 1.5 GiB ceiling per ZIP entry

const AUDIO_EXTENSIONS = new Map<string, string>([
  ['.mp3', 'audio/mpeg'],
  ['.m4a', 'audio/mp4'],
  ['.m4b', 'audio/mp4'],
  ['.aac', 'audio/aac'],
  ['.flac', 'audio/flac'],
  ['.wav', 'audio/wav'],
]);

const VIDEO_EXTENSIONS = new Map<string, string>([
  ['.mp4', 'video/mp4'],
  ['.m4v', 'video/mp4'],
  ['.webm', 'video/webm'],
]);

const COVER_EXTENSIONS = new Map<string, string>([
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
]);

const UNSUPPORTED_REASONS = new Map<string, string>([
  ['.ogg', 'OGG/Opus is deferred in v1 due to pre-iOS 18.4 and iOS Files compatibility issues.'],
  ['.oga', 'OGG/Opus is deferred in v1 due to pre-iOS 18.4 and iOS Files compatibility issues.'],
  ['.opus', 'OGG/Opus is deferred in v1 due to pre-iOS 18.4 and iOS Files compatibility issues.'],
  ['.aax', 'Audible DRM-protected (.aax) files cannot be decoded by browsers.'],
  ['.aa', 'Audible DRM-protected (.aa) files cannot be decoded by browsers.'],
  ['.wma', 'WMA is not supported in mobile Safari or Chrome.'],
]);

const JUNK_EXTENSIONS = new Set(['.txt', '.nfo', '.cue', '.sfv', '.md5', '.html', '.htm', '.xml', '.pdf']);

const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export interface FileClassification {
  fileName: string;
  extension: string;
  status: ScannedEntryStatus;
  mimeType: string;
  hasVideo: boolean;
  reason: string | null;
}

export function getExtension(pathOrName: string): string {
  const base = getBaseName(pathOrName);
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) return '';
  return base.slice(dotIdx).toLowerCase();
}

export function getBaseName(pathOrName: string): string {
  const normalized = pathOrName.replaceAll('\\', '/');
  const lastSlash = normalized.lastIndexOf('/');
  return lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
}

export function stripFileExtension(fileName: string): string {
  const ext = getExtension(fileName);
  return ext ? fileName.slice(0, fileName.length - ext.length) : fileName;
}

export function classifyImportFile(originalPath: string, sizeBytes: number): FileClassification {
  const normalized = originalPath.replaceAll('\\', '/');
  const fileName = getBaseName(normalized);
  const ext = getExtension(fileName);

  const isMacJunk =
    normalized.includes('__MACOSX/') ||
    normalized.startsWith('__MACOSX/') ||
    fileName.startsWith('._') ||
    fileName === '.DS_Store' ||
    fileName.toLowerCase() === 'thumbs.db';

  if (isMacJunk) {
    return {
      fileName,
      extension: ext,
      status: 'ignored_junk',
      mimeType: 'application/octet-stream',
      hasVideo: false,
      reason: 'System metadata or hidden AppleDouble file.',
    };
  }

  if (sizeBytes === 0) {
    return {
      fileName,
      extension: ext,
      status: 'corrupt_or_empty',
      mimeType: 'application/octet-stream',
      hasVideo: false,
      reason: 'File is empty (0 bytes).',
    };
  }

  if (sizeBytes > MAX_ZIP_ENTRY_BYTES) {
    return {
      fileName,
      extension: ext,
      status: 'corrupt_or_empty',
      mimeType: 'application/octet-stream',
      hasVideo: false,
      reason: 'Entry exceeds the 1.5 GiB safety ceiling.',
    };
  }

  const audioMime = AUDIO_EXTENSIONS.get(ext);
  if (audioMime) {
    return {
      fileName,
      extension: ext,
      status: 'ready',
      mimeType: audioMime,
      hasVideo: false,
      reason: null,
    };
  }

  const videoMime = VIDEO_EXTENSIONS.get(ext);
  if (videoMime) {
    return {
      fileName,
      extension: ext,
      status: 'ready',
      mimeType: videoMime,
      hasVideo: true,
      reason: null,
    };
  }

  const coverMime = COVER_EXTENSIONS.get(ext);
  if (coverMime) {
    return {
      fileName,
      extension: ext,
      status: 'cover_image',
      mimeType: coverMime,
      hasVideo: false,
      reason: null,
    };
  }

  if (JUNK_EXTENSIONS.has(ext) || fileName === 'book.json') {
    return {
      fileName,
      extension: ext,
      status: 'ignored_junk',
      mimeType: 'text/plain',
      hasVideo: false,
      reason: 'Non-media companion file.',
    };
  }

  const knownUnsupported = UNSUPPORTED_REASONS.get(ext);
  return {
    fileName,
    extension: ext,
    status: 'unsupported_format',
    mimeType: 'application/octet-stream',
    hasVideo: false,
    reason: knownUnsupported ?? `Unsupported file format (${ext || 'unknown'}).`,
  };
}

function hasCompleteUniqueTrackTags<
  T extends Pick<ScannedImportEntry, 'detectedDiscNumber' | 'detectedTrackNumber'>,
>(entries: ReadonlyArray<T>): boolean {
  if (entries.length === 0) return false;
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.detectedTrackNumber === null || !Number.isFinite(entry.detectedTrackNumber)) {
      return false;
    }
    const key = `${entry.detectedDiscNumber ?? 1}:${entry.detectedTrackNumber}`;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

export function sortImportEntriesNaturally<
  T extends Pick<
    ScannedImportEntry,
    'detectedDiscNumber' | 'detectedTrackNumber' | 'originalPath'
  >,
>(entries: T[]): T[] {
  const useTagOrder = hasCompleteUniqueTrackTags(entries);
  return [...entries].sort((a, b) => {
    if (useTagOrder) {
      const aDisc = a.detectedDiscNumber ?? 1;
      const bDisc = b.detectedDiscNumber ?? 1;
      if (aDisc !== bDisc) {
        return aDisc - bDisc;
      }
      const aTrack = a.detectedTrackNumber ?? 0;
      const bTrack = b.detectedTrackNumber ?? 0;
      if (aTrack !== bTrack) {
        return aTrack - bTrack;
      }
    }
    return naturalCollator.compare(a.originalPath, b.originalPath);
  });
}

export async function computeImportFingerprint(
  entries: ReadonlyArray<{ name: string; size: number }>,
): Promise<string> {
  const canonical = [...entries]
    .map((e) => `${getBaseName(e.name).toLowerCase()}:${e.size}`)
    .sort((a, b) => naturalCollator.compare(a, b))
    .join('|');
  const encoded = new TextEncoder().encode(canonical);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function inferSuggestedMediaCategory(params: {
  tracks: ReadonlyArray<Pick<ScannedImportEntry, 'hasVideo' | 'detectedDurationSec' | 'originalPath'>>;
  inferredTitle: string;
  manifestCategory?: MediaCategory | null;
}): MediaCategory {
  if (params.manifestCategory) {
    return params.manifestCategory;
  }

  const anyVideo = params.tracks.some((t) => t.hasVideo);
  const anyM4b = params.tracks.some((t) => t.originalPath.toLowerCase().endsWith('.m4b'));
  const totalDurationSec = params.tracks.reduce(
    (sum, t) => sum + (t.detectedDurationSec ?? 0),
    0,
  );
  const hintText = `${params.inferredTitle} ${params.tracks.map((t) => t.originalPath).join(' ')}`;

  const hasPodcastCue = /\b(podcast|episode|ep\.?\s*\d+|interview)\b/i.test(hintText);
  const hasBookCue =
    anyM4b ||
    /\b(audiobook|book\s*summary|animated\s*book|librivox|chapter|narrated|unabridged|book\s*[ivx\d]+|part\s*\d+)\b|_\d+kb\b/i.test(
      hintText,
    );
  const hasMusicCue =
    /\b(official\s*audio|official\s*video|lyric\s*video|single|album|soundtrack|ost)\b|(?:^|[/\\])(?:music|songs)(?:[/\\]|$)/i.test(
      hintText,
    );

  if (hasPodcastCue && !hasBookCue) {
    return anyVideo ? 'podcast_video' : 'podcast_audio';
  }
  if (hasBookCue) {
    return 'audiobook';
  }
  if (hasMusicCue) {
    return 'music';
  }

  const tracksWithDur = params.tracks.filter((t) => (t.detectedDurationSec ?? 0) > 0);
  if (tracksWithDur.length > 1) {
    const maxTrackSec = Math.max(...tracksWithDur.map((t) => t.detectedDurationSec ?? 0));
    const avgTrackSec = totalDurationSec / tracksWithDur.length;
    if (maxTrackSec < MUSIC_MAX_DURATION_SEC && avgTrackSec < 8 * 60) {
      return 'music';
    }
  }

  if (anyVideo) {
    if (totalDurationSec > 0 && totalDurationSec < MUSIC_MAX_DURATION_SEC) {
      return 'music';
    }
    return 'podcast_video';
  }

  if (totalDurationSec > 0 && totalDurationSec < MUSIC_MAX_DURATION_SEC) {
    return 'music';
  }
  return 'audiobook';
}
