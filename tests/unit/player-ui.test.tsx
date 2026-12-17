import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerChrome } from '../../src/components/player/PlayerChrome';
import { PlayerProvider } from '../../src/components/player/PlayerProvider';
import * as sourceResolver from '../../src/lib/player/source-resolver';
import { usePlayerStore } from '../../src/stores/player-store';
import type { LibraryItem, TrackChapter } from '../../src/types/media';

const sampleItem: LibraryItem = {
  id: 'b-play-1',
  sourceType: 'local_import',
  mediaCategory: 'audiobook',
  title: 'Sherlock Holmes',
  author: 'Arthur Conan Doyle',
  narrator: null,
  year: 1892,
  description: '',
  coverSource: null,
  coverMimeType: null,
  totalDurationSec: 600,
  chapterCount: 2,
  fingerprint: 'fp-holmes',
  completionState: 'in_progress',
  createdAt: 100,
  updatedAt: 100,
};

const sampleChapters: TrackChapter[] = [
  {
    id: 'ch-1',
    itemId: 'b-play-1',
    chapterNumber: 1,
    title: 'A Scandal in Bohemia',
    durationSec: 300,
    fileSizeBytes: 1000,
    mimeType: 'audio/mpeg',
    source: { kind: 'opfs', path: 'books/b-play-1/ch-1.mp3' },
    hasVideo: false,
    startTimeSec: null,
    endTimeSec: null,
    transferState: 'verified',
    updatedAt: 100,
  },
  {
    id: 'ch-2',
    itemId: 'b-play-1',
    chapterNumber: 2,
    title: 'The Red-Headed League',
    durationSec: 300,
    fileSizeBytes: 1000,
    mimeType: 'audio/mpeg',
    source: { kind: 'opfs', path: 'books/b-play-1/ch-2.mp3' },
    hasVideo: false,
    startTimeSec: null,
    endTimeSec: null,
    transferState: 'verified',
    updatedAt: 100,
  },
];

