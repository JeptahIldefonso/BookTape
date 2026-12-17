import { Capacitor } from '@capacitor/core';
import { useLibraryStore } from '../../stores/library-store';
import type { LibraryItem, MediaCategory, TrackChapter } from '../../types/media';
import {
  listChaptersByItem,
  listItems,
  saveItemsWithChaptersBatch,
} from '../storage/db';
import { createSafeId } from '../storage/id';
import {
  computeImportFingerprint,
  inferSuggestedMediaCategory,
  stripFileExtension,
} from './classifier';

export type NativeAudioScope = 'all' | 'music' | 'downloads' | 'audio';

export interface NativeScannedEntry {
  uri: string;
  fileName: string;
  relativePath: string;
  sizeBytes: number;
  mimeType: string;
  isZip: boolean;
  title?: string;
  artist?: string;
  album?: string;
  year?: number;
  durationSec?: number;
  coverPath?: string;
}

export interface NativeScanResult {
  source: 'folder' | 'device';
  ok: boolean;
  items: NativeScannedEntry[];
  message?: string;
}

interface BookTapeNativeBridge {
  hasNativeMediaBridge?: () => boolean;
  openFolderPicker?: () => void;
  scanDeviceAudio?: (scope: string) => void;
  setLightTheme?: (isLight: boolean) => void;
}

type NativeWindow = Window & {
  BookTapeNative?: BookTapeNativeBridge;
  __onBookTapeNativeScan?: (payloadJson: string) => void;
};

let activeScanResolver: ((result: NativeScanResult) => void) | null = null;

function getNativeWindow(): NativeWindow | null {
  if (typeof window === 'undefined') return null;
  return window;
}

export function hasNativeAndroidMediaBridge(): boolean {
  const win = getNativeWindow();
  if (!win?.BookTapeNative?.hasNativeMediaBridge) return false;
  try {
    return Boolean(win.BookTapeNative.hasNativeMediaBridge());
  } catch {
    return false;
  }
}

function invokeNativeScan(
  source: 'folder' | 'device',
  invoke: (bridge: BookTapeNativeBridge) => void,
): Promise<NativeScanResult> {
  const win = getNativeWindow();
  const bridge = win?.BookTapeNative;
  if (!win || !bridge || !hasNativeAndroidMediaBridge()) {
    return Promise.resolve({
      source,
      ok: false,
      items: [],
      message: 'Native Android storage access is only available inside the installed BookTape APK.',
    });
  }

  if (activeScanResolver) {
    activeScanResolver({
      source,
      ok: false,
      items: [],
      message: 'Cancelled',
    });
    activeScanResolver = null;
  }

  return new Promise<NativeScanResult>((resolve) => {
    activeScanResolver = resolve;

    win.__onBookTapeNativeScan = (payloadJson: string) => {
      const resolver = activeScanResolver;
      activeScanResolver = null;
      if (!resolver) return;

      try {
        const parsed = JSON.parse(payloadJson) as Partial<NativeScanResult>;
        resolver({
          source: parsed.source === 'device' ? 'device' : 'folder',
          ok: Boolean(parsed.ok),
          items: Array.isArray(parsed.items) ? parsed.items : [],
          message: typeof parsed.message === 'string' ? parsed.message : undefined,
        });
      } catch {
        resolver({
          source,
          ok: false,
          items: [],
          message: 'Unable to read scan results from Android storage.',
        });
      }
    };

    try {
      invoke(bridge);
    } catch (err) {
      activeScanResolver = null;
      resolve({
        source,
        ok: false,
        items: [],
        message: err instanceof Error ? err.message : 'Failed to open native Android picker.',
      });
    }
  });
}

export function pickNativeFolder(): Promise<NativeScanResult> {
  return invokeNativeScan('folder', (bridge) => {
    if (!bridge.openFolderPicker) {
      throw new Error('Folder picker bridge is unavailable in this APK version.');
    }
    bridge.openFolderPicker();
  });
}

