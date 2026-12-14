import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  extractArchiveChaptersFromMetadata,
  LibriVoxCatalogProvider,
  mapLibriVoxBook,
} from '../../src/lib/discover/audiobooks-catalog';
import { downloadDiscoverItemOffline } from '../../src/lib/discover/discover-download';
import {
  mapItunesPodcastResult,
  parsePodcastRssFeed,
} from '../../src/lib/discover/podcasts-catalog';
import {
  assertHttpsUrl,
  clearDiscoverCacheForTests,
  hasNativeHttpBridge,
  remoteDownloadBlob,
  remoteFetchJson,
  RemoteFetchError,
  sanitizePlainText,
} from '../../src/lib/discover/remote-fetch';
import type { CatalogProvider, DiscoverCatalogItem } from '../../src/lib/discover/types';
import { resolveChapterMediaSource } from '../../src/lib/player/source-resolver';
import {
  listItems,
  resetDatabaseForTests,
  saveItemWithChapters,
  saveProgress,
} from '../../src/lib/storage/db';
import { HomePage } from '../../src/pages/HomePage';
import { useLibraryStore } from '../../src/stores/library-store';
import type { LibraryItem, TrackChapter } from '../../src/types/media';

describe('Online Discover & Download', () => {
  beforeEach(async () => {
    clearDiscoverCacheForTests();
    await resetDatabaseForTests();
    useLibraryStore.setState({
      items: [],
      chaptersByItem: new Map(),
      progressByItem: new Map(),
      playlists: [],
      loaded: true,
    });
  });

  afterEach(() => {
    cleanup();
    const win = window as Window & {
      BookTapeNative?: unknown;
      __onBookTapeHttpResult?: unknown;
      __onBookTapeDownloadProgress?: unknown;
      __onBookTapeDownloadDone?: unknown;
    };
    delete win.BookTapeNative;
    delete win.__onBookTapeHttpResult;
    delete win.__onBookTapeDownloadProgress;
    delete win.__onBookTapeDownloadDone;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('enforces HTTPS URLs, sanitizes RSS/HTML plain text, routes HTTP via BookTapeNative, and caches responses', async () => {
    expect(() => assertHttpsUrl('http://insecure.example.com/feed.xml')).toThrow(RemoteFetchError);
    expect(() => assertHttpsUrl('javascript:alert(1)')).toThrow(RemoteFetchError);
    expect(assertHttpsUrl('https://archive.org/download/book/ch1.mp3')).toBe(
      'https://archive.org/download/book/ch1.mp3',
    );

    expect(
      sanitizePlainText('<p>Hello <b>world</b><script>evil()</script> &amp; friends!</p>'),
    ).toBe('Hello world & friends!');

    const nativeHttpGet = vi.fn((requestId: string) => {
      const win = window as Window & { __onBookTapeHttpResult?: (json: string) => void };
      setTimeout(() => {
        win.__onBookTapeHttpResult?.(
          JSON.stringify({
            requestId,
            ok: true,
            status: 200,
            text: JSON.stringify({ results: [{ trackName: 'Show A' }] }),
          }),
        );
      }, 0);
    });

    (window as Window & { BookTapeNative?: unknown }).BookTapeNative = {
      hasNativeHttpBridge: () => true,
      nativeHttpGet,
    };

    expect(hasNativeHttpBridge()).toBe(true);

    const first = await remoteFetchJson<{ results: Array<{ trackName: string }> }>(
      'https://itunes.apple.com/search?media=podcast&term=history',
    );
    const second = await remoteFetchJson<{ results: Array<{ trackName: string }> }>(
      'https://itunes.apple.com/search?media=podcast&term=history',
    );

    expect(first.results[0]?.trackName).toBe('Show A');
    expect(second.results[0]?.trackName).toBe('Show A');
    // Second call hits cache so Apple API rate limit is protected
    expect(nativeHttpGet).toHaveBeenCalledTimes(1);
  });

  it('streams native Android downloads via cache and always deletes temp cache files', async () => {
    const deleteNativeCacheFile = vi.fn();
    const nativeDownloadToCache = vi.fn((downloadId: string) => {
      const win = window as Window & {
        __onBookTapeDownloadProgress?: (json: string) => void;
        __onBookTapeDownloadDone?: (json: string) => void;
      };
      setTimeout(() => {
        win.__onBookTapeDownloadProgress?.(
          JSON.stringify({ downloadId, bytesLoaded: 2048, totalBytes: 4096 }),
        );
        win.__onBookTapeDownloadDone?.(
          JSON.stringify({
            downloadId,
            ok: true,
            filePath: '/data/user/0/com.booktape.app/files/booktape_downloads/dl_1.mp3',
            sizeBytes: 4096,
            mimeType: 'audio/mpeg',
          }),
        );
      }, 0);
    });

    (window as Window & { BookTapeNative?: unknown }).BookTapeNative = {
      hasNativeHttpBridge: () => true,
      nativeDownloadToCache,
      deleteNativeCacheFile,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 })),
      ),
    );

    const progressUpdates: number[] = [];
    const { blob, mimeType } = await remoteDownloadBlob(
      'https://archive.org/download/book/ch1.mp3',
      'ch1.mp3',
      {
        onProgress: (loaded) => progressUpdates.push(loaded),
        convertFileSrcFn: (p) => `https://localhost/_capacitor_file_${p}`,
      },
    );

    expect(blob.size).toBe(4);
    expect(mimeType).toBe('audio/mpeg');
    expect(progressUpdates).toEqual([2048]);
    expect(deleteNativeCacheFile).toHaveBeenCalledWith(
      '/data/user/0/com.booktape.app/files/booktape_downloads/dl_1.mp3',
    );
  });

  it('preserves LibriVox title, author, and volunteer narrator attribution, and skips insecure HTTP streams', async () => {
    const mapped = mapLibriVoxBook({
      id: 42,
      title: 'Frankenstein <b>Modern Prometheus</b>',
      description: '<p>A classic gothic novel.</p>',
      authors: [{ first_name: 'Mary', last_name: 'Shelley' }],
      copyright_year: '1818',
      totaltimesecs: 3600,
      url_iarchive: 'https://archive.org/details/frankenstein_shelley_0809_librivox',
      sections: [
        {
          section_number: '1',
          title: 'Letter 1',
          listen_url: 'https://archive.org/download/frankenstein/ch1.mp3',
          playtime: '12:30',
          readers: [{ display_name: 'Bob Neufeld' }],
        },
        {
          section_number: '2',
          title: 'Insecure Link',
          listen_url: 'http://archive.org/download/frankenstein/ch2.mp3',
          playtime: '10:00',
        },
      ],
    });

    expect(mapped).not.toBeNull();
    expect(mapped?.title).toBe('Frankenstein Modern Prometheus');
    expect(mapped?.author).toBe('Mary Shelley');
    expect(mapped?.narrator).toBe('Bob Neufeld');
    expect(mapped?.chapters).toHaveLength(1);
    expect(mapped?.chapters[0]?.streamUrl).toBe('https://archive.org/download/frankenstein/ch1.mp3');

    const extracted = extractArchiveChaptersFromMetadata(
      'frankenstein_shelley_0809_librivox',
      {
        metadata: {
          description: 'Read in English by Ruth Golding. For more information visit librivox.org.',
        },
        files: [
          { name: 'ch_01_64kb.mp3', format: '64Kbps MP3', length: '05:00', size: '1000' },
          { name: 'ch_01.mp3', format: 'VBR MP3', title: 'Chapter 1', length: '05:00', size: '2500' },
          { name: '__ia_thumb.jpg', format: 'Item Tile', size: '14000' },
          { name: 'frankenstein_cover.jpg', format: 'JPEG', size: '72000' },
        ],
      },
      null,
    );
    expect(extracted.narrator).toBe('Ruth Golding');
    expect(extracted.coverUrl).toBe(
      'https://archive.org/download/frankenstein_shelley_0809_librivox/frankenstein_cover.jpg',
    );
    expect(extracted.chapters).toHaveLength(1);

    const multilineNarrator = extractArchiveChaptersFromMetadata(
      'moby_dick_librivox',
      {
        metadata: {
          description: 'Read by Stewart Wills\n\nFew things, even in literature, can really be said to be unique.',
        },
        files: [],
      },
      null,
    );
    expect(multilineNarrator.narrator).toBe('Stewart Wills');
    expect(extracted.chapters[0]?.fileSizeBytes).toBe(2500);

    // Podcast XML parser rejects insecure HTTP enclosures and strips HTML tags
    expect(
      mapItunesPodcastResult({
        collectionId: 99,
        collectionName: 'Http Podcast',
        feedUrl: 'http://insecure.example.com/rss.xml',
      }),
    ).toBeNull();

    const rssParsed = parsePodcastRssFeed(
      `<rss><channel><description>&lt;p&gt;Science show&lt;/p&gt;</description>
        <item>
          <title>Ep 1 &amp; Beyond</title>
          <enclosure url="https://cdn.pod.example/ep1.mp3" type="audio/mpeg" length="5000" />
          <itunes:duration>15:30</itunes:duration>
          <itunes:author>Host Name</itunes:author>
        </item>
        <item>
          <title>Insecure Ep</title>
          <enclosure url="http://cdn.pod.example/ep2.mp3" type="audio/mpeg" length="5000" />
        </item>
      </channel></rss>`,
      'Fallback Host',
    );
    expect(rssParsed.description).toBe('Science show');
    expect(rssParsed.episodes).toHaveLength(1);
    expect(rssParsed.episodes[0]).toMatchObject({
      title: 'Ep 1 & Beyond',
      durationSec: 930,
      narrator: 'Host Name',
    });

    // Source resolver rejects non-HTTPS remote URLs cleanly
    const badChapter: TrackChapter = {
      id: 'bad-ch',
      itemId: 'bad-book',
      chapterNumber: 1,
      title: 'Ch 1',
      durationSec: 60,
      fileSizeBytes: 100,
      mimeType: 'audio/mpeg',
      source: { kind: 'remote', url: 'http://bad.example.com/ch1.mp3', mimeType: 'audio/mpeg' },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: 1,
    };
    await expect(resolveChapterMediaSource(badChapter)).rejects.toThrow(/HTTPS/i);

    const provider = new LibriVoxCatalogProvider({
      fetchJsonFn: vi.fn(() =>
        Promise.resolve({ response: { docs: [] } }),
      ) as unknown as typeof remoteFetchJson,
    });
    expect(await provider.search({ query: 'nobody', sort: 'title_asc' })).toEqual([]);
  });

  it('downloads chapters into offline local storage with extensions/mimeType and cleans partial files on abort', async () => {
    const sampleBook: DiscoverCatalogItem = {
      id: 'librivox-77',
      provider: 'librivox',
      mode: 'audiobooks',
      title: 'The Time Machine',
      author: 'H. G. Wells',
      narrator: 'Alan Davis-Drake',
      year: 1895,
      description: 'Classic sci-fi novella',
      coverUrl: 'https://archive.org/services/img/time_machine_librivox',
      totalDurationSec: 600,
      chapterCount: 2,
      feedUrl: null,
      archiveIdentifier: 'time_machine_librivox',
      fingerprintHint: 'discover:librivox:77',
      chapters: [
        {
          chapterNumber: 1,
          title: 'Introduction',
          durationSec: 300,
          streamUrl: 'https://archive.org/download/tm/tm_01.mp3',
          mimeType: 'audio/mpeg',
          fileSizeBytes: 1000,
          hasVideo: false,
          narrator: 'Alan Davis-Drake',
        },
        {
          chapterNumber: 2,
          title: 'The Machine',
          durationSec: 300,
          streamUrl: 'https://archive.org/download/tm/tm_02.mp3',
          mimeType: 'audio/mpeg',
          fileSizeBytes: 1000,
          hasVideo: false,
          narrator: 'Alan Davis-Drake',
        },
      ],
    };

    const writtenPaths: string[] = [];
    const deletedDirs: string[] = [];
    const controller = new AbortController();

    const failingDownload = vi
      .fn()
      .mockResolvedValueOnce({ blob: new Blob([new Uint8Array([1, 2])]), mimeType: 'audio/mpeg' })
      .mockImplementationOnce(() => {
        controller.abort();
        return Promise.reject(new DOMException('Aborted', 'AbortError'));
      });

    await expect(
      downloadDiscoverItemOffline(sampleBook, {
        signal: controller.signal,
        downloadBlobFn: failingDownload,
        writeBlobFn: (path) => {
          writtenPaths.push(path);
          return Promise.resolve(2);
        },
        deleteDirFn: (dir) => {
          deletedDirs.push(dir);
          return Promise.resolve();
        },
      }),
    ).rejects.toThrow();

    expect(deletedDirs).toHaveLength(1);
    expect(await listItems()).toHaveLength(0);

    // Full clean download succeeds and preserves provider, narrator, extension & mimeType + fallback remote cover on CORS block
    writtenPaths.length = 0;
    const downloadBlobMock = vi.fn((url: string) => {
      if (url.includes('/services/img/')) {
        return Promise.reject(new Error('CORS blocked image fetch'));
      }
      return Promise.resolve({ blob: new Blob([new Uint8Array([9, 8, 7])]), mimeType: 'audio/mpeg' });
    });
    const saved = await downloadDiscoverItemOffline(sampleBook, {
      downloadBlobFn: downloadBlobMock,
      writeBlobFn: (path) => {
        writtenPaths.push(path);
        return Promise.resolve(3);
      },
      deleteDirFn: () => Promise.resolve(),
    });

    expect(writtenPaths).toHaveLength(2);
    expect(writtenPaths.every((p) => p.endsWith('.mp3'))).toBe(true);
    expect(saved.item.provider).toBe('librivox');
    expect(saved.item.narrator).toBe('Alan Davis-Drake');
    expect(saved.item.coverSource).toEqual({
      kind: 'remote',
      url: 'https://archive.org/services/img/time_machine_librivox',
      mimeType: 'image/jpeg',
    });
    expect(saved.chapters[0]?.source).toMatchObject({
      kind: 'local',
      mimeType: 'audio/mpeg',
    });
    expect(await listItems()).toHaveLength(1);
  });

  it('renders HomePage Discover flow online, keeps Continue Listening above Discover, opens chapter detail, and hides Discover offline', async () => {
    const sampleBook: DiscoverCatalogItem = {
      id: 'librivox-999',
      provider: 'librivox',
      mode: 'audiobooks',
      title: 'The Odyssey',
      author: 'Homer',
      narrator: 'Phil Chenevert',
      year: -800,
      description: 'Ancient Greek epic poem.',
      coverUrl: 'https://archive.org/services/img/time_machine_librivox',
      totalDurationSec: 4200,
      chapterCount: 1,
      feedUrl: null,
      archiveIdentifier: 'odyssey_librivox',
      fingerprintHint: 'discover:librivox:999',
      chapters: [
        {
          chapterNumber: 1,
          title: 'Book I',
          durationSec: 4200,
          streamUrl: 'https://archive.org/download/odyssey/01.mp3',
          mimeType: 'audio/mpeg',
          fileSizeBytes: 5000,
          hasVideo: false,
          narrator: 'Phil Chenevert',
        },
      ],
    };

    const audioSearchSpy = vi.fn(() => Promise.resolve([sampleBook]));
    const mockAudiobooksProvider: CatalogProvider = {
      id: 'librivox',
      search: audioSearchSpy,
      loadChapters: vi.fn((it) => Promise.resolve(it)),
    };
    const mockPodcastProvider: CatalogProvider = {
      id: 'podcast',
      search: vi.fn(() => Promise.resolve([])),
      loadChapters: vi.fn((it) => Promise.resolve(it)),
    };

    render(
      <HomePage
        onOpenBook={vi.fn()}
        onOpenImport={vi.fn()}
        discoverProviders={{ audiobooks: mockAudiobooksProvider, podcasts: mockPodcastProvider }}
        onlineOverride
      />,
    );

    expect(screen.getByRole('button', { name: /Import Local ZIP \/ Audio/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Audiobooks' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Podcasts' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All Available' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'A–Z' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chronological (Oldest)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chronological (Newest)' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'A–Z' }));
    await waitFor(() => {
      expect(audioSearchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ sort: 'title_asc' }),
      );
    });

    await waitFor(() => {
      expect(screen.getByText('The Odyssey')).toBeInTheDocument();
    });
    expect(screen.getByText(/Read by Phil Chenevert/i)).toBeInTheDocument();

    // Tapping book opens detail modal with Stream Now + Download Offline + chapter list
    fireEvent.click(screen.getByText('The Odyssey'));
    expect(screen.getByRole('dialog', { name: 'The Odyssey' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Stream Now/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download Offline/i })).toBeInTheDocument();
    expect(screen.getByText('Book I')).toBeInTheDocument();

    cleanup();

    // Seed a local book and verify Continue Listening sits ABOVE Discover
    const localBook: LibraryItem = {
      id: 'local-1',
      sourceType: 'local_import',
      provider: 'local',
      mediaCategory: 'audiobook',
      title: 'Local Treasure',
      author: 'R. L. Stevenson',
      narrator: null,
      year: 1883,
      description: '',
      coverSource: null,
      coverMimeType: null,
      totalDurationSec: 900,
      chapterCount: 1,
      fingerprint: 'fp-local-treasure',
      completionState: 'in_progress',
      createdAt: 1000,
      updatedAt: 2000,
    };
    const localCh: TrackChapter = {
      id: 'local-ch-1',
      itemId: 'local-1',
      chapterNumber: 1,
      title: 'Part 1',
      durationSec: 900,
      fileSizeBytes: 1000,
      mimeType: 'audio/mpeg',
      source: { kind: 'local', path: 'books/local-1/ch1.mp3', mimeType: 'audio/mpeg' },
      hasVideo: false,
      startTimeSec: null,
      endTimeSec: null,
      transferState: 'verified',
      updatedAt: 2000,
    };
    await saveItemWithChapters(localBook, [localCh]);
    await saveProgress({
      itemId: 'local-1',
      chapterId: 'local-ch-1',
      chapterNumber: 1,
      positionSec: 120,
      playbackRate: 1,
      completedChapterIds: [],
      updatedAt: 2000,
    });
    await useLibraryStore.getState().loadLibrary();

    const { rerender } = render(
      <HomePage
        onOpenBook={vi.fn()}
        onOpenImport={vi.fn()}
        discoverProviders={{ audiobooks: mockAudiobooksProvider, podcasts: mockPodcastProvider }}
        onlineOverride
      />,
    );

    const continueHeading = screen.getByRole('heading', { name: 'Continue Listening' });
    const discoverHeading = screen.getByRole('heading', { name: 'Discover' });
    expect(
      continueHeading.compareDocumentPosition(discoverHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Switching offline hides Discover shelves and shows offline banner
    rerender(
      <HomePage
        onOpenBook={vi.fn()}
        onOpenImport={vi.fn()}
        discoverProviders={{ audiobooks: mockAudiobooksProvider, podcasts: mockPodcastProvider }}
        onlineOverride={false}
      />,
    );

    expect(screen.queryByRole('heading', { name: 'Discover' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/Offline mode/i);
    expect(screen.getAllByText('Local Treasure').length).toBeGreaterThan(0);
  });
});
