import { useLibraryStore } from '../../stores/library-store';
import { usePlayerStore } from '../../stores/player-store';
import type { LibraryItem, MediaCategory, MediaSourceRef, TrackChapter } from '../../types/media';
import { getExtension } from '../import/classifier';
import { acquireScreenWakeLock } from '../import/wake-lock';
import { requestPersistentStorage } from '../storage/capabilities';
import { findItemByFingerprint, saveItemWithChapters } from '../storage/db';
import { createSafeId } from '../storage/id';
import { deleteOpfsDir, writeOpfsBlob } from '../storage/opfs-client';
import { assertHttpsUrl, remoteDownloadBlob } from './remote-fetch';
import type { DiscoverCatalogItem, DiscoverChapter } from './types';

export interface DiscoverDownloadProgress {
  completedCount: number;
  totalCount: number;
  currentTitle: string;
  bytesLoaded: number;
  totalBytes: number;
}

const MIME_TO_AUDIO_EXT: Record<string, string> = {
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/ogg': '.ogg',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
};

function resolveChapterExtension(url: string, mimeType: string): string {
  const fromUrl = getExtension(url.split('?')[0] ?? '');
  if (fromUrl) return fromUrl;
  return MIME_TO_AUDIO_EXT[mimeType.toLowerCase()] ?? '.mp3';
}

function resolveDiscoverCategory(item: DiscoverCatalogItem, chapters: DiscoverChapter[]): MediaCategory {
  if (item.mode === 'video_knowledge' || item.fingerprintHint.startsWith('discover:official-match:')) {
    return 'video_knowledge';
  }
  if (item.mode === 'audiobooks') return 'audiobook';
  return chapters.some((c) => c.hasVideo) ? 'podcast_video' : 'podcast_audio';
}

export function buildStreamingLibraryItem(item: DiscoverCatalogItem): {
  libraryItem: LibraryItem;
  chapters: TrackChapter[];
} {
  const now = Date.now();
  const itemId = `stream-${item.id}`;
  const chapters: TrackChapter[] = item.chapters.map((ch, idx) => {
    const safeUrl = assertHttpsUrl(ch.streamUrl);
    return {
      id: `${itemId}-ch-${ch.chapterNumber || idx + 1}`,
      itemId,
      chapterNumber: ch.chapterNumber || idx + 1,
      title: ch.title,
      durationSec: ch.durationSec,
      fileSizeBytes: ch.fileSizeBytes,
      mimeType: ch.mimeType || 'audio/mpeg',
      source: {
        kind: 'remote',
        url: safeUrl,
        mimeType: ch.mimeType || 'audio/mpeg',
      },
      hasVideo: ch.hasVideo,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: now,
    };
  });

  const safeCover = item.coverUrl ? assertHttpsUrl(item.coverUrl) : null;
  const totalDur =
    item.totalDurationSec || chapters.reduce((sum, ch) => sum + ch.durationSec, 0);

  const libraryItem: LibraryItem = {
    id: itemId,
    sourceType: 'remote_catalog',
    provider: item.provider,
    mediaCategory: resolveDiscoverCategory(item, item.chapters),
    title: item.title,
    author: item.author,
    narrator: item.narrator,
    year: item.year,
    description: item.description,
    coverSource: safeCover ? { kind: 'remote', url: safeCover, mimeType: 'image/jpeg' } : null,
    coverMimeType: safeCover ? 'image/jpeg' : null,
    totalDurationSec: totalDur,
    chapterCount: chapters.length,
    fingerprint: item.fingerprintHint,
    completionState: 'not_started',
    createdAt: now,
    updatedAt: now,
  };

  return { libraryItem, chapters };
}

export async function streamDiscoverItemNow(
  item: DiscoverCatalogItem,
  startChapterIndex = 0,
): Promise<void> {
  if (item.chapters.length === 0) {
    throw new Error('No playable chapters or episodes were found for this item.');
  }
  const { libraryItem, chapters } = buildStreamingLibraryItem(item);
  const startChapter = chapters[startChapterIndex] ?? chapters[0];
  await usePlayerStore.getState().actions?.playBook(libraryItem, chapters, startChapter, 0);
}

