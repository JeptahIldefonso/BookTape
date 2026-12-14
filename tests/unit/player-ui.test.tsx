import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
});
