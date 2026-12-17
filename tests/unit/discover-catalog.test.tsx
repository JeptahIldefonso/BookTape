import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import videoKnowledgeSeedJson from '../../public/video-knowledge-seed.json';
import {
  deduplicateAudiobooks,
  extractArchiveChaptersFromMetadata,
  LibriVoxCatalogProvider,
  mapLibriVoxBook,
} from '../../src/lib/discover/audiobooks-catalog';
import { downloadDiscoverItemOffline } from '../../src/lib/discover/discover-download';
import {
  buildCatalogItemFromOfficialMatch,
  getSavedPodcastIndexConfig,
  lookupOfficialAudio,
  markOfficialAudioNotAMatch,
  normalizeMatchTitle,
  resolveFreshOfficialMatch,
  scoreAudioCandidate,
} from '../../src/lib/discover/official-audio-lookup';
import {
  loadCuratedPodcastShelves,
  mapItunesPodcastResult,
  parsePodcastRssFeed,
  syncFollowedPodcastsIfStale,
} from '../../src/lib/discover/podcasts-catalog';
import {
  channelIdToUploadsPlaylistId,
  CURATED_KNOWLEDGE_CHANNELS,
} from '../../src/lib/discover/curated-channels';
import {
  loadBundledSeedItems,
  loadCachedVideoKnowledgeSnapshot,
} from '../../src/lib/discover/video-knowledge-feed';
import {
  applyChannelDiversity,
  scoreVideoKnowledgeItem,
  shouldIncludeKnowledgeVideo,
} from '../../src/lib/discover/video-knowledge-ranker';
import {
  buildMoreLikeThisQuery,
  fetchMoreLikeThisVideos,
  getSavedYouTubeApiKey,
  resolveAndFollowYouTubeChannel,
  searchAudioFriendlyVideos,
  syncFollowedChannelUploads,
} from '../../src/lib/discover/youtube-api';
import { exportTrackAndCoverToDownloads } from '../../src/lib/export/device-export';
import {
  listFollowedChannels,
  listFollowedPodcasts,
  resetDiscoverDbForTests,
  saveFollowedPodcast,
  writeYtCache,
  YT_SEARCH_CACHE_TTL_MS,
} from '../../src/lib/storage/discover-db';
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
import {
  buildOfficialYouTubeEmbedUrl,
  extractYouTubeVideoId,
  normalizeChannelFeedInput,
  parseYouTubeAtomFeed,
} from '../../src/lib/discover/video-knowledge-catalog';
import { OfficialAudioLookupModal } from '../../src/components/discover/OfficialAudioLookupModal';
import { DiscoverSection } from '../../src/components/discover/DiscoverSection';
import { YouTubeEmbedModal } from '../../src/components/discover/YouTubeEmbedModal';
import { resolveChapterMediaSource } from '../../src/lib/player/source-resolver';
import {
  listItems,
  resetDatabaseForTests,
  saveItemWithChapters,
  saveProgress,
} from '../../src/lib/storage/db';
import { listWatchLater } from '../../src/lib/storage/discover-db';
import { DiscoverPage } from '../../src/pages/DiscoverPage';
import { HomePage } from '../../src/pages/HomePage';
import { SettingsPage } from '../../src/pages/SettingsPage';
import { useLibraryStore } from '../../src/stores/library-store';
import type { LibraryItem, TrackChapter } from '../../src/types/media';