describe('PlayerProvider & PlayerChrome', () => {
  beforeEach(() => {
    usePlayerStore.getState().reset();
    usePlayerStore.setState({
      activeItem: sampleItem,
      queue: sampleChapters,
      activeChapterIndex: 0,
      durationSec: 300,
      currentTimeSec: 45,
      isPlaying: false,
      expanded: true,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders expanded controls (-15s, +30s, speed, sleep timer) and keeps native media events as UI truth', () => {
    const { container } = render(
      <PlayerProvider>
        <PlayerChrome />
      </PlayerProvider>,
    );

    expect(screen.getAllByText('Sherlock Holmes').length).toBeGreaterThan(0);
    expect(screen.getAllByText('A Scandal in Bohemia').length).toBeGreaterThan(0);

    const mediaEl = container.querySelector('video');
    expect(mediaEl).not.toBeNull();

    if (mediaEl) {
      fireEvent.play(mediaEl);
      expect(usePlayerStore.getState().isPlaying).toBe(true);
      fireEvent.pause(mediaEl);
      expect(usePlayerStore.getState().isPlaying).toBe(false);
    }

    fireEvent.click(screen.getByRole('button', { name: 'Playback speed' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /1\.5x/i }));
    expect(usePlayerStore.getState().playbackRate).toBe(1.5);

    fireEvent.click(screen.getByRole('button', { name: 'Sleep timer' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /30m/i }));
    expect(usePlayerStore.getState().sleepMode).toBe('30m');
    expect(usePlayerStore.getState().sleepEndsAtMs).not.toBeNull();

    const shuffleBtn = screen.getByRole('button', { name: 'Toggle shuffle' });
    expect(shuffleBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(shuffleBtn);
    expect(usePlayerStore.getState().shuffle).toBe(true);
    expect(shuffleBtn).toHaveAttribute('aria-pressed', 'true');
  });

  it('updates scrubber timestamp transiently via store.subscribe without full tree rerenders', () => {
    render(
      <PlayerProvider>
        <PlayerChrome />
      </PlayerProvider>,
    );

    usePlayerStore.getState().setTimeFromElement(125, 300);
    expect(screen.getAllByTestId('player-elapsed-time')[0]).toHaveTextContent('02:05');
  });

  it('syncs Web MediaSession metadata, handlers, and guarded positionState when native bridge is absent', () => {
    const handlers = new Map<string, (...args: unknown[]) => void>();
    const setPositionState = vi.fn();
    const originalMediaSession = Object.getOwnPropertyDescriptor(navigator, 'mediaSession');
    const originalMediaMetadata = globalThis.MediaMetadata;

    class MockMediaMetadata {
      title: string;
      artist: string;
      album: string;
      artwork: MediaImage[];
      constructor(init: MediaMetadataInit = {}) {
        this.title = init.title ?? '';
        this.artist = init.artist ?? '';
        this.album = init.album ?? '';
        this.artwork = init.artwork ? [...init.artwork] : [];
      }
    }
    vi.stubGlobal('MediaMetadata', MockMediaMetadata);

    const setActionHandler = vi.fn(
      (action: string, cb: ((...args: unknown[]) => void) | null) => {
        if (cb) {
          handlers.set(action, cb);
        } else {
          handlers.delete(action);
        }
      },
    );

    const mockSession = {
      metadata: null as MediaMetadata | null,
      playbackState: 'none' as MediaSessionPlaybackState,
      setActionHandler,
      setPositionState,
    };
    Object.defineProperty(navigator, 'mediaSession', {
      configurable: true,
      value: mockSession,
    });

    try {
      const { container } = render(
        <PlayerProvider>
          <PlayerChrome />
        </PlayerProvider>,
      );

      const mediaEl = container.querySelector('video')!;
      const pauseSpy = vi.spyOn(mediaEl, 'pause');

      // Guard check: NaN duration must NOT invoke setPositionState (prevents TypeError race)
      Object.defineProperty(mediaEl, 'duration', { configurable: true, value: Number.NaN });
      Object.defineProperty(mediaEl, 'paused', { configurable: true, value: false });
      mediaEl.currentTime = 10;
      fireEvent.playing(mediaEl);
      expect(setPositionState).not.toHaveBeenCalled();

      // Valid duration invokes setPositionState cleanly
      Object.defineProperty(mediaEl, 'duration', { configurable: true, value: 300 });
      mediaEl.currentTime = 45;
      fireEvent.playing(mediaEl);

      expect(mockSession.metadata?.title).toBe('A Scandal in Bohemia');
      expect(mockSession.metadata?.artist).toBe('Arthur Conan Doyle');
      expect(mockSession.metadata?.album).toBe('Sherlock Holmes');
      expect(mockSession.playbackState).toBe('playing');
      expect(setPositionState).toHaveBeenCalledWith(
        expect.objectContaining({ duration: 300, position: 45 }),
      );
      for (const requiredAction of [
        'play',
        'pause',
        'stop',
        'previoustrack',
        'nexttrack',
        'seekbackward',
        'seekforward',
        'seekto',
      ]) {
        expect(handlers.has(requiredAction)).toBe(true);
      }

      // Guard check: pause handler does NOT call media.pause() if already paused
      Object.defineProperty(mediaEl, 'paused', { configurable: true, value: true });
      pauseSpy.mockClear();
      handlers.get('pause')?.();
      expect(pauseSpy).not.toHaveBeenCalled();

      usePlayerStore.getState().actions?.stopAndClear();
      expect(mockSession.playbackState).toBe('none');
      expect(mockSession.metadata).toBeNull();
      expect(handlers.size).toBe(0);
    } finally {
      vi.stubGlobal('MediaMetadata', originalMediaMetadata);
      if (originalMediaSession) {
        Object.defineProperty(navigator, 'mediaSession', originalMediaSession);
      } else {
        delete (navigator as unknown as Record<string, unknown>).mediaSession;
      }
    }
  });

  it('hard-swaps audio source on Next/Prev, prevents Web MediaSession double-firing in APK, and clears stale audio on 404', async () => {
    const handlers = new Map<string, (...args: unknown[]) => void>();
    const originalMediaSession = Object.getOwnPropertyDescriptor(navigator, 'mediaSession');
    Object.defineProperty(navigator, 'mediaSession', {
      configurable: true,
      value: {
        metadata: null,
        playbackState: 'none',
        setActionHandler: vi.fn((action: string, cb: ((...args: unknown[]) => void) | null) => {
          if (cb) handlers.set(action, cb);
          else handlers.delete(action);
        }),
        setPositionState: vi.fn(),
      },
    });

    const updateMediaPlaybackState = vi.fn();
    const clearMediaNotification = vi.fn();
    const win = window as Window & {
      BookTapeNative?: {
        updateMediaPlaybackState?: (payloadJson: string) => void;
        clearMediaNotification?: () => void;
      };
      __onBookTapeNativeMediaAction?: (payloadJson: string) => void;
    };
    win.BookTapeNative = {
      updateMediaPlaybackState,
      clearMediaNotification,
    };

    const resolveSpy = vi
      .spyOn(sourceResolver, 'resolveChapterMediaSource')
      .mockImplementation((ch) => {
        if (ch.id === 'ch-missing') {
          return Promise.reject(new Error('File unavailable offline.'));
        }
        return Promise.resolve({
          url: `blob:mock/${ch.id}`,
          revoke: vi.fn(),
        });
      });

    try {
      const { container } = render(
        <PlayerProvider>
          <PlayerChrome />
        </PlayerProvider>,
      );

      const mediaEl = container.querySelector('video')!;
      vi.spyOn(mediaEl, 'play').mockResolvedValue(undefined);
      Object.defineProperty(mediaEl, 'duration', { configurable: true, value: 300 });
      Object.defineProperty(mediaEl, 'paused', { configurable: true, value: false });
      mediaEl.currentTime = 2;

      // Play track 1 explicitly
      await usePlayerStore.getState().actions?.playBook(sampleItem, sampleChapters, sampleChapters[0], 0);
      await waitFor(() => {
        expect(mediaEl.getAttribute('src')).toBe('blob:mock/ch-1');
      });
      // Native APK bridge clears Web MediaSession handlers so Bluetooth/lock screen never double-fires
      expect(handlers.size).toBe(0);

      // Lock-screen NEXT switches audio src AND notification metadata together
      win.__onBookTapeNativeMediaAction?.(JSON.stringify({ action: 'next' }));
      await waitFor(() => {
        expect(usePlayerStore.getState().activeChapterIndex).toBe(1);
        expect(mediaEl.getAttribute('src')).toBe('blob:mock/ch-2');
      });
      const nextPayload = JSON.parse(
        String(updateMediaPlaybackState.mock.calls.at(-1)?.[0] ?? '{}'),
      ) as Record<string, unknown>;
      expect(nextPayload).toMatchObject({
        isPlaying: true,
        title: 'The Red-Headed League',
      });

      // Lock-screen PREV switches back to Track 1 cleanly
      win.__onBookTapeNativeMediaAction?.(JSON.stringify({ action: 'prev' }));
      await waitFor(() => {
        expect(usePlayerStore.getState().activeChapterIndex).toBe(0);
        expect(mediaEl.getAttribute('src')).toBe('blob:mock/ch-1');
      });

      // Lock-screen seek updates position cleanly
      win.__onBookTapeNativeMediaAction?.(
        JSON.stringify({ action: 'seekto', seekPositionMs: 90000 }),
      );
      expect(usePlayerStore.getState().currentTimeSec).toBe(90);

      // Missing chapter (404) halts old src immediately and shows inline error instead of playing old track
      const brokenCh: TrackChapter = {
        ...sampleChapters[1]!,
        id: 'ch-missing',
        title: 'Missing Chapter',
        source: { kind: 'opfs', path: 'books/b-play-1/missing.mp3' },
      };
      await usePlayerStore.getState().actions?.playBook(sampleItem, [sampleChapters[0]!, brokenCh], brokenCh, 0);
      await waitFor(() => {
        expect(mediaEl.getAttribute('src')).toBeNull();
        expect(usePlayerStore.getState().errorMessage).toBe('File unavailable offline.');
      });
    } finally {
      resolveSpy.mockRestore();
      delete win.BookTapeNative;
      delete win.__onBookTapeNativeMediaAction;
      if (originalMediaSession) {
        Object.defineProperty(navigator, 'mediaSession', originalMediaSession);
      } else {
        delete (navigator as unknown as Record<string, unknown>).mediaSession;
      }
    }
  });

  it('closes and resets playback cleanly via Close X button and mini-player swipe-down', () => {
    usePlayerStore.setState({ expanded: false });
    const { container } = render(
      <PlayerProvider>
        <PlayerChrome />
      </PlayerProvider>,
    );

    const mediaEl = container.querySelector('video');
    expect(mediaEl).not.toBeNull();
    if (mediaEl) {
      mediaEl.setAttribute('src', 'blob:mock/ch-1');
    }

    // Close X dismisses active player and clears source
    const closeBtns = screen.getAllByRole('button', { name: 'Close player' });
    fireEvent.click(closeBtns[0]!);
    expect(usePlayerStore.getState().activeItem).toBeNull();
    expect(usePlayerStore.getState().isPlaying).toBe(false);
    expect(mediaEl?.getAttribute('src')).toBeNull();

    // Restore mini-player inside act() and verify swipe-down >= 40px also dismisses
    act(() => {
      usePlayerStore.setState({
        activeItem: sampleItem,
        queue: sampleChapters,
        activeChapterIndex: 0,
        isPlaying: true,
        expanded: false,
      });
    });
    const miniPlayer = screen.getByTestId('mobile-mini-player');
    fireEvent.touchStart(miniPlayer, { touches: [{ clientX: 120, clientY: 500 }] });
    fireEvent.touchEnd(miniPlayer, { changedTouches: [{ clientX: 120, clientY: 560 }] });
    expect(usePlayerStore.getState().activeItem).toBeNull();
  });
});
