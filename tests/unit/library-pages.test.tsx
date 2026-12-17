import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VideoKnowledgeCard } from '../../src/components/discover/VideoKnowledgeCard';
import { BookCard } from '../../src/components/library/BookCard';
import { PlayerProvider } from '../../src/components/player/PlayerProvider';
import {
  getProgress,
  resetDatabaseForTests,
  saveItemWithChapters,
  saveProgress,
} from '../../src/lib/storage/db';
import { BookDetailPage } from '../../src/pages/BookDetailPage';
import { HomePage } from '../../src/pages/HomePage';
import { PlaylistsPage } from '../../src/pages/PlaylistsPage';
import { SearchPage } from '../../src/pages/SearchPage';
import { useLibraryStore } from '../../src/stores/library-store';
import { usePlayerStore } from '../../src/stores/player-store';
import type { LibraryItem, TrackChapter } from '../../src/types/media';

async function seedTestLibrary() {
  const book1: LibraryItem = {
    id: 'book-a',
    sourceType: 'local_import',
    mediaCategory: 'audiobook',
    title: 'Dracula',
    author: 'Bram Stoker',
    narrator: null,
    year: 1897,
    description: '',
    coverSource: null,
    coverMimeType: null,
    totalDurationSec: 2400,
    chapterCount: 1,
    fingerprint: 'fp-drac',
    completionState: 'completed',
    createdAt: 100,
    updatedAt: 200,
  };
  const ch1: TrackChapter = {
    id: 'ch-a1',
    itemId: 'book-a',
    chapterNumber: 1,
    title: 'Jonathan Harker Journal',
    durationSec: 2400,
    fileSizeBytes: 1024,
    mimeType: 'audio/mpeg',
    source: { kind: 'opfs', path: 'books/book-a/ch1.mp3' },
    hasVideo: false,
    startTimeSec: null,
    endTimeSec: null,
    transferState: 'verified',
    updatedAt: 200,
  };
  const show1: LibraryItem = {
    id: 'pod-b',
    sourceType: 'local_import',
    mediaCategory: 'podcast_video',
    title: 'Design Talk Live',
    author: 'Studio Host',
    narrator: null,
    year: 2025,
    description: '',
    coverSource: null,
    coverMimeType: null,
    totalDurationSec: 900,
    chapterCount: 1,
    fingerprint: 'fp-pod',
    completionState: 'not_started',
    createdAt: 300,
    updatedAt: 300,
  };
  const ep1: TrackChapter = {
    id: 'ep-b1',
    itemId: 'pod-b',
    chapterNumber: 1,
    title: 'Video Episode 1',
    durationSec: 900,
    fileSizeBytes: 2048,
    mimeType: 'video/mp4',
    source: { kind: 'opfs', path: 'books/pod-b/ep1.mp4' },
    hasVideo: true,
    startTimeSec: null,
    endTimeSec: null,
    transferState: 'verified',
    updatedAt: 300,
  };
  await saveItemWithChapters(book1, [ch1]);
  await saveItemWithChapters(show1, [ep1]);
}

