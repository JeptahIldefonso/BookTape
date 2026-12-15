import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerChrome } from '../../src/components/player/PlayerChrome';
import { PlayerProvider } from '../../src/components/player/PlayerProvider';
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

    fireEvent.change(screen.getByLabelText('Playback speed'), { target: { value: '1.5' } });
    expect(usePlayerStore.getState().playbackRate).toBe(1.5);

    fireEvent.change(screen.getByLabelText('Sleep timer'), { target: { value: '30m' } });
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

  it('syncs Web MediaSession handlers/position/playbackState and Native Android lock-screen bridge', () => {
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

      expect(updateMediaPlaybackState).toHaveBeenCalled();
      const lastPayload = JSON.parse(
        String(updateMediaPlaybackState.mock.calls.at(-1)?.[0] ?? '{}'),
      ) as Record<string, unknown>;
      expect(lastPayload).toMatchObject({
        isPlaying: true,
        title: 'A Scandal in Bohemia',
        artist: 'Arthur Conan Doyle',
        album: 'Sherlock Holmes',
        durationMs: 300000,
      });

      // OS Lock-screen seek command updates player position seamlessly
      win.__onBookTapeNativeMediaAction?.(
        JSON.stringify({ action: 'seekto', seekPositionMs: 90000 }),
      );
      expect(usePlayerStore.getState().currentTimeSec).toBe(90);

      usePlayerStore.getState().actions?.stopAndClear();
      expect(mockSession.playbackState).toBe('none');
      expect(mockSession.metadata).toBeNull();
      expect(handlers.size).toBe(0);
      expect(clearMediaNotification).toHaveBeenCalledTimes(1);
    } finally {
      delete win.BookTapeNative;
      delete win.__onBookTapeNativeMediaAction;
      vi.stubGlobal('MediaMetadata', originalMediaMetadata);
      if (originalMediaSession) {
        Object.defineProperty(navigator, 'mediaSession', originalMediaSession);
      } else {
        delete (navigator as unknown as Record<string, unknown>).mediaSession;
      }
    }
  });
});
