import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImportModal } from '../../src/components/import/ImportModal';
import { classifyImportFile } from '../../src/lib/import/classifier';
import {
  hasNativeAndroidMediaBridge,
  importNativeScannedTracks,
  pickNativeFolder,
  scanNativeDeviceAudio,
  type NativeScannedEntry,
} from '../../src/lib/import/native-android-scanner';
import { resolveChapterMediaSource } from '../../src/lib/player/source-resolver';
import { listItems, resetDatabaseForTests } from '../../src/lib/storage/db';
import { SettingsPage } from '../../src/pages/SettingsPage';
import type { TrackChapter } from '../../src/types/media';

describe('native Android scanner & Capacitor media playback', () => {
  beforeEach(async () => {
    await resetDatabaseForTests();
  });

  afterEach(() => {
    cleanup();
    const win = window as Window & {
      BookTapeNative?: unknown;
      __onBookTapeNativeScan?: unknown;
    };
    delete win.BookTapeNative;
    delete win.__onBookTapeNativeScan;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('classifies lossless .flac and .wav alongside .mp3/.m4a/.m4b/.aac', () => {
    expect(classifyImportFile('Audio/lecture.flac', 20_000_000)).toMatchObject({
      status: 'ready',
      mimeType: 'audio/flac',
      hasVideo: false,
    });
    expect(classifyImportFile('Audio/chapter.wav', 15_000_000)).toMatchObject({
      status: 'ready',
      mimeType: 'audio/wav',
      hasVideo: false,
    });
    // Preserves v1 OPFS/iOS caveat for .ogg in ZIPs
    expect(classifyImportFile('Book/legacy.ogg', 4096)).toMatchObject({
      status: 'unsupported_format',
    });
  });

  it('resolves _capacitor_content_ tracks via typed Blob URL for full seekability', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: { 'Content-Type': 'audio/flac' },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const createObjectUrl = vi.fn((blob: Blob) => `blob:test/${blob.type}/${blob.size}`);
    const revokeObjectUrl = vi.fn();

    const chapter: TrackChapter = {
      id: 'ch-native-1',
      itemId: 'item-native-1',
      chapterNumber: 1,
      title: 'Chapter One',
      durationSec: 210,
      fileSizeBytes: 5_000_000,
      mimeType: 'audio/flac',
      source: {
        kind: 'remote',
        url: 'https://localhost/_capacitor_content_/media/external/audio/media/42',
      },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: Date.now(),
    };

    const resolved = await resolveChapterMediaSource(chapter, {
      createObjectUrl,
      revokeObjectUrl,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://localhost/_capacitor_content_/media/external/audio/media/42',
    );
    expect(resolved.url).toBe('blob:test/audio/flac/4');
    resolved.revoke();
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:test/audio/flac/4');
  });

  it('recovers via BookTapeNative.materializeDeviceMedia when _capacitor_content_ returns 404', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/_capacitor_content_/')) {
        return Promise.resolve(new Response(null, { status: 404 }));
      }
      return Promise.resolve(
        new Response(new Uint8Array([9, 8, 7, 6]), {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const win = window as Window & {
      BookTapeNative?: {
        materializeDeviceMedia?: (reqId: string, urlOrUri: string, fileName: string) => void;
      };
      __onBookTapeDeviceMediaResolved?: (json: string) => void;
    };
    win.BookTapeNative = {
      materializeDeviceMedia: vi.fn((reqId: string) => {
        setTimeout(() => {
          win.__onBookTapeDeviceMediaResolved?.(
            JSON.stringify({
              requestId: reqId,
              ok: true,
              filePath: '/data/user/0/com.booktape.app/files/booktape_media_cache/dev_1234.mp3',
              mimeType: 'audio/mpeg',
            }),
          );
        }, 0);
      }),
    };

    const createObjectUrl = vi.fn((blob: Blob) => `blob:recovered/${blob.type}/${blob.size}`);
    const chapter: TrackChapter = {
      id: 'ch-native-404',
      itemId: 'item-native-1',
      chapterNumber: 1,
      title: 'Previous Track',
      durationSec: 180,
      fileSizeBytes: 4_000_000,
      mimeType: 'audio/mpeg',
      source: {
        kind: 'remote',
        url: 'https://localhost/_capacitor_content_/media/external/audio/media/99',
      },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: Date.now(),
    };

    try {
      const resolved = await resolveChapterMediaSource(chapter, {
        createObjectUrl,
        revokeObjectUrl: vi.fn(),
      });
      expect(win.BookTapeNative.materializeDeviceMedia).toHaveBeenCalled();
      expect(resolved.url).toBe('blob:recovered/audio/mpeg/4');
    } finally {
      delete win.__onBookTapeDeviceMediaResolved;
    }
  });

  it('imports 205 scanned audio files independently as audiobooks, keeps .zip books separate, and deduplicates re-scans', async () => {
    const entries: NativeScannedEntry[] = Array.from({ length: 205 }, (_, idx) => ({
      uri: `content://media/external/audio/media/${idx + 1}`,
      fileName: `Part ${idx + 1}.mp3`,
      relativePath: `Audiobooks/Lectures/Part ${idx + 1}.mp3`,
      sizeBytes: 3_000_000 + idx,
      mimeType: 'audio/mpeg',
      isZip: false,
      title: `Lecture ${idx + 1}`,
      artist: 'Speaker Name',
      album: 'Collected Lectures',
      year: 2022,
      durationSec: 215,
      coverPath: idx === 0 ? '/data/user/0/com.booktape.app/files/booktape_covers/alb_1.jpg' : undefined,
    }));

    entries.push({
      uri: 'content://com.android.externalstorage.documents/document/primary%3AAudiobooks%2FDune.zip',
      fileName: 'Dune.zip',
      relativePath: 'Dune.zip',
      sizeBytes: 512,
      mimeType: 'application/zip',
      isZip: true,
    });

    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(new Uint8Array([80, 75, 3, 4]), { status: 200 })),
    );
    const convertSrc = (p: string) =>
      p.startsWith('content://')
        ? `https://localhost/_capacitor_content_/${encodeURIComponent(p)}`
        : `https://localhost/_capacitor_file_${p}`;

    const first = await importNativeScannedTracks(entries, {
      sourceKind: 'folder',
      fetchFn: fetchMock as unknown as typeof fetch,
      convertFileSrcFn: convertSrc,
    });

    expect(first.added).toHaveLength(205);
    expect(first.added.every((item) => item.mediaCategory === 'audiobook')).toBe(true);
    expect(first.added[0]?.coverSource).toEqual({
      kind: 'remote',
      url: 'https://localhost/_capacitor_file_/data/user/0/com.booktape.app/files/booktape_covers/alb_1.jpg',
    });
    expect(first.zipFiles).toHaveLength(1);
    expect(first.zipFiles[0]?.name).toBe('Dune.zip');

    const stored = await listItems();
    expect(stored).toHaveLength(205);

    const second = await importNativeScannedTracks(entries.filter((e) => !e.isZip), {
      sourceKind: 'device',
      convertFileSrcFn: convertSrc,
    });
    expect(second.added).toHaveLength(0);
    expect(second.skippedCount).toBe(205);
  });

  it('wires native bridge folder picker & Settings phone audio scanner when inside APK', async () => {
    const openFolderPicker = vi.fn(() => {
      const win = window as Window & { __onBookTapeNativeScan?: (json: string) => void };
      setTimeout(() => {
        win.__onBookTapeNativeScan?.(
          JSON.stringify({
            source: 'folder',
            ok: true,
            items: [
              {
                uri: 'content://doc/track1.flac',
                fileName: 'lecture1.flac',
                relativePath: 'Audiobooks/lecture1.flac',
                sizeBytes: 12_345_678,
                mimeType: 'audio/flac',
                isZip: false,
                title: 'Ethics Lecture',
                artist: 'Speaker One',
                durationSec: 230,
              },
            ],
          }),
        );
      }, 0);
    });

    const scanDeviceAudio = vi.fn((scope: string) => {
      const win = window as Window & { __onBookTapeNativeScan?: (json: string) => void };
      setTimeout(() => {
        win.__onBookTapeNativeScan?.(
          JSON.stringify({
            source: 'device',
            ok: true,
            items: [
              {
                uri: `content://media/${scope}/200`,
                fileName: 'Episode200.mp3',
                relativePath: 'Downloads/Episode200.mp3',
                sizeBytes: 4_200_000,
                mimeType: 'audio/mpeg',
                isZip: false,
                title: 'Episode 200',
                artist: 'Narrator',
                durationSec: 195,
              },
            ],
          }),
        );
      }, 0);
    });

    (window as Window & { BookTapeNative?: unknown }).BookTapeNative = {
      hasNativeMediaBridge: () => true,
      openFolderPicker,
      scanDeviceAudio,
    };

    expect(hasNativeAndroidMediaBridge()).toBe(true);

    // Direct API test
    const picked = await pickNativeFolder();
    expect(picked.ok).toBe(true);
    expect(picked.items[0]?.fileName).toBe('lecture1.flac');

    const scanned = await scanNativeDeviceAudio('downloads');
    expect(scanned.ok).toBe(true);
    expect(scanDeviceAudio).toHaveBeenCalledWith('downloads');

    // ImportModal wires Choose Folder to native openFolderPicker
    const onImported = vi.fn();
    render(<ImportModal open onClose={() => {}} onImported={onImported} />);
    expect(screen.getByRole('button', { name: /Scan Phone Audio Library/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Choose Folder/i }));

    await waitFor(() => {
      expect(onImported).toHaveBeenCalledTimes(1);
    });
    expect(openFolderPicker).toHaveBeenCalledTimes(2);
    cleanup();

    // SettingsPage renders folder scope + Scan Phone Audio + Open Audiobooks link
    const onOpenAudiobooks = vi.fn();
    render(<SettingsPage onOpenAudiobooks={onOpenAudiobooks} />);
    fireEvent.change(screen.getByLabelText('Phone audio folder scope'), {
      target: { value: 'downloads' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Scan Phone Audio/i }));

    await waitFor(() => {
      expect(screen.getByText(/Added 1 item/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Open Audiobooks/i }));
    expect(onOpenAudiobooks).toHaveBeenCalledTimes(1);

    // Repeat scan with identical URI or matching (fileName + sizeBytes) creates zero duplicates
    const dupEntries: NativeScannedEntry[] = [
      {
        uri: 'content://media/downloads/200',
        fileName: 'Episode200.mp3',
        relativePath: 'Downloads/Episode200.mp3',
        sizeBytes: 4_200_000,
        mimeType: 'audio/mpeg',
        isZip: false,
        title: 'Episode 200',
        artist: 'Narrator',
        durationSec: 195,
      },
      {
        uri: 'content://media/external/audio/media/999-copy',
        fileName: 'Episode200.mp3',
        relativePath: 'Audiobooks/Episode200.mp3',
        sizeBytes: 4_200_000,
        mimeType: 'audio/mpeg',
        isZip: false,
        title: 'Episode 200',
        artist: 'Narrator',
        durationSec: 195,
      },
    ];
    const dupRes = await importNativeScannedTracks(dupEntries, {
      sourceKind: 'device',
      convertFileSrcFn: (p) => `https://localhost/${p}`,
    });
    expect(dupRes.added).toHaveLength(0);
    expect(dupRes.skippedCount).toBe(2);
    expect(await listItems()).toHaveLength(2);
  });
});
