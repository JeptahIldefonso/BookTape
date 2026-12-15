import {
  AlertCircle,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  Headphones,
  Loader2,
  Play,
  ThumbsDown,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  downloadDiscoverItemOffline,
  type DiscoverDownloadProgress,
} from '../../lib/discover/discover-download';
import {
  buildCatalogItemFromOfficialMatch,
  isExpiredEnclosureStatusError,
  lookupOfficialAudio,
  markOfficialAudioNotAMatch,
  resolveFreshOfficialMatch,
} from '../../lib/discover/official-audio-lookup';
import type {
  OfficialAudioLookupResult,
  VideoKnowledgeItem,
} from '../../lib/discover/types';
import { buildOfficialYouTubeEmbedUrl } from '../../lib/discover/video-knowledge-catalog';
import { recordVideoAffinity } from '../../lib/discover/video-knowledge-ranker';
import { exportTrackAndCoverToDownloads } from '../../lib/export/device-export';
import { formatDurationHuman } from '../../lib/library/filters';
import { listWatchLater, toggleWatchLater } from '../../lib/storage/discover-db';
import { readOpfsFile } from '../../lib/storage/opfs-client';
import { isLocalMediaSource, type LibraryItem } from '../../types/media';

export interface LookupTarget {
  videoId: string;
  item?: VideoKnowledgeItem;
}

interface OfficialAudioLookupModalProps {
  target: LookupTarget | null;
  savedItem: LibraryItem | null;
  onClose: () => void;
  onOpenSavedBook: (itemId: string) => void;
  onPlayOnline: (video: VideoKnowledgeItem) => void;
  onMatchStateChanged?: () => void;
  lookupRunner?: typeof lookupOfficialAudio;
  offlineDownloader?: typeof downloadDiscoverItemOffline;
}

export function OfficialAudioLookupModal({
  target,
  savedItem,
  onClose,
  onOpenSavedBook,
  onPlayOnline,
  onMatchStateChanged,
  lookupRunner = lookupOfficialAudio,
  offlineDownloader = downloadDiscoverItemOffline,
}: OfficialAudioLookupModalProps) {
  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, target]);

  if (!target) return null;

  return (
    <LookupModalBody
      key={target.videoId}
      target={target}
      savedItem={savedItem}
      onClose={onClose}
      onOpenSavedBook={onOpenSavedBook}
      onPlayOnline={onPlayOnline}
      onMatchStateChanged={onMatchStateChanged}
      lookupRunner={lookupRunner}
      offlineDownloader={offlineDownloader}
    />
  );
}