export function scanNativeDeviceAudio(scope: NativeAudioScope = 'all'): Promise<NativeScanResult> {
  return invokeNativeScan('device', (bridge) => {
    if (!bridge.scanDeviceAudio) {
      throw new Error('Audio scanner bridge is unavailable in this APK version.');
    }
    bridge.scanDeviceAudio(scope);
  });
}

export async function importNativeScannedTracks(
  entries: ReadonlyArray<NativeScannedEntry>,
  options: {
    categoryOverride?: 'auto' | MediaCategory;
    sourceKind?: 'folder' | 'device';
    fetchFn?: typeof fetch;
    convertFileSrcFn?: (path: string) => string;
  } = {},
): Promise<{
  added: LibraryItem[];
  skippedCount: number;
  zipFiles: File[];
}> {
  const categoryOverride = options.categoryOverride ?? 'auto';
  const fetchFn = options.fetchFn ?? fetch;
  const convertSrc = options.convertFileSrcFn ?? ((path: string) => Capacitor.convertFileSrc(path));

  const zipEntries = entries.filter((e) => e.isZip);
  const mediaEntries = entries.filter((e) => !e.isZip);

  const zipFiles: File[] = [];
  for (const zipEntry of zipEntries) {
    try {
      const res = await fetchFn(convertSrc(zipEntry.uri));
      if (!res.ok) continue;
      const blob = await res.blob();
      zipFiles.push(
        new File([blob], zipEntry.fileName, { type: zipEntry.mimeType || 'application/zip' }),
      );
    } catch {
      // Skip unreadable ZIP cleanly
    }
  }

  if (mediaEntries.length === 0) {
    return { added: [], skippedCount: 0, zipFiles };
  }

  const existingItems = await listItems();
  const existingChapters = (
    await Promise.all(existingItems.map((it) => listChaptersByItem(it.id)))
  ).flat();

  const seenFingerprints = new Set(existingItems.map((it) => it.fingerprint));
  const seenSourceUris = new Set<string>();
  const seenNameSizeKeys = new Set<string>();

  for (const ch of existingChapters) {
    if (ch.nativeUri) seenSourceUris.add(ch.nativeUri.trim());
    if (ch.source.kind === 'remote') seenSourceUris.add(ch.source.url.trim());
    if (ch.originalFileName) {
      seenNameSizeKeys.add(`${ch.originalFileName.trim().toLowerCase()}:${ch.fileSizeBytes}`);
    }
    if (ch.title.trim() && ch.fileSizeBytes > 0) {
      seenNameSizeKeys.add(`${stripFileExtension(ch.title.trim()).toLowerCase()}:${ch.fileSizeBytes}`);
    }
  }

  const computedFingerprints = await Promise.all(
    mediaEntries.map((entry) =>
      computeImportFingerprint([{ name: entry.fileName, size: entry.sizeBytes }]),
    ),
  );

  const recordsToSave: Array<{ item: LibraryItem; chapters: TrackChapter[] }> = [];
  let skippedCount = 0;

  for (let i = 0; i < mediaEntries.length; i++) {
    const entry = mediaEntries[i];
    const fingerprint = computedFingerprints[i];
    if (!entry || !fingerprint) continue;

    const cleanRawUri = entry.uri.trim();
    const convertedUri = convertSrc(entry.uri).trim();
    const fileNameSizeKey = `${entry.fileName.trim().toLowerCase()}:${entry.sizeBytes}`;
    const relPathSizeKey = `${(entry.relativePath || entry.fileName).trim().toLowerCase()}:${entry.sizeBytes}`;
    const baseTitleSizeKey = `${stripFileExtension(entry.fileName.trim()).toLowerCase()}:${entry.sizeBytes}`;

    if (
      seenFingerprints.has(fingerprint) ||
      seenSourceUris.has(cleanRawUri) ||
      seenSourceUris.has(convertedUri) ||
      seenNameSizeKeys.has(fileNameSizeKey) ||
      seenNameSizeKeys.has(relPathSizeKey) ||
      (entry.sizeBytes > 0 && seenNameSizeKeys.has(baseTitleSizeKey))
    ) {
      skippedCount++;
      continue;
    }
    seenFingerprints.add(fingerprint);
    seenSourceUris.add(cleanRawUri);
    seenSourceUris.add(convertedUri);
    seenNameSizeKeys.add(fileNameSizeKey);
    seenNameSizeKeys.add(relPathSizeKey);
    if (entry.sizeBytes > 0) {
      seenNameSizeKeys.add(baseTitleSizeKey);
    }

    const mimeLower = entry.mimeType.toLowerCase();
    const hasVideo = mimeLower.startsWith('video/');
    const cleanTitle =
      (entry.title?.trim() || stripFileExtension(entry.fileName)).trim() || entry.fileName;
    const cleanAuthor = entry.artist?.trim() || 'Unknown Author';
    const safeYear =
      typeof entry.year === 'number' && entry.year >= 1900 && entry.year <= 2100
        ? entry.year
        : null;
    const durationSec =
      typeof entry.durationSec === 'number' &&
      Number.isFinite(entry.durationSec) &&
      entry.durationSec > 0
        ? Math.round(entry.durationSec)
        : 0;

    let mediaCategory: MediaCategory;
    if (categoryOverride !== 'auto') {
      mediaCategory = categoryOverride;
    } else {
      const hintPath = entry.relativePath || entry.fileName;
      mediaCategory = inferSuggestedMediaCategory({
        tracks: [{ hasVideo, detectedDurationSec: durationSec, originalPath: hintPath }],
        inferredTitle: entry.album ? `${entry.album} ${cleanTitle}` : cleanTitle,
      });
      // MediaStore device audio scan items without book/podcast keywords default to music if duration was not embedded
      if (
        options.sourceKind === 'device' &&
        durationSec === 0 &&
        mediaCategory === 'audiobook' &&
        !/\b(audiobook|librivox|chapter|narrated|unabridged|podcast|episode)\b/i.test(
          `${cleanTitle} ${hintPath}`,
        )
      ) {
        mediaCategory = 'music';
      }
    }

    const itemId = createSafeId();
    const chapterId = createSafeId();
    const now = Date.now();
    const trackUrl = convertSrc(entry.uri);
    const coverUrl = entry.coverPath ? convertSrc(entry.coverPath) : null;

    const item: LibraryItem = {
      id: itemId,
      sourceType: 'local_import',
      mediaCategory,
      title: cleanTitle,
      author: cleanAuthor,
      narrator: null,
      year: safeYear,
      description: entry.album ? `Album: ${entry.album}` : '',
      coverSource: coverUrl ? { kind: 'remote', url: coverUrl } : null,
      coverMimeType: coverUrl ? 'image/jpeg' : null,
      totalDurationSec: durationSec,
      chapterCount: 1,
      fingerprint,
      completionState: 'not_started',
      createdAt: now,
      updatedAt: now,
    };

    const chapter: TrackChapter = {
      id: chapterId,
      itemId,
      chapterNumber: 1,
      title: cleanTitle,
      durationSec,
      fileSizeBytes: Math.max(0, entry.sizeBytes),
      mimeType: entry.mimeType || 'audio/mpeg',
      source: { kind: 'remote', url: trackUrl },
      nativeUri: entry.uri,
      originalFileName: entry.fileName,
      hasVideo,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: now,
    };

    recordsToSave.push({ item, chapters: [chapter] });
  }

  if (recordsToSave.length > 0) {
    await saveItemsWithChaptersBatch(recordsToSave);
  }
  await useLibraryStore.getState().loadLibrary();

  return {
    added: recordsToSave.map((r) => r.item),
    skippedCount,
    zipFiles,
  };
}