export async function downloadDiscoverItemOffline(
  item: DiscoverCatalogItem,
  options: {
    chapterIndices?: number[];
    onProgress?: (progress: DiscoverDownloadProgress) => void;
    signal?: AbortSignal;
    writeBlobFn?: typeof writeOpfsBlob;
    deleteDirFn?: typeof deleteOpfsDir;
    downloadBlobFn?: typeof remoteDownloadBlob;
  } = {},
): Promise<{ item: LibraryItem; chapters: TrackChapter[] }> {
  const sourceChapters = options.chapterIndices?.length
    ? options.chapterIndices
        .map((idx) => item.chapters[idx])
        .filter((ch): ch is DiscoverChapter => Boolean(ch))
    : item.chapters;

  if (sourceChapters.length === 0) {
    throw new Error('No downloadable chapters or episodes are available.');
  }

  const fingerprint =
    options.chapterIndices?.length === 1 && sourceChapters[0]
      ? `${item.fingerprintHint}:ep:${sourceChapters[0].chapterNumber}`
      : item.fingerprintHint;

  const existing = await findItemByFingerprint(fingerprint);
  if (existing) {
    await useLibraryStore.getState().loadLibrary();
    const existingChapters = useLibraryStore.getState().chaptersByItem.get(existing.id) ?? [];
    if (existingChapters.length > 0) {
      return { item: existing, chapters: existingChapters };
    }
  }

  const writeBlob = options.writeBlobFn ?? writeOpfsBlob;
  const removeDir = options.deleteDirFn ?? deleteOpfsDir;
  const fetchBlob = options.downloadBlobFn ?? remoteDownloadBlob;

  const itemId = createSafeId();
  const now = Date.now();
  const releaseWakeLock = await acquireScreenWakeLock();
  void requestPersistentStorage();

  try {
    let coverSource: MediaSourceRef | null = null;
    let coverMimeType: string | null = null;

    if (item.coverUrl) {
      try {
        const safeCoverUrl = assertHttpsUrl(item.coverUrl);
        let coverSavedLocally = false;
        try {
          const { blob, mimeType } = await fetchBlob(safeCoverUrl, 'cover.jpg', {
            signal: options.signal,
          });
          if (blob.size > 0) {
            const ext = mimeType.includes('png')
              ? '.png'
              : mimeType.includes('webp')
                ? '.webp'
                : '.jpg';
            const coverPath = `books/${itemId}/cover${ext}`;
            await writeBlob(coverPath, blob);
            coverMimeType = mimeType.startsWith('image/') ? mimeType : 'image/jpeg';
            coverSource = { kind: 'local', path: coverPath, mimeType: coverMimeType };
            coverSavedLocally = true;
          }
        } catch (err) {
          if (options.signal?.aborted) throw err;
        }
        // Keep the native remote artwork URL when CORS blocks raw browser bytes so the thumbnail stays visible
        if (!coverSavedLocally) {
          coverMimeType = 'image/jpeg';
          coverSource = { kind: 'remote', url: safeCoverUrl, mimeType: 'image/jpeg' };
        }
      } catch (err) {
        if (options.signal?.aborted) throw err;
      }
    }

    const savedChapters: TrackChapter[] = [];
    for (let i = 0; i < sourceChapters.length; i++) {
      const ch = sourceChapters[i];
      if (!ch) continue;
      if (options.signal?.aborted) {
        throw new DOMException('Download aborted', 'AbortError');
      }

      const safeUrl = assertHttpsUrl(ch.streamUrl);
      const ext = resolveChapterExtension(safeUrl, ch.mimeType);
      const chapterId = createSafeId();
      const opfsPath = `books/${itemId}/${chapterId}${ext}`;

      const { blob, mimeType: serverMime } = await fetchBlob(safeUrl, `${chapterId}${ext}`, {
        signal: options.signal,
        onProgress: (loaded, total) => {
          options.onProgress?.({
            completedCount: i,
            totalCount: sourceChapters.length,
            currentTitle: ch.title,
            bytesLoaded: loaded,
            totalBytes: total,
          });
        },
      });

      if (blob.size === 0) {
        throw new Error(`Downloaded empty media stream for "${ch.title}".`);
      }

      const finalMime = ch.mimeType || serverMime || 'audio/mpeg';
      await writeBlob(opfsPath, new Blob([blob], { type: finalMime }));

      savedChapters.push({
        id: chapterId,
        itemId,
        chapterNumber: i + 1,
        title: ch.title,
        durationSec: ch.durationSec,
        fileSizeBytes: blob.size,
        mimeType: finalMime,
        source: { kind: 'local', path: opfsPath, mimeType: finalMime },
        hasVideo: ch.hasVideo,
        startTimeSec: null,
        endTimeSec: null,
        transferState: 'verified',
        updatedAt: now,
      });

      options.onProgress?.({
        completedCount: i + 1,
        totalCount: sourceChapters.length,
        currentTitle: ch.title,
        bytesLoaded: blob.size,
        totalBytes: blob.size,
      });
    }

    const totalDurationSec =
      savedChapters.reduce((sum, c) => sum + c.durationSec, 0) || item.totalDurationSec;
    const isSingleEpisode =
      options.chapterIndices?.length === 1 && sourceChapters[0] !== undefined;

    const savedItem: LibraryItem = {
      id: itemId,
      sourceType: 'local_import',
      provider: item.provider,
      mediaCategory: resolveDiscoverCategory(item, sourceChapters),
      title: isSingleEpisode && sourceChapters[0] ? `${item.title}: ${sourceChapters[0].title}` : item.title,
      author: item.author,
      narrator: item.narrator,
      year: item.year,
      description: item.description,
      coverSource,
      coverMimeType,
      totalDurationSec,
      chapterCount: savedChapters.length,
      fingerprint,
      ...(item.videoId ? { videoId: item.videoId } : {}),
      completionState: 'not_started',
      createdAt: now,
      updatedAt: now,
    };

    await saveItemWithChapters(savedItem, savedChapters);
    await useLibraryStore.getState().loadLibrary();
    return { item: savedItem, chapters: savedChapters };
  } catch (err) {
    await removeDir(`books/${itemId}`).catch(() => {});
    throw err;
  } finally {
    await releaseWakeLock();
  }
}