function LookupModalBody({
  target,
  savedItem,
  onClose,
  onOpenSavedBook,
  onPlayOnline,
  onMatchStateChanged,
  lookupRunner,
  offlineDownloader,
}: {
  target: LookupTarget;
  savedItem: LibraryItem | null;
  onClose: () => void;
  onOpenSavedBook: (itemId: string) => void;
  onPlayOnline: (video: VideoKnowledgeItem) => void;
  onMatchStateChanged?: () => void;
  lookupRunner: typeof lookupOfficialAudio;
  offlineDownloader: typeof downloadDiscoverItemOffline;
}) {
  const [result, setResult] = useState<OfficialAudioLookupResult | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshNonce, setRefreshNonce] = useState<number>(0);

  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<DiscoverDownloadProgress | null>(null);
  const [completedItem, setCompletedItem] = useState<LibraryItem | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [watchLaterSaved, setWatchLaterSaved] = useState(Boolean(target.item?.watchLater));
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    void listWatchLater()
      .then((list) => {
        if (!active) return;
        setWatchLaterSaved(list.some((v) => v.videoId === target.videoId));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [target.videoId]);

  useEffect(() => {
    const controller = new AbortController();
    void lookupRunner(target.item ?? target.videoId, {
      forceRefresh: refreshNonce > 0,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setResult(res);
          setLoading(false);
          setLookupError(null);
          if (res.match) {
            onMatchStateChanged?.();
          }
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLoading(false);
          setLookupError(
            err instanceof Error ? err.message : 'Unable to look up official audio feeds.',
          );
        }
      });

    return () => controller.abort();
  }, [lookupRunner, onMatchStateChanged, refreshNonce, target]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const activeSaved = completedItem ?? savedItem;

  async function handleDownloadOffline() {
    if (!result?.match || downloading) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setDownloading(true);
    setDownloadError(null);
    setExportNotice(null);

    let activeResult = result;
    const initialCatalog = buildCatalogItemFromOfficialMatch(activeResult);
    setDownloadProgress({
      completedCount: 0,
      totalCount: 1,
      currentTitle: initialCatalog.title,
      bytesLoaded: 0,
      totalBytes: 0,
    });

    try {
      let saved: Awaited<ReturnType<typeof downloadDiscoverItemOffline>>;
      try {
        saved = await offlineDownloader(initialCatalog, {
          signal: controller.signal,
          onProgress: (p) => setDownloadProgress(p),
        });
      } catch (firstErr) {
        if (!isExpiredEnclosureStatusError(firstErr) || controller.signal.aborted) {
          throw firstErr;
        }
        const refreshed = await resolveFreshOfficialMatch(activeResult, {
          signal: controller.signal,
        });
        if (!refreshed.match) {
          throw firstErr;
        }
        activeResult = refreshed;
        setResult(refreshed);
        const retryCatalog = buildCatalogItemFromOfficialMatch(refreshed);
        saved = await offlineDownloader(retryCatalog, {
          signal: controller.signal,
          onProgress: (p) => setDownloadProgress(p),
        });
      }

      setCompletedItem(saved.item);
      onMatchStateChanged?.();
      void recordVideoAffinity({
        topics: target.item?.topics,
        channelId: target.item?.channelId,
        offlineDownloaded: true,
      });

      const savedChapter = saved.chapters[0];
      if (savedChapter && isLocalMediaSource(savedChapter.source)) {
        try {
          const audioBlob = await readOpfsFile(
            savedChapter.source.path,
            savedChapter.mimeType || 'audio/mpeg',
          );
          if (audioBlob.size > 0) {
            let coverBlob: Blob | null = null;
            if (saved.item.coverSource && isLocalMediaSource(saved.item.coverSource)) {
              coverBlob = await readOpfsFile(
                saved.item.coverSource.path,
                saved.item.coverMimeType || 'image/jpeg',
              ).catch(() => null);
            }
            const exported = await exportTrackAndCoverToDownloads({
              item: saved.item,
              chapter: savedChapter,
              audioBlob,
              coverBlob,
            });
            setExportNotice(
              `Saved offline & exported${exported.savedCover ? ' + cover' : ''} to ${exported.audioLocation}.`,
            );
          }
        } catch {
          // Offline Library save succeeded; ignore optional device export errors (e.g. cancelled share or non-OPFS test env)
        }
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setDownloadError(
          err instanceof Error
            ? err.message
            : 'Offline download failed. Partial files cleaned.',
        );
      }
    } finally {
      abortRef.current = null;
      setDownloading(false);
      setDownloadProgress(null);
    }
  }

  async function handleToggleWatchLater() {
    if (!result) return;
    const videoToSave: VideoKnowledgeItem = target.item ?? {
      id: `yt-vid-${result.video.videoId}`,
      videoId: result.video.videoId,
      title: result.video.title,
      channelId: '',
      channelTitle: result.video.channelTitle,
      descriptionSnippet: '',
      publishedAt: '',
      durationSec: result.video.durationSec,
      thumbnailUrl:
        result.video.thumbnailUrl ||
        `https://i.ytimg.com/vi/${result.video.videoId}/hqdefault.jpg`,
      embedUrl: buildOfficialYouTubeEmbedUrl(result.video.videoId),
      embeddable: true,
      topics: ['philosophy_mindset'],
      audioFriendlyScore: 70,
      shelves: [],
      source: 'rss',
      onlineOnly: !result.match,
    };
    const nowSaved = await toggleWatchLater(videoToSave);
    setWatchLaterSaved(nowSaved);
    onMatchStateChanged?.();
  }

  async function handleNotAMatch() {
    if (!result) return;
    const rejected = await markOfficialAudioNotAMatch(result);
    setResult(rejected);
    onMatchStateChanged?.();
  }

  function handleSwitchToOnlineModal() {
    if (!result) return;
    const itemToPlay: VideoKnowledgeItem = target.item ?? {
      id: `yt-vid-${result.video.videoId}`,
      videoId: result.video.videoId,
      title: result.video.title,
      channelId: '',
      channelTitle: result.video.channelTitle,
      descriptionSnippet: '',
      publishedAt: '',
      durationSec: result.video.durationSec,
      thumbnailUrl:
        result.video.thumbnailUrl ||
        `https://i.ytimg.com/vi/${result.video.videoId}/hqdefault.jpg`,
      embedUrl: buildOfficialYouTubeEmbedUrl(result.video.videoId),
      embeddable: true,
      topics: ['philosophy_mindset'],
      audioFriendlyScore: 70,
      shelves: [],
      source: 'rss',
      onlineOnly: true,
    };
    onClose();
    onPlayOnline(itemToPlay);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Official Audio Lookup"
      className="fixed inset-0 z-50 flex items-end justify-center bg-overlay p-0 md:items-center md:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-line bg-surface pb-[env(safe-area-inset-bottom)] md:rounded-2xl md:pb-0">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-tint px-2.5 py-1 text-[11px] font-semibold text-accent">
              <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Official Audio Lookup</span>
            </span>

            {result?.match ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-500">
                🎧 Official audio · {Math.round(result.match.confidence * 100)}%
              </span>
            ) : result ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2.5 py-1 text-[11px] font-semibold text-amber-400">
                <Globe className="h-3 w-3" aria-hidden="true" />
                <span>Online Only</span>
              </span>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Official Audio Lookup"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {loading ? (
            <div className="flex items-center gap-3 rounded-xl border border-line bg-canvas p-5 text-xs text-text-secondary">
              <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
              <span>Checking iTunes &amp; Archive.org for official audio…</span>
            </div>
          ) : lookupError ? (
            <div className="space-y-3 rounded-xl border border-warn-border bg-warn-bg p-4 text-xs text-warn-text">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warn-icon" aria-hidden="true" />
                <span>{lookupError}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  setLookupError(null);
                  setRefreshNonce((n) => n + 1);
                }}
                className="min-h-11 rounded-full border border-warn-border px-4 font-semibold text-warn-text md:min-h-8"
              >
                Retry Lookup
              </button>
            </div>
          ) : result?.match ? (
            <div className="space-y-4">
              {/* Matched Show Header */}
              <div className="flex gap-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5">
                {result.match.coverUrl ? (
                  <img
                    src={result.match.coverUrl}
                    alt={result.match.showTitle}
                    className="h-20 w-20 shrink-0 rounded-lg object-cover shadow"
                  />
                ) : null}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-500">
                    Official audio found: {result.match.showTitle}
                  </p>
                  <h3 className="line-clamp-2 text-sm font-bold text-text-primary sm:text-base">
                    {result.match.episodeTitle}
                  </h3>
                  <p className="text-xs text-text-secondary">
                    {result.video.channelTitle}
                    {result.match.durationSec
                      ? ` · ${formatDurationHuman(result.match.durationSec)}`
                      : ''}
                  </p>
                  <p className="text-[11px] font-medium text-accent">{result.match.attribution}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {downloading ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="inline-flex min-h-10 items-center gap-2 rounded-full border border-warn-border bg-warn-bg px-4 text-xs font-semibold text-warn-text"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    <span>Cancel</span>
                  </button>
                ) : activeSaved ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSavedBook(activeSaved.id);
                    }}
                    className="inline-flex min-h-10 items-center gap-2 rounded-full border border-emerald-500/50 bg-emerald-500/15 px-4 text-xs font-semibold text-emerald-500 transition hover:bg-emerald-500/25"
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>Offline Ready · Open in Library</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleDownloadOffline()}
                    className="inline-flex min-h-10 items-center gap-2 rounded-full bg-accent px-5 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>Download Audio</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleSwitchToOnlineModal}
                  className="inline-flex min-h-10 items-center gap-2 rounded-full border border-line bg-canvas px-4 text-xs font-medium text-text-secondary transition hover:bg-tint-strong hover:text-text-primary"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  <span>Play Video</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleToggleWatchLater()}
                  aria-pressed={watchLaterSaved}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${
                    watchLaterSaved
                      ? 'border-accent/50 bg-tint text-accent'
                      : 'border-line bg-canvas text-text-secondary hover:bg-tint-strong hover:text-text-primary'
                  }`}
                >
                  {watchLaterSaved ? (
                    <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{watchLaterSaved ? 'Saved' : 'Watch Later'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleNotAMatch()}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-line bg-canvas px-3 text-xs font-medium text-text-secondary transition hover:bg-warn-bg hover:text-warn-text"
                >
                  <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Not a match</span>
                </button>
              </div>

              {downloadProgress ? (
                <div className="space-y-1.5 rounded-xl border border-line bg-canvas p-3 text-xs">
                  <div className="flex items-center gap-2 font-medium text-text-primary">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" aria-hidden="true" />
                    <span className="truncate">Saving {downloadProgress.currentTitle} offline…</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-tint">
                    <div
                      className="h-full bg-accent transition-all"
                      style={{
                        width: `${
                          downloadProgress.totalBytes > 0
                            ? Math.max(
                                8,
                                Math.round(
                                  (downloadProgress.bytesLoaded / downloadProgress.totalBytes) *
                                    100,
                                ),
                              )
                            : 35
                        }%`,
                      }}
                    />
                  </div>
                </div>
              ) : null}

              {exportNotice ? (
                <div className="flex items-center gap-2 rounded-xl border border-accent/40 bg-tint px-3 py-2 text-xs text-accent">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{exportNotice}</span>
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
            </div>
          ) : result ? (
            <div className="space-y-4">
              {/* Online Only Official YouTube Embed (16:9) */}
              <div className="aspect-video w-full overflow-hidden rounded-xl border border-line bg-black">
                <iframe
                  src={result.video.embedUrl}
                  title={result.video.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="h-full w-full border-0"
                />
              </div>

              <div className="space-y-1">
                <h3 className="text-sm font-bold text-text-primary sm:text-base">
                  {result.video.title}
                </h3>
                <p className="text-xs text-text-secondary">
                  {result.video.channelTitle} · Online Only — no official audio feed found.
                </p>
              </div>

              {/* External Official Platform Deep Links */}
              <div className="space-y-2 rounded-xl border border-line bg-canvas p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                  Open in Official Streaming Apps
                </p>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={result.deepLinks.youtubePremium}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-xs font-semibold text-text-primary hover:bg-tint-strong md:min-h-8"
                  >
                    <span>YouTube / Premium</span>
                    <ExternalLink className="h-3 w-3 text-accent" aria-hidden="true" />
                  </a>
                  <a
                    href={result.deepLinks.youtubeMusic}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-xs font-semibold text-text-primary hover:bg-tint-strong md:min-h-8"
                  >
                    <span>YouTube Music</span>
                    <ExternalLink className="h-3 w-3 text-accent" aria-hidden="true" />
                  </a>
                  {result.deepLinks.applePodcasts ? (
                    <a
                      href={result.deepLinks.applePodcasts}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-xs font-semibold text-text-primary hover:bg-tint-strong md:min-h-8"
                    >
                      <span>Apple Podcasts</span>
                      <ExternalLink className="h-3 w-3 text-accent" aria-hidden="true" />
                    </a>
                  ) : null}
                  {result.deepLinks.spotify ? (
                    <a
                      href={result.deepLinks.spotify}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-xs font-semibold text-text-primary hover:bg-tint-strong md:min-h-8"
                    >
                      <span>Spotify</span>
                      <ExternalLink className="h-3 w-3 text-accent" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
