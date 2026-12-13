import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDatabaseForTests, saveItemWithChapters } from '../../src/lib/storage/db';
import { BookDetailPage } from '../../src/pages/BookDetailPage';
import { LibraryPage } from '../../src/pages/LibraryPage';
import { PlaylistsPage } from '../../src/pages/PlaylistsPage';
import { SearchPage } from '../../src/pages/SearchPage';
import { useLibraryStore } from '../../src/stores/library-store';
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

describe('LibraryPage and PlaylistsPage', () => {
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

  it('filters library items by completion and author', () => {
    render(<LibraryPage onOpenBook={() => {}} onOpenImport={() => {}} onOpenPlaylists={() => {}} />);

    expect(screen.getByText('Dracula')).toBeInTheDocument();
    expect(screen.getByText('Design Talk Live')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Completed' }));
    expect(screen.getByText('Dracula')).toBeInTheDocument();
    expect(screen.queryByText('Design Talk Live')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'All Status' }));
    fireEvent.change(screen.getByLabelText('Filter by author'), {
      target: { value: 'Studio Host' },
    });
    expect(screen.queryByText('Dracula')).not.toBeInTheDocument();
    expect(screen.getByText('Design Talk Live')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Switch to list view' }));
    expect(screen.getByRole('button', { name: 'Switch to grid view' })).toBeInTheDocument();
    expect(screen.getByText('Design Talk Live')).toBeInTheDocument();
  });

  it('creates a custom playlist cleanly', async () => {
    render(<PlaylistsPage onOpenBook={() => {}} />);

    fireEvent.change(screen.getByPlaceholderText(/New playlist name/i), {
      target: { value: 'Night Walk' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Playlist/i }));

    await waitFor(() => {
      expect(screen.getByText('Night Walk')).toBeInTheDocument();
    });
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

  it('deletes a book from BookDetailPage cleanly without snapshot loop errors', async () => {
    const onBack = vi.fn();
    render(<BookDetailPage itemId="book-a" onBack={onBack} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete book' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }));

    await waitFor(() => {
      expect(onBack).toHaveBeenCalledTimes(1);
    });
  });
});
