import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerChrome } from '../../src/components/player/PlayerChrome';
import { PlayerProvider } from '../../src/components/player/PlayerProvider';
import { sortImportEntriesNaturally } from '../../src/lib/import/classifier';
import { getProgress, resetDatabaseForTests, saveItemWithChapters, saveProgress } from '../../src/lib/storage/db';
import { PlaylistsPage } from '../../src/pages/PlaylistsPage';
import { useLibraryStore } from '../../src/stores/library-store';
import { usePlayerStore } from '../../src/stores/player-store';
import type { LibraryItem, ScannedImportEntry, TrackChapter } from '../../src/types/media';
import { buildPortableBookZip } from '../../src/workers/export-ops';
import { scanInputFiles } from '../../src/workers/import-ops';
import { writeStreamAtomicSync, type OpfsDirHandleLike, type OpfsFileHandleLike, type OpfsSyncHandleLike } from '../../src/workers/opfs-ops';

function createMemoryOpfs(initial: Record<string, Uint8Array> = {}) {
  const files = new Map<string, Uint8Array>(Object.entries(initial));
  function makeFileHandle(fullPath: string): OpfsFileHandleLike {
    return {
      name: fullPath.split('/').pop() ?? fullPath,
      getFile(): Promise<File> {
        const bytes = files.get(fullPath) ?? new Uint8Array(0);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        return Promise.resolve(new File([copy], fullPath.split('/').pop() ?? 'file'));
      },
      createSyncAccessHandle(): Promise<OpfsSyncHandleLike> {
        let buf = new Uint8Array(0);
        return Promise.resolve({
          write(data: AllowSharedBufferSource, opts?: { at?: number }): number {
            const view =
              data instanceof Uint8Array
                ? data
                : ArrayBuffer.isView(data)
                  ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
                  : new Uint8Array(data);
            const at = opts?.at ?? 0;
            const next = new Uint8Array(Math.max(buf.byteLength, at + view.byteLength));
            next.set(buf);
            next.set(view, at);
            buf = next;
            return view.byteLength;
          },
          flush(): void {
            files.set(fullPath, new Uint8Array(buf));
          },
          close(): void {
            files.set(fullPath, new Uint8Array(buf));
          },
          truncate(s: number): void {
            buf = buf.slice(0, s);
          },
        });
      },
    };
  }
  function makeDir(prefix: string): OpfsDirHandleLike {
    return {
      getDirectoryHandle(n: string): Promise<OpfsDirHandleLike> {
        return Promise.resolve(makeDir(prefix ? `${prefix}/${n}` : n));
      },
      getFileHandle(n: string): Promise<OpfsFileHandleLike> {
        return Promise.resolve(makeFileHandle(prefix ? `${prefix}/${n}` : n));
      },
      removeEntry(n: string): Promise<void> {
        files.delete(prefix ? `${prefix}/${n}` : n);
        return Promise.resolve();
      },
    };
  }
  return { root: makeDir(''), files };
}

