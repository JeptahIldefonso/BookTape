import {
  AlertCircle,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  Download,
  HardDriveDownload,
  Loader2,
  Mic,
  Play,
  Podcast,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  downloadDiscoverItemOffline,
  streamDiscoverItemNow,
  type DiscoverDownloadProgress,
} from '../../lib/discover/discover-download';
import { remoteDownloadBlob } from '../../lib/discover/remote-fetch';
import type { CatalogProvider, DiscoverCatalogItem } from '../../lib/discover/types';
import { exportTrackAndCoverToDownloads } from '../../lib/export/device-export';
import { formatDurationHuman } from '../../lib/library/filters';
import {
  listFollowedPodcasts,
  removeFollowedPodcastRecord,
  saveFollowedPodcast,
} from '../../lib/storage/discover-db';
import type { LibraryItem } from '../../types/media';
import { GenreCoverFallback } from '../library/BookCover';

interface DiscoverDetailModalProps {
  item: DiscoverCatalogItem | null;
  provider: CatalogProvider;
  savedItem: LibraryItem | null;
  onClose: () => void;
  onOpenSavedBook: (itemId: string) => void;
}

export function DiscoverDetailModal({
  item,
  provider,
  savedItem,
  onClose,
  onOpenSavedBook,
}: DiscoverDetailModalProps) {
  const [hydration, setHydration] = useState<{
    itemId: string;
    loaded: DiscoverCatalogItem | null;
    error: string | null;
  } | null>(null);
  const [coverFailedForId, setCoverFailedForId] = useState<string | null>(null);

  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<DiscoverDownloadProgress | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [completedSavedItem, setCompletedSavedItem] = useState<{
    sourceId: string;
    saved: LibraryItem;
  } | null>(null);
  const [followedPodcastIds, setFollowedPodcastIds] = useState<Set<string>>(() => new Set());
  const [savingToDownloadsIdx, setSavingToDownloadsIdx] = useState<number | null>(null);
  const [deviceExportNotice, setDeviceExportNotice] = useState<string | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!item || item.mode !== 'podcasts') return;
    let active = true;
    void listFollowedPodcasts()
      .then((records) => {
        if (active) {
          setFollowedPodcastIds(new Set(records.map((r) => r.id)));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [item]);

  useEffect(() => {
    if (!item || item.chapters.length > 0) {
      return;
    }

    const controller = new AbortController();
    void provider
      .loadChapters(item, controller.signal)
      .then((hydrated) => {
        if (!controller.signal.aborted) {
          setHydration({ itemId: item.id, loaded: hydrated, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setHydration({
            itemId: item.id,
            loaded: null,
            error: err instanceof Error ? err.message : 'Unable to load chapters or episodes.',
          });
        }
      });

    return () => {
      controller.abort();
    };
  }, [item, provider]);

  useEffect(() => {
    return () => {
      downloadAbortRef.current?.abort();
    };
  }, []);

  if (!item) return null;

  const matchingHydration = hydration?.itemId === item.id ? hydration : null;
  const loadedItem = matchingHydration?.loaded ?? item;
  const loadError = matchingHydration?.error ?? null;
  const loadingChapters = item.chapters.length === 0 && !matchingHydration;
  const coverFailed = coverFailedForId === item.id;

  const activeSaved =
    completedSavedItem?.sourceId === item.id ? completedSavedItem.saved : savedItem;
  const fallbackCategory = loadedItem.mode === 'audiobooks' ? 'audiobook' : 'podcast_audio';

  async function handleStreamChapter(startIndex = 0) {
    if (loadedItem.chapters.length === 0) return;
    setDownloadError(null);
    try {
      await streamDiscoverItemNow(loadedItem, startIndex);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Unable to stream audio.');
    }
  }

  async function handleDownloadOffline(chapterIndices?: number[]) {
    if (loadedItem.chapters.length === 0 || downloadingKey) return;
    const key = chapterIndices?.length === 1 ? `ep-${chapterIndices[0]}` : 'all';
    const controller = new AbortController();
    downloadAbortRef.current = controller;
    setDownloadingKey(key);
    setDownloadError(null);
    setDownloadProgress({
      completedCount: 0,
      totalCount: chapterIndices?.length ?? loadedItem.chapters.length,
      currentTitle: loadedItem.chapters[chapterIndices?.[0] ?? 0]?.title ?? loadedItem.title,
      bytesLoaded: 0,
      totalBytes: 0,
    });

    try {
      const saved = await downloadDiscoverItemOffline(loadedItem, {
        chapterIndices,
        signal: controller.signal,
        onProgress: (info) => setDownloadProgress(info),
      });
      setCompletedSavedItem({ sourceId: loadedItem.id, saved: saved.item });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setDownloadError(
          err instanceof Error ? err.message : 'Offline download failed. Partial files cleaned.',
        );
      }
    } finally {
      downloadAbortRef.current = null;
      setDownloadingKey(null);
      setDownloadProgress(null);
    }
  }

  function handleCancelDownload() {
    downloadAbortRef.current?.abort();
  }

  const isFollowedPodcast = loadedItem.mode === 'podcasts' && followedPodcastIds.has(loadedItem.id);

  async function handleToggleFollowPodcast() {
    if (loadedItem.mode !== 'podcasts') return;
    if (followedPodcastIds.has(loadedItem.id)) {
      await removeFollowedPodcastRecord(loadedItem.id);
      setFollowedPodcastIds((prev) => {
        const next = new Set(prev);
        next.delete(loadedItem.id);
        return next;
      });
    } else {
      await saveFollowedPodcast(loadedItem);
      setFollowedPodcastIds((prev) => {
        const next = new Set(prev);
        next.add(loadedItem.id);
        return next;
      });
    }
  }

  async function handleSaveChapterToDownloads(chapterIndex = 0) {
    const ch = loadedItem.chapters[chapterIndex];
    if (!ch || downloadingKey || savingToDownloadsIdx !== null) return;
    const controller = new AbortController();
    downloadAbortRef.current = controller;
    setSavingToDownloadsIdx(chapterIndex);
    setDownloadError(null);
    setDeviceExportNotice(null);

    try {
      const audioRes = await remoteDownloadBlob(
        ch.streamUrl,
        `${String(ch.chapterNumber).padStart(2, '0')} - ${ch.title}.mp3`,
        {
          signal: controller.signal,
        },
      );

      let coverBlob: Blob | null = null;
      if (loadedItem.coverUrl) {
        try {
          const coverRes = await remoteDownloadBlob(
            loadedItem.coverUrl,
            'cover.jpg',
            {
              signal: controller.signal,
            },
          );
          coverBlob = coverRes.blob;
        } catch {
          coverBlob = null;
        }
      }

      const exported = await exportTrackAndCoverToDownloads({
        item: {
          title: loadedItem.title,
          coverSource: loadedItem.coverUrl
            ? { kind: 'remote', url: loadedItem.coverUrl }
            : null,
          coverMimeType: coverBlob?.type ?? 'image/jpeg',
        },
        chapter: {
          chapterNumber: ch.chapterNumber,
          title: ch.title,
          mimeType: ch.mimeType || audioRes.mimeType || 'audio/mpeg',
          source: { kind: 'remote', url: ch.streamUrl, mimeType: ch.mimeType },
        },
        audioBlob: audioRes.blob,
        coverBlob,
      });

      setDeviceExportNotice(
        `Saved ${ch.title}${exported.savedCover ? ' + cover' : ''} to ${exported.audioLocation}.`,
      );
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setDownloadError(
          err instanceof Error ? err.message : 'Unable to save file to device Downloads.',
        );
      }
    } finally {
      downloadAbortRef.current = null;
      setSavingToDownloadsIdx(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={loadedItem.title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-overlay p-0 md:items-center md:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-line bg-surface pb-[env(safe-area-inset-bottom)] md:rounded-2xl md:pb-0">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between border-b border-line px-4 py-3 sm:px-5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-tint px-2.5 py-1 text-[11px] font-semibold text-accent">
            {loadedItem.mode === 'audiobooks' ? (
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Podcast className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {loadedItem.provider === 'librivox' ? 'LibriVox Public Domain' : 'Podcast RSS'}
            </span>
          </span>

          <button
            type="button"
            onClick={() => {
              if (downloadingKey) handleCancelDownload();
              onClose();
            }}
            aria-label="Close detail view"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          <div className="flex flex-col gap-4 sm:flex-row">
            <div className="h-32 w-32 shrink-0 overflow-hidden rounded-xl border border-line bg-canvas sm:h-36 sm:w-36">
              {loadedItem.coverUrl && !coverFailed ? (
                <img
                  src={loadedItem.coverUrl}
                  alt={`${loadedItem.title} cover`}
                  onError={() => setCoverFailedForId(loadedItem.id)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <GenreCoverFallback
                  mediaCategory={fallbackCategory}
                  title={loadedItem.title}
                />
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1.5">
              <h2 className="text-xl font-bold leading-tight text-text-primary">
                {loadedItem.title}
              </h2>
              <p className="text-sm font-medium text-text-primary">{loadedItem.author}</p>
              {loadedItem.narrator ? (
                <p className="text-xs text-text-secondary">
                  Volunteer Narrator: <span className="text-text-primary">{loadedItem.narrator}</span>
                </p>
              ) : null}
              <p className="text-xs text-text-secondary">
                {loadedItem.year ? `${loadedItem.year} · ` : ''}
                {loadedItem.chapters.length > 0
                  ? `${loadedItem.chapters.length} ${
                      loadedItem.mode === 'audiobooks' ? 'chapters' : 'episodes'
                    }`
                  : loadedItem.chapterCount > 0
                    ? `${loadedItem.chapterCount} ${
                        loadedItem.mode === 'audiobooks' ? 'chapters' : 'episodes'
                      }`
                    : 'Loading details…'}
                {loadedItem.totalDurationSec > 0
                  ? ` · ${formatDurationHuman(loadedItem.totalDurationSec)}`
                  : ''}
              </p>
            </div>
          </div>

          {loadedItem.description ? (
            <p className="line-clamp-4 text-xs leading-relaxed text-text-secondary">
              {loadedItem.description}
            </p>
          ) : null}

          {/* Primary Actions: Stream Now & Download Offline (min 44px touch targets) */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={loadingChapters || loadedItem.chapters.length === 0}
              onClick={() => void handleStreamChapter(0)}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-on-accent transition hover:bg-accent-hover disabled:opacity-50"
            >
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>Stream Now</span>
            </button>

            {downloadingKey || savingToDownloadsIdx !== null ? (
              <button
                type="button"
                onClick={handleCancelDownload}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-warn-border bg-warn-bg px-4 text-xs font-semibold text-warn-text"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                <span>{savingToDownloadsIdx !== null ? 'Cancel Save' : 'Cancel Download'}</span>
              </button>
            ) : activeSaved ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSavedBook(activeSaved.id);
                }}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-accent/50 bg-tint px-4 text-xs font-semibold text-accent transition hover:bg-tint-strong"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Offline Ready · Open in Library</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={loadingChapters || loadedItem.chapters.length === 0}
                onClick={() =>
                  void handleDownloadOffline(
                    loadedItem.mode === 'podcasts' && loadedItem.chapters.length > 5
                      ? [0]
                      : undefined,
                  )
                }
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-canvas px-5 text-sm font-semibold text-text-primary transition hover:bg-tint-strong disabled:opacity-50"
              >
                <Download className="h-4 w-4 text-accent" aria-hidden="true" />
                <span>
                  {loadedItem.mode === 'podcasts' && loadedItem.chapters.length > 5
                    ? 'Download Latest Offline'
                    : 'Download Offline'}
                </span>
              </button>
            )}

            <button
              type="button"
              disabled={
                loadingChapters ||
                loadedItem.chapters.length === 0 ||
                Boolean(downloadingKey) ||
                savingToDownloadsIdx !== null
              }
              onClick={() => void handleSaveChapterToDownloads(0)}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-canvas px-4 text-xs font-semibold text-text-primary transition hover:bg-tint-strong disabled:opacity-50"
            >
              {savingToDownloadsIdx === 0 ? (
                <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
              ) : (
                <HardDriveDownload className="h-4 w-4 text-accent" aria-hidden="true" />
              )}
              <span>Save MP3 + Cover to Downloads</span>
            </button>

            {loadedItem.mode === 'podcasts' && loadedItem.feedUrl ? (
              <button
                type="button"
                onClick={() => void handleToggleFollowPodcast()}
                className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-xs font-semibold transition ${
                  isFollowedPodcast
                    ? 'border-accent/50 bg-tint text-accent'
                    : 'border-line bg-canvas text-text-primary hover:bg-tint-strong'
                }`}
              >
                {isFollowedPodcast ? (
                  <BookmarkCheck className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <BookmarkPlus className="h-4 w-4 text-accent" aria-hidden="true" />
                )}
                <span>{isFollowedPodcast ? 'Following RSS' : '+ Follow Podcast'}</span>
              </button>
            ) : null}
          </div>

          {deviceExportNotice ? (
            <div className="flex items-center gap-2 rounded-xl border border-accent/40 bg-tint px-3 py-2 text-xs text-accent">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{deviceExportNotice}</span>
            </div>
          ) : null}

          {/* Live Download Progress */}
          {downloadProgress ? (
            <div className="space-y-1.5 rounded-xl border border-line bg-canvas p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 font-medium text-text-primary">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" aria-hidden="true" />
                  <span className="truncate">
                    Saving {downloadProgress.completedCount + 1 > downloadProgress.totalCount
                      ? downloadProgress.totalCount
                      : downloadProgress.completedCount + 1}{' '}
                    of {downloadProgress.totalCount}: {downloadProgress.currentTitle}
                  </span>
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-tint">
                <div
                  className="h-full bg-accent transition-all"
                  style={{
                    width: `${
                      downloadProgress.totalCount > 0
                        ? Math.max(
                            6,
                            Math.round(
                              (downloadProgress.completedCount / downloadProgress.totalCount) * 100,
                            ),
                          )
                        : 10
                    }%`,
                  }}
                />
              </div>
            </div>
          ) : null}

          {downloadError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-warn-border bg-warn-bg p-3 text-xs text-warn-text"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warn-icon" aria-hidden="true" />
              <span>{downloadError}</span>
            </div>
          ) : null}

          {/* Chapter / Episode List */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
              {loadedItem.mode === 'audiobooks' ? 'Chapters' : 'Episodes'}
            </h3>

            {loadingChapters ? (
              <div className="flex items-center gap-2.5 rounded-xl border border-line bg-canvas p-4 text-xs text-text-secondary">
                <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
                <span>
                  Fetching {loadedItem.mode === 'audiobooks' ? 'chapter tracks' : 'podcast RSS feed'}…
                </span>
              </div>
            ) : loadError ? (
              <div className="rounded-xl border border-warn-border bg-warn-bg p-3.5 text-xs text-warn-text">
                {loadError}
              </div>
            ) : loadedItem.chapters.length === 0 ? (
              <p className="rounded-xl border border-line bg-canvas p-4 text-xs text-text-secondary">
                No playable HTTPS streams were found for this item.
              </p>
            ) : (
              <div className="max-h-64 divide-y divide-line overflow-y-auto rounded-xl border border-line bg-canvas">
                {loadedItem.chapters.map((ch, idx) => (
                  <div
                    key={`${ch.chapterNumber}-${ch.title}`}
                    className="flex items-center justify-between gap-2 px-3 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => void handleStreamChapter(idx)}
                      className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left transition-colors hover:text-accent"
                    >
                      <span className="w-6 shrink-0 text-center text-xs tabular-nums text-text-secondary">
                        {ch.chapterNumber}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-text-primary">{ch.title}</p>
                        <p className="truncate text-[11px] text-text-secondary">
                          {ch.narrator ? `Read by ${ch.narrator} · ` : ''}
                          {ch.durationSec > 0 ? formatDurationHuman(ch.durationSec) : 'Stream ready'}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleStreamChapter(idx)}
                      aria-label={`Stream ${ch.title}`}
                      className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-text-secondary hover:bg-tint hover:text-accent"
                    >
                      <Play className="h-4 w-4" aria-hidden="true" />
                    </button>

                    {loadedItem.mode === 'podcasts' ? (
                      <button
                        type="button"
                        disabled={Boolean(downloadingKey) || savingToDownloadsIdx !== null}
                        onClick={() => void handleDownloadOffline([idx])}
                        aria-label={`Download ${ch.title}`}
                        className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-text-secondary hover:bg-tint hover:text-accent disabled:opacity-40"
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : null}

                    <button
                      type="button"
                      disabled={Boolean(downloadingKey) || savingToDownloadsIdx !== null}
                      onClick={() => void handleSaveChapterToDownloads(idx)}
                      aria-label={`Save ${ch.title} to Downloads`}
                      title="Save MP3 + Cover to Downloads"
                      className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-text-secondary hover:bg-tint hover:text-accent disabled:opacity-40"
                    >
                      {savingToDownloadsIdx === idx ? (
                        <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
                      ) : (
                        <HardDriveDownload className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