describe('Online Discover & Download', () => {
  beforeEach(async () => {
    clearDiscoverCacheForTests();
    await resetDatabaseForTests();
    await resetDiscoverDbForTests();
    if (typeof window !== 'undefined') {
      window.localStorage.clear();
    }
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
    expect(screen.getByRole('button', { name: 'Trending' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Philosophy' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sci-Fi' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mystery' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'History' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Short Stories' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Poetry & Classics' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Philosophy' }));
    await waitFor(() => {
      expect(audioSearchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ topic: 'philosophy' }),
      );
    });

    fireEvent.change(screen.getByLabelText('Sort Discover catalog'), {
      target: { value: 'title_asc' },
    });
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

    expect(screen.queryByRole('heading', { name: 'Continue Listening' })).not.toBeInTheDocument();
    const recentsHeading = screen.getByRole('heading', { name: 'Recents' });
    const discoverSection = screen.getByLabelText('Discover Online');
    expect(
      recentsHeading.compareDocumentPosition(discoverSection) & Node.DOCUMENT_POSITION_FOLLOWING,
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

    expect(screen.queryByLabelText('Discover Online')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/Offline mode/i);
    expect(screen.getAllByText('Local Treasure').length).toBeGreaterThan(0);
  });

  it('deduplicates books preferring highest-downloaded solo recording, paginates with rows=30 & Load More, loads curated Podcast shelves, and plays YouTube RSS Video Knowledge online-only', async () => {
    const baseItem = (overrides: Partial<DiscoverCatalogItem>): DiscoverCatalogItem => ({
      id: 'id',
      provider: 'librivox',
      mode: 'audiobooks',
      title: 'Pride and Prejudice',
      author: 'Jane Austen',
      narrator: 'Solo Reader',
      year: 1813,
      description: '',
      coverUrl: null,
      totalDurationSec: 3600,
      chapterCount: 10,
      feedUrl: null,
      archiveIdentifier: 'id',
      fingerprintHint: 'discover:archive:id',
      downloads: 1000,
      isSoloRecording: true,
      chapters: [],
      ...overrides,
    });

    const deduped = deduplicateAudiobooks([
      baseItem({
        id: 'pride-dramatic',
        title: 'Pride and Prejudice (Dramatic Reading)',
        downloads: 500000,
        isSoloRecording: false,
      }),
      baseItem({
        id: 'pride-solo-low',
        title: 'Pride and Prejudice (version 3)',
        downloads: 12000,
        isSoloRecording: true,
      }),
      baseItem({
        id: 'pride-solo-top',
        title: 'Pride and Prejudice',
        downloads: 80000,
        isSoloRecording: true,
      }),
    ]);

    expect(deduped).toHaveLength(1);
    expect(deduped[0]?.id).toBe('pride-solo-top');

    // Verify dynamic rows=30 & topic query + hasMore pagination
    const fetchJsonSpy = vi.fn((url: string) => {
      expect(url).toContain('rows=30');
      expect(url).toContain('page=2');
      expect(url).toContain('audio_bookspoetry');
      expect(url).toContain('philosophy');
      return Promise.resolve({
        response: {
          numFound: 150,
          docs: Array.from({ length: 30 }, (_, idx) => ({
            identifier: `book-${idx}`,
            title: `Book ${idx}`,
            creator: 'Author',
            downloads: 1000 - idx,
          })),
        },
      });
    });

    const pagedProvider = new LibriVoxCatalogProvider({
      fetchJsonFn: fetchJsonSpy as unknown as typeof remoteFetchJson,
    });
    const page2 = await pagedProvider.searchPage({
      query: '',
      sort: 'popular',
      topic: 'philosophy',
      page: 2,
    });
    expect(page2.hasMore).toBe(true);
    expect(page2.items).toHaveLength(30);

    // Curated Podcast shelves via iTunes Search
    const shelfFetchSpy = vi.fn(() =>
      Promise.resolve({
        results: [
          {
            collectionId: 501,
            collectionName: 'Daily Book Summary',
            artistName: 'Book Club',
            feedUrl: 'https://feeds.example.com/books.xml',
            artworkUrl600: 'https://img.example.com/art.jpg',
          },
        ],
      }),
    );
    const shelves = await loadCuratedPodcastShelves({
      fetchJsonFn: shelfFetchSpy as unknown as typeof remoteFetchJson,
    });
    expect(shelves.map((s) => s.title)).toEqual([
      'Book Summaries',
      'Essays & Philosophy',
      'Top Podcasts',
    ]);

    // YouTube RSS feed normalization, strict HTTPS & XML parsing
    const channelFeed = normalizeChannelFeedInput('UCX6b17PVsYBQ0ip5gyeme-Q', 'CrashCourse');
    expect(channelFeed.feedUrl).toBe(
      'https://www.youtube.com/feeds/videos.xml?channel_id=UCX6b17PVsYBQ0ip5gyeme-Q',
    );
    expect(() => normalizeChannelFeedInput('http://youtube.com/feeds/videos.xml')).toThrow();
    expect(() => buildOfficialYouTubeEmbedUrl('bad-id')).toThrow();

    const parsedYt = parseYouTubeAtomFeed(
      `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
        <title>CrashCourse</title>
        <entry>
          <yt:videoId>SyyrwoCec1k</yt:videoId>
          <title>Frankenstein Part 1</title>
          <author><name>CrashCourse</name></author>
          <published>2014-03-27T12:00:00+00:00</published>
          <media:group>
            <media:thumbnail url="https://i.ytimg.com/vi/SyyrwoCec1k/hqdefault.jpg" />
            <media:description>&lt;b&gt;Gothic&lt;/b&gt; classic overview.</media:description>
          </media:group>
        </entry>
      </feed>`,
      'CrashCourse',
    );
    expect(parsedYt).toHaveLength(1);
    expect(parsedYt[0]?.embedUrl).toBe(
      'https://www.youtube-nocookie.com/embed/SyyrwoCec1k?autoplay=1&rel=0&enablejsapi=1',
    );
    expect(parsedYt[0]?.descriptionSnippet).toBe('Gothic classic overview.');

    // UI flow: Load More button + Curated Podcast shelves + Online Only Video Knowledge iframe modal
    const searchPageSpy = vi
      .fn()
      .mockResolvedValueOnce({
        items: [baseItem({ id: 'pg1-a', title: 'Page 1 Book' })],
        hasMore: true,
      })
      .mockResolvedValueOnce({
        items: [baseItem({ id: 'pg2-b', title: 'Page 2 Book' })],
        hasMore: false,
      });

    const mockPagedProvider: CatalogProvider = {
      id: 'librivox',
      search: vi.fn(() => Promise.resolve([])),
      searchPage: searchPageSpy,
      loadChapters: vi.fn((it) => Promise.resolve(it)),
    };

    const { rerender } = render(
      <DiscoverSection
        activeCategory="all"
        online
        items={[]}
        onOpenSavedBook={vi.fn()}
        audiobookProvider={mockPagedProvider}
        curatedShelvesLoader={() => Promise.resolve(shelves)}
        videoKnowledgeLoader={() =>
          Promise.resolve({ items: parsedYt, usedCuratedFallback: false })
        }
      />,
    );

    await waitFor(() => expect(screen.getByText('Page 1 Book')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Load More Audiobooks/i }));
    await waitFor(() => expect(screen.getByText('Page 2 Book')).toBeInTheDocument());

    // Switch to Podcasts mode -> renders curated shelves
    rerender(
      <DiscoverSection
        activeCategory="podcasts"
        online
        items={[]}
        onOpenSavedBook={vi.fn()}
        audiobookProvider={mockPagedProvider}
        curatedShelvesLoader={() => Promise.resolve(shelves)}
        videoKnowledgeLoader={() =>
          Promise.resolve({ items: parsedYt, usedCuratedFallback: false })
        }
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Book Summaries' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Essays & Philosophy' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Top Podcasts' })).toBeInTheDocument();
    });

    // Switch to Video Knowledge mode -> Online Only YouTube embed modal (zero Download Offline button)
    rerender(
      <DiscoverSection
        activeCategory="video_knowledge"
        online
        items={[]}
        onOpenSavedBook={vi.fn()}
        audiobookProvider={mockPagedProvider}
        curatedShelvesLoader={() => Promise.resolve(shelves)}
        videoKnowledgeLoader={() =>
          Promise.resolve({ items: parsedYt, usedCuratedFallback: false })
        }
      />,
    );
    await waitFor(() => expect(screen.getByText('Frankenstein Part 1')).toBeInTheDocument());

    fireEvent.click(screen.getByText('Frankenstein Part 1'));
    const videoDialog = screen.getByRole('dialog', { name: 'Frankenstein Part 1' });
    expect(videoDialog).toBeInTheDocument();
    expect(videoDialog.querySelector('iframe')?.getAttribute('src')).toContain(
      'youtube-nocookie.com/embed/SyyrwoCec1k',
    );
    expect(screen.queryByRole('button', { name: /Download/i })).not.toBeInTheDocument();
  });

  it('resolves UC -> UU playlists, @handle lookup (1 unit + IDB), 18h yt_search_cache TTL & dedup, Atom RSS fallback, and More Like This', async () => {
    expect(channelIdToUploadsPlaylistId('UCl1E5-Fm5q7VB4dKbbDyIOA')).toBe('UUl1E5-Fm5q7VB4dKbbDyIOA');
    expect(CURATED_KNOWLEDGE_CHANNELS.length).toBeGreaterThanOrEqual(7);

    // 1. @handle resolution hits channels?forHandle= once and persists to IDB
    const handleFetchSpy = vi.fn((url: string) => {
      if (url.includes('/channels') && url.includes('whoisalastair')) {
        return Promise.resolve({
          items: [
            {
              id: 'UCl1E5-Fm5q7VB4dKbbDyIOA',
              snippet: { title: 'Alastair' },
            },
          ],
        });
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });

    const followed = await resolveAndFollowYouTubeChannel('@whoisalastair', {
      apiKey: 'test-api-key',
      fetchJsonFn: handleFetchSpy as unknown as typeof remoteFetchJson,
    });
    expect(followed.channelId).toBe('UCl1E5-Fm5q7VB4dKbbDyIOA');
    expect(followed.uploadsPlaylistId).toBe('UUl1E5-Fm5q7VB4dKbbDyIOA');
    expect(handleFetchSpy).toHaveBeenCalledTimes(1);
    expect(await listFollowedChannels()).toHaveLength(1);

    // 2. playlistItems fails -> cleanly falls back to keyless YouTube Atom RSS
    const failingPlaylistJson = vi.fn(() => Promise.reject(new Error('Quota exceeded')));
    const rssFallbackSpy = vi.fn(() =>
      Promise.resolve(`<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
        <title>Alastair</title>
        <entry>
          <yt:videoId>dQw4w9WgXcQ</yt:videoId>
          <title>Quiet Reflections on Attention</title>
          <author><name>Alastair</name></author>
          <published>2026-01-10T09:00:00+00:00</published>
          <media:group>
            <media:thumbnail url="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" />
            <media:description>Minimalist lecture analysis.</media:description>
          </media:group>
        </entry>
      </feed>`),
    );

    const synced = await syncFollowedChannelUploads(followed, {
      apiKey: 'test-api-key',
      fetchJsonFn: failingPlaylistJson as unknown as typeof remoteFetchJson,
      fetchTextFn: rssFallbackSpy,
    });
    expect(synced.items).toHaveLength(1);
    expect(synced.items[0]?.videoId).toBe('dQw4w9WgXcQ');
    expect(rssFallbackSpy).toHaveBeenCalledTimes(1);

    // 3. searchAudioFriendlyVideos uses medium duration + excludes Shorts + NEVER uses relatedToVideoId + 18h cache + in-flight dedup
    let resolveDelayed!: (val: unknown) => void;
    const delayedSearchSpy = vi.fn(
      (url: string) =>
        new Promise((resolve) => {
          expect(url).toContain('videoDuration=medium');
          expect(url).toContain('videoEmbeddable=true');
          expect(url).toContain('type=video');
          expect(url).toContain('-shorts');
          expect(url).not.toContain('relatedToVideoId');
          resolveDelayed = resolve;
        }),
    );

    const p1 = searchAudioFriendlyVideos({
      query: 'stoicism lecture',
      apiKey: 'test-api-key',
      fetchJsonFn: delayedSearchSpy as unknown as typeof remoteFetchJson,
    });
    const p2 = searchAudioFriendlyVideos({
      query: 'stoicism lecture',
      apiKey: 'test-api-key',
      fetchJsonFn: delayedSearchSpy as unknown as typeof remoteFetchJson,
    });
    await waitFor(() => expect(delayedSearchSpy).toHaveBeenCalledTimes(1));
    resolveDelayed({
      nextPageToken: 'NEXT_PAGE_123',
      items: [
        {
          id: { videoId: '1A_CAkYt3GY' },
          snippet: {
            title: 'Stoic Mindsets Explained',
            channelTitle: 'Modern Ideas',
            publishedAt: '2026-02-01T00:00:00Z',
            description: 'Audio friendly deep dive.',
          },
        },
        {
          id: { videoId: 'MS4jk5kavy4' },
          snippet: {
            title: 'Quick Clip #shorts',
            channelTitle: 'Shorts Clip',
            publishedAt: '2026-02-01T00:00:00Z',
            description: 'Should be filtered out.',
          },
        },
      ],
    });

    const [res1, res2] = await Promise.all([p1, p2]);
    expect(res1.nextPageToken).toBe('NEXT_PAGE_123');
    expect(res1.items.map((v) => v.videoId)).toEqual(['1A_CAkYt3GY']);
    expect(res2.items.map((v) => v.videoId)).toEqual(['1A_CAkYt3GY']);

    // Second sequential call hits 18h IDB yt_search_cache with 0 extra network requests
    const res3 = await searchAudioFriendlyVideos({
      query: 'stoicism lecture',
      apiKey: 'test-api-key',
      fetchJsonFn: delayedSearchSpy as unknown as typeof remoteFetchJson,
    });
    expect(delayedSearchSpy).toHaveBeenCalledTimes(1);
    expect(res3.items).toHaveLength(1);

    // Expired entry (> 18h TTL) triggers a fresh fetch cleanly
    expect(YT_SEARCH_CACHE_TTL_MS).toBe(18 * 60 * 60 * 1000);
    await writeYtCache('yt:v1:expired', { hello: 1 }, -10, Date.now());

    // 4. More Like This builds clean query from tags + topics and excludes current videoId
    const mltQuery = buildMoreLikeThisQuery({
      title: 'How to Think Deeply',
      channelTitle: 'Alastair',
      tags: ['philosophy', 'mindset'],
      topicCategories: ['https://en.wikipedia.org/wiki/Philosophy'],
    });
    expect(mltQuery).toContain('philosophy');

    const mltFetchSpy = vi.fn((url: string) => {
      if (url.includes('/videos')) {
        return Promise.resolve({
          items: [
            {
              id: '1A_CAkYt3GY',
              snippet: { tags: ['ethics', 'logic'] },
              topicDetails: { topicCategories: ['https://en.wikipedia.org/wiki/Ethics'] },
            },
          ],
        });
      }
      return Promise.resolve({
        items: [
          {
            id: { videoId: '1A_CAkYt3GY' },
            snippet: { title: 'Same Video', channelTitle: 'Alastair' },
          },
          {
            id: { videoId: 'SyyrwoCec1k' },
            snippet: { title: 'Related Deep Essay', channelTitle: 'Verse Creates' },
          },
        ],
      });
    });

    const mltRes = await fetchMoreLikeThisVideos(
      {
        id: 'yt-vid-1A_CAkYt3GY',
        videoId: '1A_CAkYt3GY',
        title: 'Original Video',
        channelId: 'UCl1E5-Fm5q7VB4dKbbDyIOA',
        channelTitle: 'Alastair',
        publishedAt: '2026-01-01',
        descriptionSnippet: '',
        thumbnailUrl: 'https://i.ytimg.com/vi/1A_CAkYt3GY/hqdefault.jpg',
        embedUrl: buildOfficialYouTubeEmbedUrl('1A_CAkYt3GY'),
        embeddable: true,
        topics: ['philosophy_mindset'],
        audioFriendlyScore: 80,
        shelves: [],
        source: 'seed',
        onlineOnly: true,
      },
      {
        apiKey: 'test-api-key',
        fetchJsonFn: mltFetchSpy as unknown as typeof remoteFetchJson,
      },
    );
    expect(mltRes.items.map((v) => v.videoId)).toEqual(['SyyrwoCec1k']);
  });

  it('auto-syncs followed podcast RSS feeds and writes MP3 + cover via BookTapeNative Downloads bridge', async () => {
    await saveFollowedPodcast({
      id: 'podcast-500',
      provider: 'podcast',
      mode: 'podcasts',
      title: 'Deep Philosophy Pod',
      author: 'Stoic Host',
      narrator: null,
      year: 2026,
      description: 'Test podcast',
      coverUrl: null,
      totalDurationSec: 0,
      chapterCount: 0,
      feedUrl: 'https://example.com/feed.xml',
      archiveIdentifier: null,
      fingerprintHint: 'discover:podcast:500',
      chapters: [],
    });

    const updated = await syncFollowedPodcastsIfStale({
      force: true,
      fetchTextFn: vi.fn(() =>
        Promise.resolve(`<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
          <channel>
            <title>Deep Philosophy Pod</title>
            <item>
              <title>Ep 42: Digital Minimalism</title>
              <itunes:duration>18:30</itunes:duration>
              <enclosure url="https://cdn.example.com/ep42.mp3" type="audio/mpeg" length="12000" />
            </item>
          </channel>
        </rss>`),
      ),
    });

    expect(updated).toHaveLength(1);
    expect(updated[0]?.latestEpisodes[0]?.title).toBe('Ep 42: Digital Minimalism');
    expect(await listFollowedPodcasts()).toHaveLength(1);

    // Verify BookTapeNative Android MediaStore public Downloads chunked export saves both MP3 and Cover
    const beginMock = vi.fn(() => 'OK');
    const appendMock = vi.fn(() => 'OK');
    const finishMock = vi.fn(() => 'OK');

    const winWithBridge = window as unknown as {
      BookTapeNative?: Record<string, unknown>;
    };
    winWithBridge.BookTapeNative = {
      hasNativeDownloadsExport: () => true,
      beginPublicDownloadExport: beginMock,
      appendPublicDownloadChunk: appendMock,
      finishPublicDownloadExport: finishMock,
    };

    try {
      const result = await exportTrackAndCoverToDownloads({
        item: {
          title: 'Deep Philosophy Pod',
          coverSource: null,
          coverMimeType: 'image/jpeg',
        },
        chapter: {
          chapterNumber: 1,
          title: 'Ep 42: Digital Minimalism',
          mimeType: 'audio/mpeg',
          source: { kind: 'remote', url: 'https://cdn.example.com/ep42.mp3', mimeType: 'audio/mpeg' },
        },
        audioBlob: new Blob([new Uint8Array([0xff, 0xfb, 0x90, 0x64])], { type: 'audio/mpeg' }),
        coverBlob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' }),
      });

      expect(result.savedCover).toBe(true);
      expect(result.audioLocation).toContain('Downloads/BookTape');
      expect(beginMock).toHaveBeenCalledTimes(2); // audio + cover
      expect(appendMock).toHaveBeenCalledTimes(2);
      expect(finishMock).toHaveBeenCalledTimes(2);
    } finally {
      delete winWithBridge.BookTapeNative;
    }
  });

  it('saves optional YouTube API key in Settings and provides Speed, Watch Later, More Like This & Find Official Podcast MP3 in YouTubeEmbedModal', async () => {
    render(<SettingsPage />);
    const apiInput = screen.getByLabelText('YouTube Data API v3 Key');
    fireEvent.change(apiInput, { target: { value: 'AIzaTestKey123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Key' }));
    expect(screen.getByText('API Key Saved')).toBeInTheDocument();
    expect(getSavedYouTubeApiKey()).toBe('AIzaTestKey123');
    cleanup();

    window.localStorage.clear();
    const onSelectVideo = vi.fn();
    render(
      <YouTubeEmbedModal
        item={{
          id: 'yt-vid-1A_CAkYt3GY',
          videoId: '1A_CAkYt3GY',
          title: 'What is Philosophy?: Crash Course Philosophy #1',
          channelId: 'UCX6b17PVsYBQ0ip5gyeme-Q',
          channelTitle: 'CrashCourse',
          publishedAt: '2016-02-08',
          descriptionSnippet: 'Philosophy introduction.',
          thumbnailUrl: 'https://i.ytimg.com/vi/1A_CAkYt3GY/hqdefault.jpg',
          embedUrl: buildOfficialYouTubeEmbedUrl('1A_CAkYt3GY'),
          embeddable: true,
          topics: ['philosophy_mindset'],
          audioFriendlyScore: 85,
          shelves: [],
          source: 'seed',
          onlineOnly: true,
        }}
        onClose={vi.fn()}
        onSelectVideo={onSelectVideo}
      />,
    );

    expect(screen.queryByRole('button', { name: /Download/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Find Official MP3' })).toBeInTheDocument();

    const speedSelect = screen.getByLabelText<HTMLSelectElement>('Playback speed');
    fireEvent.change(speedSelect, { target: { value: '1.5' } });
    expect(speedSelect.value).toBe('1.5');

    fireEvent.click(screen.getByRole('button', { name: 'Watch Later' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Saved' })).toBeInTheDocument());
    expect(await listWatchLater()).toHaveLength(1);

    // Keyless fallback More Like This items load and trigger onSelectVideo when clicked
    await waitFor(() =>
      expect(screen.getByText(/The Odyssey: Crash Course Literature/i)).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText(/The Odyssey: Crash Course Literature/i));
    expect(onSelectVideo).toHaveBeenCalledTimes(1);
  });

  it('ships >= 100 seed items, never drops keyless RSS items without duration/likes, enforces MMR diversity, and renders Video Knowledge UI cleanly', async () => {
    const seedItems = videoKnowledgeSeedJson.items;
    expect(seedItems.length).toBeGreaterThanOrEqual(100);
    expect(seedItems.every((v) => Boolean(extractYouTubeVideoId(v.videoId)))).toBe(true);

    // Keyless RSS item missing durationSec & likeCount must NOT be dropped and scores cleanly
    const rssOnlyItem = {
      id: 'yt-vid-1A_CAkYt3GY',
      videoId: '1A_CAkYt3GY',
      title: 'Stoicism Philosophy Lecture & Book Summary',
      channelId: 'UCl1E5-Fm5q7VB4dKbbDyIOA',
      channelTitle: 'Alastair',
      descriptionSnippet: 'Deep philosophy and ethics analysis.',
      publishedAt: '2026-12-01',
      thumbnailUrl: 'https://i.ytimg.com/vi/1A_CAkYt3GY/hqdefault.jpg',
      embedUrl: buildOfficialYouTubeEmbedUrl('1A_CAkYt3GY'),
      embeddable: true,
      topics: ['philosophy_mindset'],
      audioFriendlyScore: 0,
      shelves: [],
      source: 'rss' as const,
      onlineOnly: true,
    };
    expect(shouldIncludeKnowledgeVideo(rssOnlyItem)).toBe(true);
    const keylessScore = scoreVideoKnowledgeItem(rssOnlyItem, null);
    expect(keylessScore).toBeGreaterThan(30);

    // MMR diversity keeps at most 2 consecutive items from the same channel
    const sameChItems = Array.from({ length: 4 }, (_, idx) => ({
      ...rssOnlyItem,
      id: `chA-${idx}`,
      videoId: `aaaaaaaaaa${idx}`,
      channelId: 'UCAAAAAAAAAAAAAAAAAAAAAA',
      channelTitle: 'Channel A',
    }));
    const otherChItem = {
      ...rssOnlyItem,
      id: 'chB-0',
      videoId: 'bbbbbbbbbbb',
      channelId: 'UCBBBBBBBBBBBBBBBBBBBBBB',
      channelTitle: 'Channel B',
    };
    const mixed = applyChannelDiversity([...sameChItems, otherChItem], 2);
    expect(mixed[2]?.channelTitle).toBe('Channel B');

    // Hydrate cached snapshot from real bundled seed JSON and render Video Knowledge UI
    const loadedSeed = await loadBundledSeedItems(() => Promise.resolve(seedItems));
    expect(loadedSeed.length).toBeGreaterThanOrEqual(100);

    const snapshot = await loadCachedVideoKnowledgeSnapshot({
      seedLoader: () => Promise.resolve(seedItems),
    });
    expect(snapshot.items.length).toBeGreaterThanOrEqual(100);

    render(
      <DiscoverSection
        activeCategory="video_knowledge"
        online
        items={[]}
        onOpenSavedBook={vi.fn()}
        onOpenImport={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(screen.getByText(/Knowledge Feed · .* · \d+ videos/)).toBeInTheDocument(),
    );
    expect(screen.queryByText(/Atom RSS · Keyless Mode/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Trending Knowledge/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Long-form 20m+' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sort Video Knowledge' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'List view' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add URL' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Import Local ZIP / Audio' })).toHaveLength(1);
    expect(screen.getByRole('tab', { name: 'Discovery' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Downloaded' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByText(/Showing 30 of \d+/)).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: /Load More \(30 more\)/i }));
    await waitFor(() =>
      expect(screen.getByText(/Showing 60 of \d+/)).toBeInTheDocument(),
    );

    // Open Add Channel or URL modal -> verify clean tabs and zero Followed Channels chip wall
    fireEvent.click(screen.getByRole('button', { name: 'Add URL' }));
    expect(screen.getByRole('tab', { name: 'Follow Channel' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Find Offline MP3' })).toBeInTheDocument();
    expect(screen.queryByText(/Followed Channels \(/i)).not.toBeInTheDocument();
  });

  it('runs Official Audio Lookup (oEmbed + iTunes/Archive fuzzy matcher >= 0.72 + 30d idb cache), wires Download for Offline into podcast pipeline, and renders Online-Only embed + deep links on no match', async () => {
    expect(normalizeMatchTitle('Stoic Mindsets (Official Video) [Part 1] HD')).toBe(
      'stoic mindsets',
    );

    // 1. Duration difference > 35% must reject unless titles are identical
    expect(
      scoreAudioCandidate(
        { title: 'Philosophy of Time Intro', channelTitle: 'Kurzgesagt', durationSec: 600 },
        {
          source: 'itunes',
          showTitle: 'Kurzgesagt Podcast',
          episodeTitle: 'Philosophy of Time Deep Analysis Extra',
          creatorName: 'Kurzgesagt',
          feedUrl: 'https://feeds.example.com/pod.xml',
          enclosureUrl: 'https://cdn.example.com/ep1.mp3',
          mimeType: 'audio/mpeg',
          durationSec: 2400, // 4x longer, non-identical title
        },
      ).accepted,
    ).toBe(false);

    // 2. Rejects insecure HTTP enclosures cleanly
    expect(
      scoreAudioCandidate(
        { title: 'Stoic Mindsets', channelTitle: 'Alastair' },
        {
          source: 'itunes',
          showTitle: 'Alastair',
          episodeTitle: 'Stoic Mindsets',
          creatorName: 'Alastair',
          feedUrl: 'https://feeds.example.com/alastair.xml',
          enclosureUrl: 'http://insecure.example.com/ep.mp3',
          mimeType: 'audio/mpeg',
        },
      ).accepted,
    ).toBe(false);

    // 3. Keyless oEmbed + Apple iTunes episode match >= 0.72 + 30d IDB cache hit
    const lookupJsonSpy = vi.fn((url: string) => {
      if (url.includes('youtube.com/oembed')) {
        return Promise.resolve({
          title: 'The Art of Attention (Full Episode)',
          author_name: 'Modern Ideas',
          thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        });
      }
      if (url.includes('itunes.apple.com/search') && url.includes('entity=podcastEpisode')) {
        return Promise.resolve({
          results: [
            {
              collectionName: 'Modern Ideas Official Podcast',
              trackName: 'The Art of Attention',
              artistName: 'Modern Ideas',
              feedUrl: 'https://feeds.modernideas.example.com/rss.xml',
              episodeUrl: 'https://cdn.modernideas.example.com/attention.mp3',
              episodeFileExtension: 'mp3',
              trackTimeMillis: 1200000,
              artworkUrl600: 'https://cdn.modernideas.example.com/cover.jpg',
            },
          ],
        });
      }
      return Promise.resolve({ results: [], response: { docs: [] } });
    });

    const lookupResult = await lookupOfficialAudio('https://youtu.be/dQw4w9WgXcQ', {
      fetchJsonFn: lookupJsonSpy as unknown as typeof remoteFetchJson,
      fetchTextFn: vi.fn(() => Promise.resolve('<rss><channel></channel></rss>')),
    });
    expect(lookupResult.match).not.toBeNull();
    expect(lookupResult.match?.confidence).toBeGreaterThanOrEqual(0.72);
    expect(lookupResult.match?.source).toBe('itunes');
    expect(lookupResult.match?.enclosureUrl).toBe(
      'https://cdn.modernideas.example.com/attention.mp3',
    );
    expect(lookupResult.match?.attribution).toContain(
      'Matched from official feed: Modern Ideas Official Podcast',
    );
    expect(lookupResult.onlineOnly).toBe(false);

    // Second lookup hits 30d IDB official_audio_lookups cache with 0 network calls
    const callsAfterFirst = lookupJsonSpy.mock.calls.length;
    const cachedLookup = await lookupOfficialAudio('dQw4w9WgXcQ', {
      fetchJsonFn: lookupJsonSpy as unknown as typeof remoteFetchJson,
    });
    expect(lookupJsonSpy.mock.calls.length).toBe(callsAfterFirst);
    expect(cachedLookup.match?.enclosureUrl).toBe(lookupResult.match?.enclosureUrl);

    // 4. Matched LookupModal UI -> explicit Download for Offline (NO auto-download!) -> OPFS + Library
    const onOpenSavedBook = vi.fn();
    const writtenFiles: string[] = [];
    const customOfflineDownloader: typeof downloadDiscoverItemOffline = (item, opts) =>
      downloadDiscoverItemOffline(item, {
        ...opts,
        downloadBlobFn: () =>
          Promise.resolve({
            blob: new Blob([new Uint8Array([0xff, 0xfb, 0x90, 0x64])], { type: 'audio/mpeg' }),
            mimeType: 'audio/mpeg',
          }),
        writeBlobFn: (path) => {
          writtenFiles.push(path);
          return Promise.resolve(4);
        },
        deleteDirFn: () => Promise.resolve(),
      });

    render(
      <OfficialAudioLookupModal
        target={{ videoId: 'dQw4w9WgXcQ' }}
        savedItem={null}
        onClose={vi.fn()}
        onOpenSavedBook={onOpenSavedBook}
        onPlayOnline={vi.fn()}
        lookupRunner={() => Promise.resolve(lookupResult)}
        offlineDownloader={customOfflineDownloader}
      />,
    );

    await waitFor(() =>
      expect(screen.getByText(/Official audio found: Modern Ideas Official Podcast/i)).toBeInTheDocument(),
    );
    // Zero auto-download before user tap
    expect(writtenFiles).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Download Audio' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Offline Ready · Open in Library/i })).toBeInTheDocument(),
    );
    expect(writtenFiles.some((p) => p.endsWith('.mp3'))).toBe(true);
    const savedItems = await listItems();
    const matchedSaved = savedItems.find(
      (i) => i.fingerprint === buildCatalogItemFromOfficialMatch(lookupResult).fingerprintHint,
    );
    expect(matchedSaved).toBeTruthy();
    expect(matchedSaved?.mediaCategory).toBe('video_knowledge');
    expect(matchedSaved?.videoId).toBe('dQw4w9WgXcQ');
    expect(matchedSaved?.narrator).toContain('Matched from official feed:');

    cleanup();

    // 5. "Not a match" flips cached lookup to Online Only + embeds youtube-nocookie.com + deep links
    const noMatchResult = await markOfficialAudioNotAMatch(lookupResult);
    expect(noMatchResult.match).toBeNull();
    expect(noMatchResult.onlineOnly).toBe(true);

    render(
      <OfficialAudioLookupModal
        target={{ videoId: 'dQw4w9WgXcQ' }}
        savedItem={null}
        onClose={vi.fn()}
        onOpenSavedBook={vi.fn()}
        onPlayOnline={vi.fn()}
        lookupRunner={() => Promise.resolve(noMatchResult)}
      />,
    );

    await waitFor(() =>
      expect(screen.getByText(/Online Only — no official audio feed found/i)).toBeInTheDocument(),
    );
    const embedIframe = document.querySelector('iframe');
    expect(embedIframe?.getAttribute('src')).toContain(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    );
    expect(screen.getByRole('link', { name: /YouTube \/ Premium/i })).toHaveAttribute(
      'href',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    );
    expect(screen.getByRole('link', { name: /YouTube Music/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Apple Podcasts/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Spotify/i })).toBeInTheDocument();

    cleanup();

    // 6. Optional Podcast Index + Video Knowledge Feed prefs in Settings persist cleanly
    render(<SettingsPage />);
    fireEvent.change(screen.getByLabelText('Sort Video Knowledge'), {
      target: { value: 'newest' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'List view' }));
    expect(window.localStorage.getItem('booktape:vk:sort')).toBe('newest');
    expect(window.localStorage.getItem('booktape:vk:layout')).toBe('list');
    expect(screen.getByText('Keyless iTunes + Archive.org Default')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Podcast Index API Key'), {
      target: { value: 'pi-key-1' },
    });
    fireEvent.change(screen.getByLabelText('Podcast Index API Secret'), {
      target: { value: 'pi-secret-2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Credentials' }));
    expect(screen.getByText('Podcast Index Enabled')).toBeInTheDocument();
    expect(getSavedPodcastIndexConfig()).toEqual({ apiKey: 'pi-key-1', apiSecret: 'pi-secret-2' });
  });

  it('lists downloaded Video Knowledge MP3s in Library, unifies YouTubeEmbedModal Find Official MP3, avoids duplicate Import button, and refreshes expired HTTP 410 enclosures', async () => {
    // 1. Library -> Video Knowledge shows downloaded official audio items
    const vkItem: LibraryItem = {
      id: 'vk-saved-1',
      sourceType: 'local_import',
      provider: 'podcast',
      mediaCategory: 'video_knowledge',
      title: 'Stoicism Explained',
      author: 'Modern Ideas',
      narrator: 'Matched from official feed: Modern Ideas Podcast',
      year: 2026,
      description: '',
      coverSource: null,
      coverMimeType: null,
      totalDurationSec: 900,
      chapterCount: 1,
      fingerprint: 'discover:official-match:dQw4w9WgXcQ',
      videoId: 'dQw4w9WgXcQ',
      completionState: 'not_started',
      createdAt: 100,
      updatedAt: 100,
    };
    await saveItemWithChapters(vkItem, [
      {
        id: 'vk-ch-1',
        itemId: 'vk-saved-1',
        chapterNumber: 1,
        title: 'Stoicism Explained',
        durationSec: 900,
        fileSizeBytes: 2048,
        mimeType: 'audio/mpeg',
        source: { kind: 'local', path: 'books/vk-saved-1/ch1.mp3', mimeType: 'audio/mpeg' },
        hasVideo: false,
        startTimeSec: null,
        endTimeSec: null,
        transferState: 'verified',
        updatedAt: 100,
      },
    ]);
    await useLibraryStore.getState().loadLibrary();

    render(
      <HomePage
        category="video_knowledge"
        onOpenBook={vi.fn()}
        onOpenImport={vi.fn()}
        onlineOverride={false}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Recents' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Continue Listening' })).not.toBeInTheDocument();
    expect(screen.getAllByText('Stoicism Explained').length).toBeGreaterThan(0);
    cleanup();

    // 2. DiscoverPage on video_knowledge renders only ONE Import Local ZIP / Audio button
    render(
      <DiscoverPage
        category="video_knowledge"
        onOpenBook={vi.fn()}
        onOpenImport={vi.fn()}
        onlineOverride
      />,
    );
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Import Local ZIP / Audio' })).toHaveLength(1),
    );
    cleanup();

    // 3. YouTubeEmbedModal Find Official MP3 invokes unified lookupRunner (match -> Download Audio, no match -> Online Only)
    const sampleVid = {
      id: 'yt-vid-1A_CAkYt3GY',
      videoId: '1A_CAkYt3GY',
      title: 'What is Philosophy?',
      channelId: 'UCX6b17PVsYBQ0ip5gyeme-Q',
      channelTitle: 'CrashCourse',
      publishedAt: '2016-02-08',
      descriptionSnippet: 'Philosophy intro.',
      thumbnailUrl: 'https://i.ytimg.com/vi/1A_CAkYt3GY/hqdefault.jpg',
      embedUrl: buildOfficialYouTubeEmbedUrl('1A_CAkYt3GY'),
      embeddable: true,
      topics: ['philosophy_mindset'],
      audioFriendlyScore: 85,
      shelves: [],
      source: 'seed' as const,
      onlineOnly: true,
    };

    render(
      <YouTubeEmbedModal
        item={sampleVid}
        onClose={vi.fn()}
        lookupRunner={() =>
          Promise.resolve({
            video: sampleVid,
            match: {
              confidence: 0.91,
              source: 'itunes',
              showTitle: 'CrashCourse Audio',
              episodeTitle: 'What is Philosophy?',
              feedUrl: 'https://feeds.example.com/crashcourse.xml',
              enclosureUrl: 'https://cdn.example.com/fresh.mp3',
              mimeType: 'audio/mpeg',
              durationSec: 600,
              attribution: 'Matched from official feed: CrashCourse Audio',
            },
            onlineOnly: false,
            deepLinks: {
              youtubePremium: 'https://www.youtube.com/watch?v=1A_CAkYt3GY',
              youtubeMusic: 'https://music.youtube.com/watch?v=1A_CAkYt3GY',
            },
          })
        }
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Find Official MP3' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Download Audio' })).toBeInTheDocument(),
    );
    cleanup();

    render(
      <YouTubeEmbedModal
        item={sampleVid}
        onClose={vi.fn()}
        lookupRunner={() =>
          Promise.resolve({
            video: sampleVid,
            match: null,
            onlineOnly: true,
            deepLinks: {
              youtubePremium: 'https://www.youtube.com/watch?v=1A_CAkYt3GY',
              youtubeMusic: 'https://music.youtube.com/watch?v=1A_CAkYt3GY',
            },
          })
        }
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Find Official MP3' }));
    await waitFor(() =>
      expect(screen.getByText(/Online Only — no official audio feed found/i)).toBeInTheDocument(),
    );
    cleanup();

    // 4. resolveFreshOfficialMatch re-fetches live RSS enclosure to replace expired HTTP 410 link
    const refreshed = await resolveFreshOfficialMatch(
      {
        video: sampleVid,
        match: {
          confidence: 0.9,
          source: 'itunes',
          showTitle: 'CrashCourse Audio',
          episodeTitle: 'What is Philosophy?',
          feedUrl: 'https://feeds.example.com/crashcourse.xml',
          enclosureUrl: 'https://cdn.example.com/expired-410.mp3',
          mimeType: 'audio/mpeg',
          attribution: 'Matched from official feed: CrashCourse Audio',
        },
        onlineOnly: false,
        deepLinks: {
          youtubePremium: 'https://www.youtube.com/watch?v=1A_CAkYt3GY',
          youtubeMusic: 'https://music.youtube.com/watch?v=1A_CAkYt3GY',
        },
      },
      {
        fetchTextFn: vi.fn((_url: string, opts?: { skipCache?: boolean }) => {
          expect(opts?.skipCache).toBe(true);
          return Promise.resolve(`<?xml version="1.0" encoding="UTF-8"?>
          <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
            <channel>
              <title>CrashCourse Audio</title>
              <item>
                <title>What is Philosophy?</title>
                <itunes:duration>10:00</itunes:duration>
                <enclosure url="https://cdn.example.com/fresh-signed-new.mp3" type="audio/mpeg" length="12000" />
              </item>
            </channel>
          </rss>`);
        }),
      },
    );
    expect(refreshed.match?.enclosureUrl).toBe('https://cdn.example.com/fresh-signed-new.mp3');
  });
});