describe('HomePage, SearchPage, BookDetailPage and PlaylistsPage', () => {
  beforeEach(async () => {
    await resetDatabaseForTests();
    useLibraryStore.setState({
      items: [],
      chaptersByItem: new Map(),
      progressByItem: new Map(),
      playlists: [],
      loaded: false,
    });
    await seedTestLibrary();
    await useLibraryStore.getState().loadLibrary();
  });

  afterEach(() => {
    cleanup();
  });

  it('removes Continue Listening shelf across All, Audiobooks, and Video Knowledge while keeping Search author filter working', () => {
    render(
      <HomePage
        category="audiobook"
        onOpenBook={() => {}}
        onOpenImport={() => {}}
        onlineOverride={false}
      />,
    );
    expect(screen.queryByRole('heading', { name: 'Continue Listening' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Recents' })).toBeInTheDocument();
    expect(screen.getAllByText('Dracula').length).toBeGreaterThan(0);

    cleanup();
    render(
      <SearchPage
        category="all"
        query="Studio Host"
        onQueryChange={() => {}}
        onOpenBook={() => {}}
      />,
    );
    expect(screen.queryByText('Dracula')).not.toBeInTheDocument();
    expect(screen.getByText('Design Talk Live')).toBeInTheDocument();
  });

  it('creates a custom playlist cleanly and adds tracks inline', async () => {
    const onPlayChapter = vi.fn();
    render(<PlaylistsPage onOpenBook={() => {}} onPlayChapter={onPlayChapter} />);

    fireEvent.change(screen.getByPlaceholderText(/New playlist name/i), {
      target: { value: 'Night Walk' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Playlist/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Night Walk' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Done Adding' })).toBeInTheDocument();
    });

    const addButtons = screen.getAllByRole('button', { name: '+ Add' });
    const firstAdd = addButtons[0];
    expect(firstAdd).toBeDefined();
    if (firstAdd) fireEvent.click(firstAdd);

    await waitFor(() => {
      expect(useLibraryStore.getState().playlists[0]?.chapterIds.length).toBe(1);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Play Night Walk' }));
    expect(onPlayChapter).toHaveBeenCalledTimes(1);
  });

  it('offers one-click fallback to All Media when Search category filter hides matches', () => {
    const onSelectCategory = vi.fn();
    render(
      <SearchPage
        category="podcasts"
        query="Dracula"
        onQueryChange={() => {}}
        onSelectCategory={onSelectCategory}
        onOpenBook={() => {}}
      />,
    );

    expect(screen.getByText(/No matches found for "Dracula" in Podcasts/i)).toBeInTheDocument();
    const resetBtn = screen.getByRole('button', { name: /Show 1 match across All Media/i });
    fireEvent.click(resetBtn);
    expect(onSelectCategory).toHaveBeenCalledWith('all');
  });

  it('allows switching category on BookDetailPage cleanly', async () => {
    render(<BookDetailPage itemId="book-a" onBack={() => {}} />);
    const categorySelect = screen.getByLabelText('Media category');
    fireEvent.change(categorySelect, { target: { value: 'music' } });

    await waitFor(() => {
      expect(useLibraryStore.getState().items.find((i) => i.id === 'book-a')?.mediaCategory).toBe(
        'music',
      );
    });
  });

  it('deletes a book from BookDetailPage cleanly without snapshot loop errors', async () => {
    const onBack = vi.fn();
    render(<BookDetailPage itemId="book-a" onBack={onBack} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete book' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));

    await waitFor(() => {
      expect(onBack).toHaveBeenCalledTimes(1);
    });
  });

  it('displays overall audiobook progress, continue notification, and chapter done toggles', async () => {
    const multiBook: LibraryItem = {
      id: 'book-multi',
      sourceType: 'local_import',
      mediaCategory: 'audiobook',
      title: 'Nicomachean Ethics',
      author: 'Aristotle',
      narrator: null,
      year: null,
      description: '',
      coverSource: null,
      coverMimeType: null,
      totalDurationSec: 1800,
      chapterCount: 2,
      fingerprint: 'fp-ethics-ui',
      completionState: 'not_started',
      createdAt: 400,
      updatedAt: 400,
    };
    const multiChapters: TrackChapter[] = [
      {
        id: 'eth-1',
        itemId: 'book-multi',
        chapterNumber: 1,
        title: 'Book I',
        durationSec: 900,
        fileSizeBytes: 1000,
        mimeType: 'audio/mpeg',
        source: { kind: 'opfs', path: 'books/book-multi/ch1.mp3' },
        hasVideo: false,
        startTimeSec: null,
        endTimeSec: null,
        transferState: 'verified',
        updatedAt: 400,
      },
      {
        id: 'eth-2',
        itemId: 'book-multi',
        chapterNumber: 2,
        title: 'Book II',
        durationSec: 900,
        fileSizeBytes: 1000,
        mimeType: 'audio/mpeg',
        source: { kind: 'opfs', path: 'books/book-multi/ch2.mp3' },
        hasVideo: false,
        startTimeSec: null,
        endTimeSec: null,
        transferState: 'verified',
        updatedAt: 400,
      },
    ];
    await saveItemWithChapters(multiBook, multiChapters);
    await useLibraryStore.getState().loadLibrary();

    const onPlayBook = vi.fn();
    render(<BookDetailPage itemId="book-multi" onBack={() => {}} onPlayBook={onPlayBook} />);

    expect(screen.getByRole('progressbar', { name: 'Overall progress' })).toHaveAttribute(
      'aria-valuenow',
      '0',
    );
    expect(screen.getByTestId('book-continue-notice')).toHaveTextContent('Ch. 1 · Book I');

    // Toggle Book I done -> should become 50% and point continue notice to Book II
    fireEvent.click(screen.getByRole('button', { name: 'Mark Book I done' }));

    await waitFor(() => {
      expect(screen.getByRole('progressbar', { name: 'Overall progress' })).toHaveAttribute(
        'aria-valuenow',
        '50',
      );
      expect(screen.getByTestId('book-progress-panel')).toHaveTextContent('1 of 2 chapters done');
      expect(screen.getByTestId('book-continue-notice')).toHaveTextContent('Ch. 2 · Book II');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Continue Book II' }));
    expect(onPlayBook).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'book-multi' }),
      expect.objectContaining({ id: 'eth-2' }),
    );
  });

  it('preserves completed chapters across chapter transitions and concurrent progress writes', async () => {
    const multiBook: LibraryItem = {
      id: 'book-cumulative',
      sourceType: 'local_import',
      mediaCategory: 'audiobook',
      title: 'Critique of Pure Reason',
      author: 'Immanuel Kant',
      narrator: null,
      year: null,
      description: '',
      coverSource: null,
      coverMimeType: null,
      totalDurationSec: 1800,
      chapterCount: 2,
      fingerprint: 'fp-kant-cumul',
      completionState: 'in_progress',
      createdAt: 500,
      updatedAt: 500,
    };
    const ch1: TrackChapter = {
      id: 'k-1',
      itemId: 'book-cumulative',
      chapterNumber: 1,
      title: 'Ch 1',
      durationSec: 900,
      fileSizeBytes: 1000,
      mimeType: 'audio/mpeg',
      source: { kind: 'opfs', path: 'books/book-cumulative/ch1.mp3' },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: 500,
    };
    const ch2: TrackChapter = {
      id: 'k-2',
      itemId: 'book-cumulative',
      chapterNumber: 2,
      title: 'Ch 2',
      durationSec: 900,
      fileSizeBytes: 1000,
      mimeType: 'audio/mpeg',
      source: { kind: 'opfs', path: 'books/book-cumulative/ch2.mp3' },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: 500,
    };
    await saveItemWithChapters(multiBook, [ch1, ch2]);
    await useLibraryStore.getState().loadLibrary();

    // Simulate overlapping writes at chapter boundary:
    // Call 1 marks ch1 complete; immediate Call 2 saves ch2@36s before Call 1 DB settles
    const p1 = useLibraryStore.getState().persistProgress({
      itemId: 'book-cumulative',
      chapterId: 'k-1',
      chapterNumber: 1,
      positionSec: 0,
      playbackRate: 1,
      completedChapterIds: ['k-1'],
      updatedAt: 1000,
    });
    const p2 = useLibraryStore.getState().persistProgress({
      itemId: 'book-cumulative',
      chapterId: 'k-2',
      chapterNumber: 2,
      positionSec: 36,
      playbackRate: 1,
      completedChapterIds: [],
      updatedAt: 1005,
    });
    await Promise.all([p1, p2]);

    const saved = await getProgress('book-cumulative');
    expect(saved?.completedChapterIds).toEqual(['k-1']);
    expect(useLibraryStore.getState().progressByItem.get('book-cumulative')?.completedChapterIds).toEqual([
      'k-1',
    ]);

    render(<BookDetailPage itemId="book-cumulative" onBack={() => {}} />);
    // 900s (Ch 1 done) + 36s (Ch 2) = 936 / 1800 = 52% global progress
    expect(screen.getByRole('progressbar', { name: 'Overall progress' })).toHaveAttribute(
      'aria-valuenow',
      '52',
    );
    expect(screen.getByTestId('book-progress-panel')).toHaveTextContent('1 of 2 chapters done');
  });

  it('marks active chapter done when PlayerProvider ends chapter and moves to chapter 2', async () => {
    const book: LibraryItem = {
      id: 'book-ended',
      sourceType: 'local_import',
      mediaCategory: 'audiobook',
      title: 'Ended Flow',
      author: 'Author',
      narrator: null,
      year: null,
      description: '',
      coverSource: null,
      coverMimeType: null,
      totalDurationSec: 1800,
      chapterCount: 2,
      fingerprint: 'fp-ended-flow',
      completionState: 'in_progress',
      createdAt: 600,
      updatedAt: 600,
    };
    const ch1: TrackChapter = {
      id: 'end-1',
      itemId: 'book-ended',
      chapterNumber: 1,
      title: 'Part One',
      durationSec: 900,
      fileSizeBytes: 1000,
      mimeType: 'audio/mpeg',
      source: { kind: 'opfs', path: 'books/book-ended/ch1.mp3' },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: 600,
    };
    const ch2: TrackChapter = {
      id: 'end-2',
      itemId: 'book-ended',
      chapterNumber: 2,
      title: 'Part Two',
      durationSec: 900,
      fileSizeBytes: 1000,
      mimeType: 'audio/mpeg',
      source: { kind: 'opfs', path: 'books/book-ended/ch2.mp3' },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: 600,
    };
    await saveItemWithChapters(book, [ch1, ch2]);
    await useLibraryStore.getState().loadLibrary();

    usePlayerStore.getState().reset();
    usePlayerStore.setState({
      activeItem: book,
      queue: [ch1, ch2],
      activeChapterIndex: 0,
      durationSec: 900,
      currentTimeSec: 899,
      autoNext: true,
    });

    const { container } = render(
      <PlayerProvider>
        <BookDetailPage itemId="book-ended" onBack={() => {}} />
      </PlayerProvider>,
    );
    const media = container.querySelector('video')!;
    fireEvent.ended(media);

    await waitFor(() => {
      expect(useLibraryStore.getState().progressByItem.get('book-ended')?.completedChapterIds).toContain(
        'end-1',
      );
      expect(screen.getByRole('progressbar', { name: 'Overall progress' })).toHaveAttribute(
        'aria-valuenow',
        '50',
      );
      expect(screen.getByTestId('book-progress-panel')).toHaveTextContent('1 of 2 chapters done');
    });
  });

  it('protects scanned Android device files by requiring physical delete permission before removing app entry', async () => {
    await saveItemWithChapters(
      {
        id: 'scanned-music-1',
        sourceType: 'local_import',
        mediaCategory: 'music',
        title: 'Phone Song',
        author: 'Local Artist',
        narrator: null,
        year: 2026,
        description: '',
        coverSource: null,
        coverMimeType: null,
        totalDurationSec: 180,
        chapterCount: 1,
        fingerprint: 'fp-phone-song',
        completionState: 'not_started',
        createdAt: 100,
        updatedAt: 100,
      },
      [
        {
          id: 'scanned-ch-1',
          itemId: 'scanned-music-1',
          chapterNumber: 1,
          title: 'Phone Song',
          durationSec: 180,
          fileSizeBytes: 2048,
          mimeType: 'audio/mpeg',
          source: {
            kind: 'remote',
            url: 'https://localhost/_capacitor_content_/media/external/audio/media/99',
          },
          nativeUri: 'content://media/external/audio/media/99',
          hasVideo: false,
          startTimeSec: null,
          endTimeSec: null,
          transferState: 'verified',
          updatedAt: 100,
        },
      ],
    );
    await useLibraryStore.getState().loadLibrary();

    const onBack = vi.fn();
    render(<BookDetailPage itemId="scanned-music-1" onBack={onBack} />);

    // Music detail header hides category dropdown behind Track options (⋮)
    expect(screen.queryByLabelText('Media category')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Track options' }));
    expect(screen.getByLabelText('Media category')).toBeInTheDocument();

    // Tapping Delete without native delete bridge shows clear message and keeps item intact
    fireEvent.click(screen.getByRole('button', { name: 'Delete book' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/native Android storage delete access/i),
    );
    expect(useLibraryStore.getState().items.some((i) => i.id === 'scanned-music-1')).toBe(true);
    expect(onBack).not.toHaveBeenCalled();

    // When native Android delete bridge succeeds, physical delete removes app entry cleanly
    const win = window as Window & {
      BookTapeNative?: {
        hasNativeDeleteBridge?: () => boolean;
        deleteDeviceMedia?: (reqId: string, urisJson: string) => void;
      };
      __onBookTapeNativeDelete?: (json: string) => void;
    };
    win.BookTapeNative = {
      hasNativeDeleteBridge: () => true,
      deleteDeviceMedia: vi.fn((reqId: string) => {
        setTimeout(() => {
          win.__onBookTapeNativeDelete?.(JSON.stringify({ requestId: reqId, ok: true }));
        }, 0);
      }),
    };

    try {
      fireEvent.click(screen.getByRole('button', { name: 'Delete book' }));
      fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));
      await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
      expect(useLibraryStore.getState().items.some((i) => i.id === 'scanned-music-1')).toBe(false);
    } finally {
      delete win.BookTapeNative;
      delete win.__onBookTapeNativeDelete;
    }
  });

  it('shows Shuffle, Imported Music (max 4 + Show All Music), and Playlists while removing Done badges, progress bars, Export ZIP, and audiobook shelves', async () => {
    for (let idx = 1; idx <= 6; idx++) {
      await saveItemWithChapters(
        {
          id: `music-${idx}`,
          sourceType: 'local_import',
          mediaCategory: 'music',
          title: `Midnight Song ${idx}`,
          author: 'Indie Artist',
          narrator: null,
          year: 2024,
          description: '',
          coverSource: null,
          coverMimeType: null,
          totalDurationSec: 210,
          chapterCount: 1,
          fingerprint: `fp-music-${idx}`,
          completionState: idx === 1 ? 'completed' : 'in_progress',
          createdAt: 100 + idx,
          updatedAt: 100 + idx,
        },
        [
          {
            id: `music-ch-${idx}`,
            itemId: `music-${idx}`,
            chapterNumber: 1,
            title: `Midnight Song ${idx}`,
            durationSec: 210,
            fileSizeBytes: 512,
            mimeType: 'audio/mpeg',
            source: { kind: 'opfs', path: `books/music-${idx}/ch1.mp3` },
            hasVideo: false,
            startTimeSec: null,
            endTimeSec: null,
            transferState: 'verified',
            updatedAt: 100 + idx,
          },
        ],
      );
      await saveProgress({
        itemId: `music-${idx}`,
        chapterId: `music-ch-${idx}`,
        chapterNumber: 1,
        positionSec: 100,
        playbackRate: 1,
        completedChapterIds: [],
        updatedAt: 200 + idx,
      });
    }
    await useLibraryStore.getState().loadLibrary();

    const onShuffleMusic = vi.fn();
    const { container } = render(
      <HomePage
        category="music"
        onOpenBook={() => {}}
        onOpenImport={() => {}}
        onOpenPlaylists={() => {}}
        onShuffleMusic={onShuffleMusic}
      />,
    );

    const shuffleButton = screen.getByRole('button', { name: 'Shuffle' });
    const importedHeading = screen.getByRole('heading', { name: 'Imported Music' });
    const playlistsHeading = screen.getByRole('heading', { name: 'Playlists' });
    expect(shuffleButton).toBeInTheDocument();
    expect(importedHeading).toBeInTheDocument();
    expect(playlistsHeading).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create Playlist' })).toBeInTheDocument();
    expect(
      shuffleButton.compareDocumentPosition(importedHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      importedHeading.compareDocumentPosition(playlistsHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    expect(screen.queryByText('Shuffle Randomizer')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Continue Listening' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Recents' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Unfinished' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Completed' })).not.toBeInTheDocument();
    expect(screen.queryByText('Done')).not.toBeInTheDocument();

    // Verify max 4 music cards + 1 Show All Music (6) slot inside Imported Music row, with zero progress bars
    const importedSection = importedHeading.closest('section')!;
    expect(importedSection.querySelectorAll('article')).toHaveLength(4);
    expect(importedSection.querySelectorAll('.bg-tint-strong .bg-accent')).toHaveLength(0);

    const showAllMusicBtn = screen.getByRole('button', { name: /Show All Music \(6\)/i });
    fireEvent.click(showAllMusicBtn);
    // Show All Music opens Spotify-style vertical AllMusicView inline inside Music/Home
    expect(screen.getByRole('region', { name: 'All Music' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play All Music' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sort: Recent' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Music' }));

    fireEvent.click(screen.getByRole('button', { name: 'Shuffle' }));
    expect(onShuffleMusic).toHaveBeenCalledTimes(1);

    cleanup();
    // Verify All tab also renders Shuffle + Imported Music row and excludes music from Recents/Completed
    render(
      <HomePage
        category="all"
        onOpenBook={() => {}}
        onOpenImport={() => {}}
        onOpenPlaylists={() => {}}
        onShuffleMusic={onShuffleMusic}
      />,
    );
    expect(screen.getByRole('button', { name: 'Shuffle' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Imported Music' })).toBeInTheDocument();
    const recentsSection = screen.getByRole('heading', { name: 'Recents' }).closest('section')!;
    expect(recentsSection).not.toHaveTextContent('Midnight Song 1');
    const completedSection = screen.getByRole('heading', { name: 'Completed' }).closest('section')!;
    expect(completedSection).toHaveTextContent('Dracula');
    expect(completedSection).not.toHaveTextContent('Midnight Song 1');

    cleanup();
    // Verify Music BookDetailPage omits Mark Complete, Export .zip, overall progressbar, and chapter done toggles
    render(
      <BookDetailPage
        itemId="music-1"
        onBack={() => {}}
        onExportBookZip={() => {}}
        onExportChapter={() => {}}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Export .zip' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mark Complete|Reset Progress/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('book-progress-panel')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mark Midnight Song 1/i })).not.toBeInTheDocument();
    expect(container.querySelectorAll('.bg-tint-strong .bg-accent')).toHaveLength(0);

    cleanup();
    // Direct BookCard contrast check: Music hides Done + bar, Audiobook shows Done
    const musicItem = useLibraryStore.getState().items.find((i) => i.id === 'music-1')!;
    const audiobookItem = useLibraryStore.getState().items.find((i) => i.id === 'book-a')!;
    const { rerender } = render(
      <BookCard item={musicItem} chapters={[]} onOpen={() => {}} />,
    );
    expect(screen.queryByText('Done')).not.toBeInTheDocument();
    rerender(<BookCard item={audiobookItem} chapters={[]} onOpen={() => {}} />);
    expect(screen.getByText('Done')).toBeInTheDocument();
  });

  it('renders compact action buttons inside VideoKnowledgeCard without overflow', () => {
    render(
      <VideoKnowledgeCard
        item={{
          id: 'yt-1',
          videoId: 'dQw4w9WgXcQ',
          title: 'Deep Focus Audio Philosophy',
          channelId: 'UC123',
          channelTitle: 'Mindset Lab',
          descriptionSnippet: 'Philosophy audio essay',
          publishedAt: '2026-01-01T00:00:00Z',
          durationSec: 1200,
          thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
          embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
          embeddable: true,
          topics: ['philosophy'],
          audioFriendlyScore: 90,
          shelves: [],
          source: 'seed',
          onlineOnly: false,
          officialAudioMatch: {
            matched: true,
            confidence: 0.92,
            source: 'itunes',
            feedUrl: 'https://example.com/feed.xml',
            enclosureUrl: 'https://example.com/ep.mp3',
            matchedAt: '2026-01-01T00:00:00Z',
          },
        }}
        viewLayout="grid"
        onPlayOnline={() => {}}
        onFindOfficialAudio={() => {}}
        onToggleWatchLater={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: /Download/i })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Play Deep Focus Audio Philosophy/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Watch Later/i }),
    ).not.toBeInTheDocument();
  });
});
