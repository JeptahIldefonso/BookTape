import {
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  Clock,
  Download,
  Globe,
  Loader2,
  MonitorPlay,
  Podcast,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  downloadDiscoverItemOffline,
  type DiscoverDownloadProgress,
} from '../../lib/discover/discover-download';
import {
  buildCatalogItemFromOfficialMatch,
  isExpiredEnclosureStatusError,
  lookupOfficialAudio,
  resolveFreshOfficialMatch,
} from '../../lib/discover/official-audio-lookup';
import type {
  DiscoverCatalogItem,
  OfficialAudioLookupResult,
  VideoKnowledgeItem,
} from '../../lib/discover/types';
import { fetchMoreLikeThisVideos } from '../../lib/discover/youtube-api';
import { exportTrackAndCoverToDownloads } from '../../lib/export/device-export';
import { listWatchLater, toggleWatchLater } from '../../lib/storage/discover-db';
import { readOpfsFile } from '../../lib/storage/opfs-client';
import { isLocalMediaSource, type LibraryItem } from '../../types/media';

interface YouTubeEmbedModalProps {
  item: VideoKnowledgeItem | null;
  onClose: () => void;
  onSelectVideo?: (next: VideoKnowledgeItem) => void;
  onOpenPodcastMatch?: (podcast: DiscoverCatalogItem) => void;
  onOpenSavedBook?: (itemId: string) => void;
  onMatchStateChanged?: () => void;
  lookupRunner?: typeof lookupOfficialAudio;
  offlineDownloader?: typeof downloadDiscoverItemOffline;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2] as const;
const SLEEP_OPTIONS = [0, 15, 30, 60] as const;