describe('Adversarial Review Regressions (Critical & Important)', () => {
  beforeEach(async () => {
    await resetDatabaseForTests();
    useLibraryStore.setState({
      items: [],
      chaptersByItem: new Map(),
      progressByItem: new Map(),
      playlists: [],
      loaded: false,
    });
    usePlayerStore.getState().reset();
  });

  afterEach(() => {
    cleanup();
  });

  it('C1 & C7: multi-book playlist updates activeItem without falsely completing book A, and final chapter auto-completes at >= 98%', async () => {
    const bookA: LibraryItem = {
      id: 'book-a',
      sourceType: 'local_import',
      mediaCategory: 'audiobook',
      title: 'Book A',
      author: 'Author A',
      narrator: null,
      year: 2020,
      description: '',
      coverSource: null,
      coverMimeType: null,
      totalDurationSec: 200,
      chapterCount: 2,
      fingerprint: 'fp-a',
      completionState: 'in_progress',
      createdAt: 10,
      updatedAt: 10,
    };
    const chA1: TrackChapter = {
      id: 'a-1',
      itemId: 'book-a',
      chapterNumber: 1,
      title: 'A Ch1',
      durationSec: 100,
      fileSizeBytes: 100,
      mimeType: 'audio/mpeg',
      source: { kind: 'opfs', path: 'books/book-a/a1.mp3' },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: 10,
    };
    const chA2: TrackChapter = { ...chA1, id: 'a-2', chapterNumber: 2, title: 'A Ch2' };

    const bookB: LibraryItem = {
      ...bookA,
      id: 'book-b',
      title: 'Book B',
      chapterCount: 1,
      fingerprint: 'fp-b',
      completionState: 'not_started',
    };
    const chB1: TrackChapter = {
      ...chA1,
      id: 'b-1',
      itemId: 'book-b',
      chapterNumber: 1,
      title: 'B Ch1',
    };

    await saveItemWithChapters(bookA, [chA1, chA2]);
    await saveItemWithChapters(bookB, [chB1]);
    await useLibraryStore.getState().loadLibrary();

    usePlayerStore.setState({
      activeItem: bookA,
      queue: [chA1, chB1],
      activeChapterIndex: 0,
      durationSec: 100,
      autoNext: true,
    });

    const { container } = render(
      <PlayerProvider>
        <PlayerChrome />
      </PlayerProvider>,
    );
    const media = container.querySelector('video')!;
    Object.defineProperty(media, 'duration', { value: 100, configurable: true });
    Object.defineProperty(media, 'currentTime', { value: 98, writable: true, configurable: true });
    fireEvent.timeUpdate(media);

    // a-1 is chapter 1 of 2 in bookA -> must NOT mark bookA completed at 98%
    expect(useLibraryStore.getState().items.find((i) => i.id === 'book-a')?.completionState).toBe(
      'in_progress',
    );

    // Advance into chB1 -> activeItem switches to bookB, and 98% on bookB (1 chapter total) marks bookB completed
    usePlayerStore.setState({ activeItem: bookB, activeChapterIndex: 1, durationSec: 100 });
    Object.defineProperty(media, 'currentTime', { value: 98, writable: true, configurable: true });
    fireEvent.timeUpdate(media);

    await waitFor(() => {
      expect(
        useLibraryStore.getState().items.find((i) => i.id === 'book-b')?.completionState,
      ).toBe('completed');
    });
  });

  it('C2: disables loop-and-swap on <= 5s chapters and does not mis-advance when seeking back to 0 near end', () => {
    const shortCh: TrackChapter = {
      id: 's1',
      itemId: 'book-s',
      chapterNumber: 1,
      title: 'Short',
      durationSec: 4,
      fileSizeBytes: 50,
      mimeType: 'audio/mpeg',
      source: { kind: 'opfs', path: 'books/book-s/s1.mp3' },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: 10,
    };
    const nextCh: TrackChapter = { ...shortCh, id: 's2', chapterNumber: 2, durationSec: 300 };
    const book: LibraryItem = {
      id: 'book-s',
      sourceType: 'local_import',
      mediaCategory: 'audiobook',
      title: 'Short Book',
      author: 'A',
      narrator: null,
      year: null,
      description: '',
      coverSource: null,
      coverMimeType: null,
      totalDurationSec: 304,
      chapterCount: 2,
      fingerprint: 'fp-s',
      completionState: 'in_progress',
      createdAt: 1,
      updatedAt: 1,
    };

    usePlayerStore.setState({
      activeItem: book,
      queue: [shortCh, nextCh],
      activeChapterIndex: 0,
      durationSec: 4,
      autoNext: true,
    });

    const { container } = render(
      <PlayerProvider>
        <PlayerChrome />
      </PlayerProvider>,
    );
    const media = container.querySelector('video')!;
    expect(media.loop).toBe(false);

    // Switch to long chapter (300s) -> simulate time at 299s -> user seeks to 0 -> timeUpdate at 0.2s must NOT advance!
    usePlayerStore.setState({
      queue: [nextCh, shortCh],
      activeChapterIndex: 0,
      durationSec: 300,
    });
    Object.defineProperty(media, 'duration', { value: 300, configurable: true });
    Object.defineProperty(media, 'currentTime', { value: 299, writable: true, configurable: true });
    fireEvent.timeUpdate(media);

    usePlayerStore.getState().actions?.seekTo(0);
    Object.defineProperty(media, 'currentTime', { value: 0.2, writable: true, configurable: true });
    fireEvent.seeked(media);
    fireEvent.timeUpdate(media);

    expect(usePlayerStore.getState().activeChapterIndex).toBe(0);
  });

  it('C4: writeStreamAtomicSync enforces byte ceiling on streams exceeding expectedBytes', async () => {
    const { root, files } = createMemoryOpfs();
    const oversized = new Uint8Array(100);
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(oversized);
        c.close();
      },
    });

    await expect(
      writeStreamAtomicSync(root, 'books/b1/bomb.mp3', stream, 10),
    ).rejects.toThrow(/exceed/i);
    expect(files.has('books/b1/bomb.mp3')).toBe(false);
    expect(files.has('books/b1/bomb.mp3.part')).toBe(false);
  });

  it('C6 & I7: deleting playing book clears PlayerStore, and resetting to not_started deletes progress row', async () => {
    const item: LibraryItem = {
      id: 'del-1',
      sourceType: 'local_import',
      mediaCategory: 'audiobook',
      title: 'Delete Me',
      author: 'Author',
      narrator: null,
      year: 2021,
      description: '',
      coverSource: null,
      coverMimeType: null,
      totalDurationSec: 120,
      chapterCount: 1,
      fingerprint: 'fp-del',
      completionState: 'in_progress',
      createdAt: 1,
      updatedAt: 1,
    };
    const ch: TrackChapter = {
      id: 'del-ch1',
      itemId: 'del-1',
      chapterNumber: 1,
      title: 'Ch1',
      durationSec: 120,
      fileSizeBytes: 100,
      mimeType: 'audio/mpeg',
      source: { kind: 'opfs', path: 'books/del-1/ch1.mp3' },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: 1,
    };
    await saveItemWithChapters(item, [ch]);
    await saveProgress({
      itemId: 'del-1',
      chapterId: 'del-ch1',
      chapterNumber: 1,
      positionSec: 50,
      playbackRate: 1.5,
      completedChapterIds: [],
      updatedAt: 500,
    });
    await useLibraryStore.getState().loadLibrary();

    await useLibraryStore.getState().setCompletionState('del-1', 'not_started');
    expect(await getProgress('del-1')).toBeUndefined();
    expect(useLibraryStore.getState().progressByItem.has('del-1')).toBe(false);

    usePlayerStore.setState({ activeItem: item, queue: [ch], activeChapterIndex: 0 });
    await useLibraryStore.getState().removeItem('del-1');
    expect(usePlayerStore.getState().activeItem).toBeNull();
  });

  it('I1: loadedmetadata reapplies playbackRate after media.load() reset', () => {
    usePlayerStore.setState({ playbackRate: 1.75 });
    const { container } = render(
      <PlayerProvider>
        <PlayerChrome />
      </PlayerProvider>,
    );
    const media = container.querySelector('video')!;
    media.playbackRate = 1; // Simulate media.load() resetting playbackRate to 1.0
    fireEvent.loadedMetadata(media);
    expect(media.playbackRate).toBe(1.75);
  });

  it('I10: sorts multi-disc tracks cleanly, deduplicates exported ZIP entry names, and renames/reorders playlists', async () => {
    const entries: Array<
      Pick<ScannedImportEntry, 'detectedDiscNumber' | 'detectedTrackNumber' | 'originalPath'>
    > = [
      { detectedDiscNumber: 2, detectedTrackNumber: 1, originalPath: 'Disc2/01.mp3' },
      { detectedDiscNumber: 1, detectedTrackNumber: 2, originalPath: 'Disc1/02.mp3' },
      { detectedDiscNumber: 1, detectedTrackNumber: 1, originalPath: 'Disc1/01.mp3' },
    ];
    expect(sortImportEntriesNaturally(entries).map((e) => e.originalPath)).toEqual([
      'Disc1/01.mp3',
      'Disc1/02.mp3',
      'Disc2/01.mp3',
    ]);

    const item: LibraryItem = {
      id: 'dup-exp',
      sourceType: 'local_import',
      mediaCategory: 'audiobook',
      title: 'Two Same Titles',
      author: 'Narrator Test',
      narrator: 'Voice Actor',
      year: 2023,
      description: '',
      coverSource: null,
      coverMimeType: null,
      totalDurationSec: 200,
      chapterCount: 2,
      fingerprint: 'fp-dup',
      completionState: 'completed',
      createdAt: 1,
      updatedAt: 1,
    };
    const c1: TrackChapter = {
      id: 'x1',
      itemId: 'dup-exp',
      chapterNumber: 1,
      title: 'Intro',
      durationSec: 100,
      fileSizeBytes: 16,
      mimeType: 'audio/mpeg',
      source: { kind: 'opfs', path: 'books/dup-exp/x1.mp3' },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: 1,
    };
    const c2: TrackChapter = {
      ...c1,
      id: 'x2',
      source: { kind: 'opfs', path: 'books/dup-exp/x2.mp3' },
    };
    const { root } = createMemoryOpfs({
      'books/dup-exp/x1.mp3': new Uint8Array(16).fill(1),
      'books/dup-exp/x2.mp3': new Uint8Array(16).fill(2),
    });

    const zip = await buildPortableBookZip(root, item, [c1, c2]);
    const scanned = await scanInputFiles([zip], {
      existingFingerprints: new Map(),
      skipCoverResize: true,
    });
    expect(scanned.report.readyTracks).toHaveLength(2);

    // Playlist rename + track reorder
    await saveItemWithChapters(item, [c1, c2]);
    await useLibraryStore.getState().loadLibrary();
    const pl = await useLibraryStore.getState().createPlaylist('My List');
    await useLibraryStore.getState().addChapterToPlaylist(pl.id, 'x1');
    await useLibraryStore.getState().addChapterToPlaylist(pl.id, 'x2');

    render(<PlaylistsPage onOpenBook={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Rename playlist My List/i }));
    fireEvent.change(screen.getByLabelText(/Edit playlist name/i), {
      target: { value: 'Renamed List' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save name/i }));

    await waitFor(() => {
      expect(screen.getByText('Renamed List')).toBeInTheDocument();
    });

    const moveDownBtn = screen.getAllByRole('button', { name: /Move Intro down/i })[0];
    expect(moveDownBtn).toBeDefined();
    if (moveDownBtn) fireEvent.click(moveDownBtn);
    await waitFor(() => {
      expect(useLibraryStore.getState().playlists[0]?.chapterIds).toEqual(['x2', 'x1']);
    });
  });
});

// Keep vi referenced cleanly for optional spy checks
void vi;
