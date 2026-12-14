import {
  BookmarkCheck,
  BookmarkPlus,
  Clock,
  Gauge,
  Globe,
  Loader2,
  MonitorPlay,
  Podcast,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PodcastCatalogProvider } from '../../lib/discover/podcasts-catalog';
import type { DiscoverCatalogItem, VideoKnowledgeItem } from '../../lib/discover/types';
import { fetchMoreLikeThisVideos } from '../../lib/discover/youtube-api';
import { listWatchLater, toggleWatchLater } from '../../lib/storage/discover-db';

interface YouTubeEmbedModalProps {
  item: VideoKnowledgeItem | null;
  onClose: () => void;
  onSelectVideo?: (next: VideoKnowledgeItem) => void;
  onOpenPodcastMatch?: (podcast: DiscoverCatalogItem) => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2] as const;
const SLEEP_OPTIONS = [0, 15, 30, 60] as const;
const podcastSearchProvider = new PodcastCatalogProvider();

function formatCountdown(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function YouTubeEmbedModal({
  item,
  onClose,
  onSelectVideo,
  onOpenPodcastMatch,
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
      onOpenPodcastMatch={onOpenPodcastMatch}
    />
  );
}

function YouTubeModalBody({
  item,
  onClose,
  onSelectVideo,
  onOpenPodcastMatch,
}: {
  item: VideoKnowledgeItem;
  onClose: () => void;
  onSelectVideo?: (next: VideoKnowledgeItem) => void;
  onOpenPodcastMatch?: (podcast: DiscoverCatalogItem) => void;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number>(0);
  const [watchLaterSaved, setWatchLaterSaved] = useState<boolean>(false);

  const [moreLikeThis, setMoreLikeThis] = useState<VideoKnowledgeItem[]>([]);
  const [moreLoading, setMoreLoading] = useState<boolean>(true);

  const [findingPodcast, setFindingPodcast] = useState<boolean>(false);
  const [podcastMatches, setPodcastMatches] = useState<DiscoverCatalogItem[] | null>(null);
  const [podcastError, setPodcastError] = useState<string | null>(null);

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

  const cleanLookupTerm = useMemo(
    () =>
      item.channelTitle
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    [item.channelTitle],
  );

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
      const channelQuery = cleanLookupTerm || item.title.slice(0, 40);
      let results = await podcastSearchProvider.search({
        query: channelQuery,
        topic: 'trending',
        sort: 'popular',
      });
      if (results.length === 0) {
        const titleWords = item.title
          .replace(/[^\p{L}\p{N}\s]/gu, ' ')
          .split(/\s+/)
          .slice(0, 4)
          .join(' ');
        if (titleWords) {
          results = await podcastSearchProvider.search({
            query: titleWords,
            topic: 'trending',
            sort: 'popular',
          });
        }
      }
      setPodcastMatches(results.slice(0, 4));
    } catch (err) {
      setPodcastError(err instanceof Error ? err.message : 'Unable to search official podcasts.');
    } finally {
      setFindingPodcast(false);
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
              {item.publishedAt ? ` · ${item.publishedAt}` : ''} · Streams online only inside
              official YouTube player
            </p>
            {item.descriptionSnippet ? (
              <p className="line-clamp-3 text-xs leading-relaxed text-text-secondary">
                {item.descriptionSnippet}
              </p>
            ) : null}
          </div>

          {/* Player Controls: Watch Later, Speed (1x-2x), Sleep Timer, Official Podcast Lookup */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-canvas p-3">
            <button
              type="button"
              onClick={() => void handleToggleWatchLater()}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition md:min-h-8 ${
                watchLaterSaved
                  ? 'border-accent/50 bg-tint text-accent'
                  : 'border-line bg-surface text-text-primary hover:bg-tint-strong'
              }`}
            >
              {watchLaterSaved ? (
                <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <BookmarkPlus className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              )}
              <span>{watchLaterSaved ? 'In Watch Later' : 'Watch Later'}</span>
            </button>

            <button
              type="button"
              disabled={findingPodcast}
              onClick={() => void handleFindOfficialPodcast()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-xs font-semibold text-text-primary transition hover:bg-tint-strong disabled:opacity-50 md:min-h-8"
            >
              {findingPodcast ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" aria-hidden="true" />
              ) : (
                <Podcast className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              )}
              <span>Find Official Podcast MP3</span>
            </button>

            <div className="flex flex-wrap items-center gap-1">
              <span className="inline-flex items-center gap-1 px-1.5 text-[11px] font-medium text-text-secondary">
                <Gauge className="h-3 w-3" aria-hidden="true" />
                Speed
              </span>
              {SPEED_OPTIONS.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  aria-pressed={playbackRate === rate}
                  onClick={() => handleSelectSpeed(rate)}
                  className={`min-h-11 rounded-full px-2.5 text-[11px] font-semibold transition md:min-h-7 ${
                    playbackRate === rate
                      ? 'bg-accent text-on-accent'
                      : 'border border-line bg-surface text-text-secondary hover:bg-tint-strong hover:text-text-primary'
                  }`}
                >
                  {rate}x
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <span className="inline-flex items-center gap-1 px-1.5 text-[11px] font-medium text-text-secondary">
                <Clock className="h-3 w-3" aria-hidden="true" />
                Sleep
              </span>
              {SLEEP_OPTIONS.map((mins) => {
                const isActive =
                  mins === 0 ? sleepRemainingSec === 0 : sleepRemainingSec > 0 && Math.ceil(sleepRemainingSec / 60) <= mins && Math.ceil(sleepRemainingSec / 60) > (mins === 15 ? 0 : mins === 30 ? 15 : 30);
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => handleSelectSleep(mins)}
                    className={`min-h-11 rounded-full px-2.5 text-[11px] font-semibold transition md:min-h-7 ${
                      isActive
                        ? 'bg-accent text-on-accent'
                        : 'border border-line bg-surface text-text-secondary hover:bg-tint-strong hover:text-text-primary'
                    }`}
                  >
                    {mins === 0 ? 'Off' : `${mins}m`}
                  </button>
                );
              })}
            </div>
          </div>

          {podcastError ? (
            <p className="rounded-xl border border-warn-border bg-warn-bg px-3 py-2 text-xs text-warn-text">
              {podcastError}
            </p>
          ) : null}

          {podcastMatches !== null ? (
            <div className="space-y-2 rounded-xl border border-line bg-canvas p-3">
              <p className="text-xs font-semibold text-text-primary">
                Official Podcast Matches
              </p>
              {podcastMatches.length === 0 ? (
                <p className="text-xs text-text-secondary">
                  No official Apple Podcasts RSS show matched &ldquo;{cleanLookupTerm}&rdquo;.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {podcastMatches.map((pod) => (
                    <button
                      key={pod.id}
                      type="button"
                      onClick={() => {
                        onOpenPodcastMatch?.(pod);
                      }}
                      className="flex min-h-11 items-center gap-2.5 rounded-lg border border-line bg-surface p-2 text-left transition hover:bg-tint-strong"
                    >
                      {pod.coverUrl ? (
                        <img
                          src={pod.coverUrl}
                          alt={pod.title}
                          className="h-10 w-10 shrink-0 rounded-md object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-tint text-accent">
                          <Podcast className="h-4 w-4" aria-hidden="true" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-text-primary">
                          {pod.title}
                        </p>
                        <p className="truncate text-[11px] text-text-secondary">{pod.author}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {/* Endless "More Like This" Recommendation Shelf */}
          <div className="space-y-2 border-t border-line pt-3">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                More Like This (Endless Discovery)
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