function formatCountdown(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function YouTubeEmbedModal({
  item,
  onClose,
  onSelectVideo,
  onOpenSavedBook,
  onMatchStateChanged,
  lookupRunner = lookupOfficialAudio,
  offlineDownloader = downloadDiscoverItemOffline,
}: YouTubeEmbedModalProps) {
  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  return (
    <YouTubeModalBody
      key={item.videoId}
      item={item}
      onClose={onClose}
      onSelectVideo={onSelectVideo}
      onOpenSavedBook={onOpenSavedBook}
      onMatchStateChanged={onMatchStateChanged}
      lookupRunner={lookupRunner}
      offlineDownloader={offlineDownloader}
    />
  );
}

function YouTubeModalBody({
  item,
  onClose,
  onSelectVideo,
  onOpenSavedBook,
  onMatchStateChanged,
  lookupRunner,
  offlineDownloader,
}: {
  item: VideoKnowledgeItem;
  onClose: () => void;
  onSelectVideo?: (next: VideoKnowledgeItem) => void;
  onOpenSavedBook?: (itemId: string) => void;
  onMatchStateChanged?: () => void;
  lookupRunner: typeof lookupOfficialAudio;
  offlineDownloader: typeof downloadDiscoverItemOffline;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number>(0);
  const [watchLaterSaved, setWatchLaterSaved] = useState<boolean>(false);

  const [moreLikeThis, setMoreLikeThis] = useState<VideoKnowledgeItem[]>([]);
  const [moreLoading, setMoreLoading] = useState<boolean>(true);

  const [findingPodcast, setFindingPodcast] = useState<boolean>(false);
  const [lookupResult, setLookupResult] = useState<OfficialAudioLookupResult | null>(null);
  const [podcastError, setPodcastError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<DiscoverDownloadProgress | null>(null);
  const [savedAudioItem, setSavedAudioItem] = useState<LibraryItem | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);

  const postYtCommand = useCallback((func: string, args: unknown[] = []) => {
    const target = iframeRef.current?.contentWindow;
    if (!target) return;
    target.postMessage(
      JSON.stringify({ event: 'command', func, args }),
      '*',
    );
  }, []);

  useEffect(() => {
    let active = true;
    void listWatchLater()
      .then((items) => {
        if (active) {
          setWatchLaterSaved(items.some((v) => v.videoId === item.videoId));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [item.videoId]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchMoreLikeThisVideos(item, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setMoreLikeThis(res.items.slice(0, 8));
          setMoreLoading(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setMoreLikeThis([]);
          setMoreLoading(false);
        }
      });
    return () => controller.abort();
  }, [item]);

  useEffect(() => {
    if (sleepRemainingSec <= 0) return;
    const timer = window.setInterval(() => {
      setSleepRemainingSec((prev) => {
        if (prev <= 1) {
          postYtCommand('pauseVideo', []);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [postYtCommand, sleepRemainingSec]);

  useEffect(() => {
    return () => downloadAbortRef.current?.abort();
  }, []);

  function handleSelectSpeed(rate: number) {
    setPlaybackRate(rate);
    postYtCommand('setPlaybackRate', [rate]);
  }

  function handleSelectSleep(minutes: number) {
    setSleepRemainingSec(minutes * 60);
  }

  async function handleToggleWatchLater() {
    const nowSaved = await toggleWatchLater(item);
    setWatchLaterSaved(nowSaved);
  }

  async function handleFindOfficialPodcast() {
    if (findingPodcast) return;
    setFindingPodcast(true);
    setPodcastError(null);
    try {
      const res = await lookupRunner(item);
      setLookupResult(res);
      if (res.match) {
        onMatchStateChanged?.();
      }
    } catch (err) {
      setPodcastError(err instanceof Error ? err.message : 'Unable to check official audio feeds.');
    } finally {
      setFindingPodcast(false);
    }
  }

  async function handleDownloadMatchedAudio() {
    if (!lookupResult?.match || downloading) return;
    const controller = new AbortController();
    downloadAbortRef.current = controller;
    setDownloading(true);
    setPodcastError(null);
    let activeResult = lookupResult;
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
        if (!refreshed.match) throw firstErr;
        activeResult = refreshed;
        setLookupResult(refreshed);
        saved = await offlineDownloader(buildCatalogItemFromOfficialMatch(refreshed), {
          signal: controller.signal,
          onProgress: (p) => setDownloadProgress(p),
        });
      }
      setSavedAudioItem(saved.item);
      onMatchStateChanged?.();
      const ch = saved.chapters[0];
      if (ch && isLocalMediaSource(ch.source)) {
        try {
          const audioBlob = await readOpfsFile(ch.source.path, ch.mimeType || 'audio/mpeg');
          if (audioBlob.size > 0) {
            let coverBlob: Blob | null = null;
            if (saved.item.coverSource && isLocalMediaSource(saved.item.coverSource)) {
              coverBlob = await readOpfsFile(
                saved.item.coverSource.path,
                saved.item.coverMimeType || 'image/jpeg',
              ).catch(() => null);
            }
            await exportTrackAndCoverToDownloads({
              item: saved.item,
              chapter: ch,
              audioBlob,
              coverBlob,
            });
          }
        } catch {
          // Offline Library save stays intact even if optional device export fails
        }
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setPodcastError(err instanceof Error ? err.message : 'Download failed.');
      }
    } finally {
      downloadAbortRef.current = null;
      setDownloading(false);
      setDownloadProgress(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-overlay p-0 md:items-center md:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-line bg-surface pb-[env(safe-area-inset-bottom)] md:rounded-2xl md:pb-0">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-tint px-2.5 py-1 text-[11px] font-semibold text-accent">
              <MonitorPlay className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Official YouTube Player</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
              <Globe className="h-3 w-3" aria-hidden="true" />
              <span>Online Only</span>
            </span>
            {sleepRemainingSec > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-1 text-[10px] font-semibold tabular-nums text-accent">
                <Clock className="h-3 w-3" aria-hidden="true" />
                <span>Sleep {formatCountdown(sleepRemainingSec)}</span>
              </span>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close video player"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          <div className="aspect-video w-full overflow-hidden rounded-xl border border-line bg-black">
            <iframe
              ref={iframeRef}
              onLoad={() => {
                if (playbackRate !== 1) {
                  postYtCommand('setPlaybackRate', [playbackRate]);
                }
              }}
              src={item.embedUrl}
              title={item.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              className="h-full w-full border-0"
            />
          </div>

          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-text-primary sm:text-lg">{item.title}</h2>
            <p className="text-xs text-text-secondary">
              <span className="font-medium text-text-primary">{item.channelTitle}</span>
              {item.publishedAt ? ` · ${item.publishedAt}` : ''}
            </p>
            {item.descriptionSnippet ? (
              <p className="line-clamp-2 text-xs leading-relaxed text-text-secondary">
                {item.descriptionSnippet}
              </p>
            ) : null}
          </div>

          {/* Compact YouTube-Style Inline Control Bar (>= 40px touch targets) */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleToggleWatchLater()}
              aria-pressed={watchLaterSaved}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                watchLaterSaved
                  ? 'border-accent/50 bg-tint text-accent'
                  : 'border-line bg-canvas text-text-primary hover:bg-tint-strong'
              }`}
            >
              {watchLaterSaved ? (
                <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <BookmarkPlus className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              )}
              <span>{watchLaterSaved ? 'Saved' : 'Watch Later'}</span>
            </button>

            <button
              type="button"
              disabled={findingPodcast}
              onClick={() => void handleFindOfficialPodcast()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-line bg-canvas px-3 text-xs font-semibold text-text-primary transition hover:bg-tint-strong disabled:opacity-50"
            >
              {findingPodcast ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" aria-hidden="true" />
              ) : (
                <Podcast className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              )}
              <span>Find Official MP3</span>
            </button>

            <select
              aria-label="Playback speed"
              value={String(playbackRate)}
              onChange={(e) => handleSelectSpeed(Number.parseFloat(e.target.value))}
              className="min-h-10 rounded-full border border-line bg-canvas px-3 text-xs font-semibold text-text-primary focus:border-accent focus:outline-none"
            >
              {SPEED_OPTIONS.map((rate) => (
                <option key={rate} value={String(rate)}>
                  {rate}x
                </option>
              ))}
            </select>

            <select
              aria-label="Sleep timer"
              value={
                sleepRemainingSec === 0
                  ? '0'
                  : String(SLEEP_OPTIONS.find((m) => m > 0 && Math.ceil(sleepRemainingSec / 60) <= m) ?? 60)
              }
              onChange={(e) => handleSelectSleep(Number.parseInt(e.target.value, 10) || 0)}
              className="min-h-10 rounded-full border border-line bg-canvas px-3 text-xs font-semibold text-text-primary focus:border-accent focus:outline-none"
            >
              {SLEEP_OPTIONS.map((mins) => (
                <option key={mins} value={String(mins)}>
                  {mins === 0 ? 'Sleep: Off' : `Sleep: ${mins}m`}
                </option>
              ))}
            </select>
          </div>

          {podcastError ? (
            <p className="rounded-xl border border-warn-border bg-warn-bg px-3 py-2 text-xs text-warn-text">
              {podcastError}
            </p>
          ) : null}

          {lookupResult ? (
            <div className="space-y-2.5 rounded-xl border border-line bg-canvas p-3">
              {lookupResult.match ? (
                <>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[11px] font-semibold text-emerald-500">
                      Official audio · {Math.round(lookupResult.match.confidence * 100)}%
                    </p>
                    <p className="truncate text-xs font-semibold text-text-primary">
                      {lookupResult.match.episodeTitle}
                    </p>
                    <p className="truncate text-[11px] text-text-secondary">
                      {lookupResult.match.showTitle}
                    </p>
                  </div>

                  {downloading ? (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-text-secondary">
                        Downloading {downloadProgress?.currentTitle ?? lookupResult.match.episodeTitle}…
                      </span>
                      <button
                        type="button"
                        onClick={() => downloadAbortRef.current?.abort()}
                        className="rounded-full border border-warn-border bg-warn-bg px-3 py-1 font-semibold text-warn-text"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : savedAudioItem ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSavedBook?.(savedAudioItem.id);
                      }}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-emerald-500/50 bg-emerald-500/15 px-4 text-xs font-semibold text-emerald-500"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>Offline Ready · Open in Library</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleDownloadMatchedAudio()}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Download Audio</span>
                    </button>
                  )}
                </>
              ) : (
                <div className="flex items-center gap-2 text-xs text-text-secondary">
                  <Globe className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                  <span>Online Only — no official audio feed found.</span>
                </div>
              )}
            </div>
          ) : null}

          {/* Related Recommendations */}
          <div className="space-y-2 border-t border-line pt-3">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                More Like This
              </h3>
            </div>

            {moreLoading ? (
              <div className="flex items-center gap-2 text-xs text-text-secondary">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" aria-hidden="true" />
                <span>Finding related audio-friendly essays…</span>
              </div>
            ) : moreLikeThis.length === 0 ? (
              <p className="text-xs text-text-secondary">
                No additional recommendations available right now.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {moreLikeThis.map((nextVid) => (
                  <button
                    key={nextVid.videoId}
                    type="button"
                    onClick={() => onSelectVideo?.(nextVid)}
                    className="flex min-h-11 items-center gap-2.5 rounded-xl border border-line bg-canvas p-2 text-left transition hover:bg-tint-strong"
                  >
                    <img
                      src={nextVid.thumbnailUrl}
                      alt={nextVid.title}
                      loading="lazy"
                      className="h-14 w-24 shrink-0 rounded-md object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-xs font-semibold text-text-primary">
                        {nextVid.title}
                      </p>
                      <p className="truncate text-[11px] text-text-secondary">
                        {nextVid.channelTitle}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
