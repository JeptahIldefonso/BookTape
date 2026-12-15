import {
  ChevronDown,
  ListMusic,
  Maximize2,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatTimestamp } from '../../lib/library/filters';
import type { SleepTimerMode } from '../../lib/player/sleep-timer';
import { usePlayerStore } from '../../stores/player-store';
import { BookCover } from '../library/BookCover';

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const SLEEP_OPTIONS: ReadonlyArray<{ id: SleepTimerMode; label: string }> = [
  { id: 'off', label: 'Off' },
  { id: '15m', label: '15m' },
  { id: '30m', label: '30m' },
  { id: '45m', label: '45m' },
  { id: '60m', label: '60m' },
  { id: 'end_of_chapter', label: 'End Ch.' },
];

function TransientMiniProgress() {
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const update = (cur: number, dur: number) => {
      if (!barRef.current) return;
      const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
      barRef.current.style.width = `${pct}%`;
    };
    const init = usePlayerStore.getState();
    update(init.currentTimeSec, init.durationSec);
    return usePlayerStore.subscribe((s) => update(s.currentTimeSec, s.durationSec));
  }, []);

  return (
    <div className="h-0.5 w-full bg-tint-strong">
      <div ref={barRef} className="h-full bg-accent" style={{ width: '0%' }} />
    </div>
  );
}

function TransientScrubber({ compact = false }: { compact?: boolean }) {
  const rangeRef = useRef<HTMLInputElement | null>(null);
  const elapsedRef = useRef<HTMLSpanElement | null>(null);
  const totalRef = useRef<HTMLSpanElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const sync = (cur: number, dur: number) => {
      if (elapsedRef.current && !draggingRef.current) {
        elapsedRef.current.textContent = formatTimestamp(cur);
      }
      if (totalRef.current) {
        totalRef.current.textContent = formatTimestamp(dur);
      }
      if (rangeRef.current && !draggingRef.current) {
        rangeRef.current.max = String(Math.max(1, Math.floor(dur)));
        rangeRef.current.value = String(Math.floor(cur));
      }
    };
    const init = usePlayerStore.getState();
    sync(init.currentTimeSec, init.durationSec);
    return usePlayerStore.subscribe((s) => sync(s.currentTimeSec, s.durationSec));
  }, []);

  return (
    <div className={`flex items-center gap-2 ${compact ? 'w-full max-w-md' : 'w-full'}`}>
      <span
        ref={elapsedRef}
        data-testid="player-elapsed-time"
        className="w-12 shrink-0 text-right text-[11px] tabular-nums text-text-secondary"
      >
        00:00
      </span>
      <input
        ref={rangeRef}
        type="range"
        min={0}
        max={1}
        defaultValue={0}
        aria-label="Seek audio position"
        onMouseDown={() => {
          draggingRef.current = true;
        }}
        onTouchStart={() => {
          draggingRef.current = true;
        }}
        onChange={(e) => {
          const val = Number(e.target.value);
          if (elapsedRef.current) elapsedRef.current.textContent = formatTimestamp(val);
          usePlayerStore.getState().actions?.seekTo(val);
        }}
        onMouseUp={() => {
          draggingRef.current = false;
        }}
        onTouchEnd={() => {
          draggingRef.current = false;
        }}
        className="h-1.5 flex-1 cursor-pointer accent-accent"
      />
      <span
        ref={totalRef}
        className="w-12 shrink-0 text-[11px] tabular-nums text-text-secondary"
      >
        00:00
      </span>
    </div>
  );
}

export function PlayerChrome() {
  const activeItem = usePlayerStore((s) => s.activeItem);
  const queue = usePlayerStore((s) => s.queue);
  const activeIndex = usePlayerStore((s) => s.activeChapterIndex);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const errorMessage = usePlayerStore((s) => s.errorMessage);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const autoNext = usePlayerStore((s) => s.autoNext);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const sleepMode = usePlayerStore((s) => s.sleepMode);
  const expanded = usePlayerStore((s) => s.expanded);
  const actions = usePlayerStore((s) => s.actions);
  const setExpanded = usePlayerStore((s) => s.setExpanded);
  const setAutoNext = usePlayerStore((s) => s.setAutoNext);
  const setSleepMode = usePlayerStore((s) => s.setSleepMode);
  const setPlaybackRateState = usePlayerStore((s) => s.setPlaybackRateState);
  const setVolumeState = usePlayerStore((s) => s.setVolumeState);
  const toggleMuteState = usePlayerStore((s) => s.toggleMuteState);

  const [showChapters, setShowChapters] = useState(false);
  const [miniDragY, setMiniDragY] = useState(0);
  const miniTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const sheetTouchStartYRef = useRef<number | null>(null);

  const chapter = queue[activeIndex];
  if (!activeItem || !chapter) return null;

  return (
    <>
      {!expanded ? (
        <>
          {/* Mobile Sticky Mini-Player (Swipe down or tap X to dismiss/stop) */}
          <div
            data-testid="mobile-mini-player"
            onTouchStart={(e) => {
              const t = e.touches[0];
              if (t) miniTouchStartRef.current = { x: t.clientX, y: t.clientY };
            }}
            onTouchMove={(e) => {
              const start = miniTouchStartRef.current;
              const t = e.touches[0];
              if (!start || !t) return;
              const dy = t.clientY - start.y;
              if (dy > 0) setMiniDragY(Math.min(72, dy));
            }}
            onTouchEnd={(e) => {
              const start = miniTouchStartRef.current;
              miniTouchStartRef.current = null;
              setMiniDragY(0);
              const t = e.changedTouches[0];
              if (!start || !t) return;
              const dy = t.clientY - start.y;
              const dx = Math.abs(t.clientX - start.x);
              if (dy >= 40 || (dx >= 72 && Math.abs(dy) < 30)) {
                actions?.stopAndClear();
              }
            }}
            style={miniDragY > 0 ? { transform: `translateY(${miniDragY}px)` } : undefined}
            className="fixed inset-x-2 bottom-[calc(4.15rem+env(safe-area-inset-bottom))] z-30 overflow-hidden rounded-xl border border-line bg-surface/95 shadow-lg transition-transform sm:inset-x-3 md:hidden"
          >
        <div className="flex items-center gap-1.5 px-2.5 py-1.5">
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <BookCover
              coverSource={activeItem.coverSource}
              coverMimeType={activeItem.coverMimeType}
              mediaCategory={activeItem.mediaCategory}
              title={activeItem.title}
              className="h-9 w-9 shrink-0 rounded-md"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-text-primary">{activeItem.title}</p>
              <p className="truncate text-[11px] text-text-secondary">{chapter.title}</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => actions?.seekBy(-15)}
            aria-label="Rewind 15 seconds"
            className="flex h-9 w-9 items-center justify-center rounded-full text-text-primary hover:bg-tint-strong"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => void actions?.togglePlayPause()}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-contrast text-on-contrast"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => actions?.stopAndClear()}
            aria-label="Close player"
            title="Close player"
            className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <TransientMiniProgress />
      </div>

      {/* Desktop Fixed Bottom 3-Column Transport Bar */}
      <footer
        aria-label="Playback bar"
        className="fixed inset-x-0 bottom-0 z-30 hidden h-20 grid-cols-[minmax(180px,30%)_1fr_minmax(220px,30%)] items-center gap-4 border-t border-line bg-bar px-4 md:grid"
      >
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="flex min-w-0 items-center gap-3 text-left"
        >
          <BookCover
            coverSource={activeItem.coverSource}
            coverMimeType={activeItem.coverMimeType}
            mediaCategory={activeItem.mediaCategory}
            title={activeItem.title}
            className="h-12 w-12 shrink-0 rounded-md"
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{activeItem.title}</p>
            <p className="truncate text-xs text-text-secondary">{chapter.title}</p>
          </div>
        </button>

        <div className="flex min-w-0 flex-col items-center gap-1">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const idx = SPEED_OPTIONS.indexOf(playbackRate);
                const nextRate = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length] ?? 1;
                setPlaybackRateState(nextRate);
              }}
              aria-label="Playback speed"
              className="h-8 rounded-full px-2.5 text-xs font-semibold tabular-nums text-text-secondary hover:bg-tint hover:text-text-primary"
            >
              {playbackRate}x
            </button>
            <button
              type="button"
              onClick={() => actions?.toggleShuffle()}
              aria-label="Toggle shuffle"
              aria-pressed={shuffle}
              title={shuffle ? 'Shuffle: On' : 'Shuffle: Off'}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                shuffle
                  ? 'bg-tint text-accent'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void actions?.prevChapter()}
              aria-label="Previous chapter"
              className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary hover:text-text-primary"
            >
              <SkipBack className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => actions?.seekBy(-15)}
              aria-label="Rewind 15 seconds"
              className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary hover:text-text-primary"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void actions?.togglePlayPause()}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-contrast text-on-contrast transition-transform hover:scale-105"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
              ) : (
                <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => actions?.seekBy(30)}
              aria-label="Forward 30 seconds"
              className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary hover:text-text-primary"
            >
              <RotateCw className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void actions?.nextChapter()}
              aria-label="Next chapter"
              className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary hover:text-text-primary"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <TransientScrubber compact />
        </div>

        <div className="flex items-center justify-end gap-2">
          {chapter.hasVideo ? (
            <button
              type="button"
              onClick={() => void actions?.requestPiP()}
              aria-label="Picture in Picture"
              title="Picture in Picture"
              className="flex h-8 w-8 items-center justify-center rounded-full text-text-secondary hover:bg-tint hover:text-text-primary"
            >
              <PictureInPicture2 className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => {
              const idx = SLEEP_OPTIONS.findIndex((o) => o.id === sleepMode);
              const next = SLEEP_OPTIONS[(idx + 1) % SLEEP_OPTIONS.length]?.id ?? 'off';
              setSleepMode(next);
            }}
            aria-label="Cycle sleep timer"
            title={`Sleep timer: ${sleepMode}`}
            className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors hover:bg-tint ${
              sleepMode !== 'off' ? 'text-accent' : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            <Moon className="h-3.5 w-3.5" aria-hidden="true" />
            {sleepMode !== 'off' ? <span>{sleepMode === 'end_of_chapter' ? 'Ch' : sleepMode}</span> : null}
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleMuteState}
              aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}
              className="flex h-8 w-8 items-center justify-center rounded-full text-text-secondary hover:bg-tint hover:text-text-primary"
            >
              {muted || volume === 0 ? (
                <VolumeX className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              aria-label="Volume"
              onChange={(e) => setVolumeState(Number(e.target.value))}
              className="h-1 w-20 cursor-pointer accent-accent"
            />
          </div>

          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label="Open full player"
            title="Full Player"
            className="flex h-8 w-8 items-center justify-center rounded-full text-text-secondary hover:bg-tint hover:text-text-primary"
          >
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => actions?.stopAndClear()}
            aria-label="Close player"
            title="Close player"
            className="flex h-8 w-8 items-center justify-center rounded-full text-text-secondary hover:bg-tint hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </footer>
        </>
      ) : null}

      {/* Expandable Full-Screen Now Playing Sheet */}
      {expanded ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Now Playing"
          className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-canvas px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-5"
        >
          <div
            onTouchStart={(e) => {
              const t = e.touches[0];
              if (t) sheetTouchStartYRef.current = t.clientY;
            }}
            onTouchEnd={(e) => {
              const startY = sheetTouchStartYRef.current;
              sheetTouchStartYRef.current = null;
              const t = e.changedTouches[0];
              if (startY !== null && t && t.clientY - startY >= 64) {
                setExpanded(false);
              }
            }}
            className="mx-auto flex w-full max-w-xl items-center justify-between gap-1"
          >
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Collapse player"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary"
            >
              <ChevronDown className="h-6 w-6" aria-hidden="true" />
            </button>
            <span className="min-w-0 flex-1 truncate text-center text-xs font-semibold uppercase tracking-wider text-text-secondary">
              {activeItem.title}
            </span>
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => setShowChapters((s) => !s)}
                aria-label="Toggle chapter list"
                className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary"
              >
                <ListMusic className="h-5 w-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => actions?.stopAndClear()}
                aria-label="Close player"
                title="Close player"
                className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="mx-auto mt-3 flex w-full max-w-xl flex-1 flex-col items-center gap-3.5">
            {chapter.hasVideo ? (
              <div className="aspect-video w-full" aria-hidden="true" />
            ) : (
              <BookCover
                coverSource={activeItem.coverSource}
                coverMimeType={activeItem.coverMimeType}
                mediaCategory={activeItem.mediaCategory}
                title={activeItem.title}
                className="aspect-square w-36 max-w-full shadow-2xl sm:w-56"
              />
            )}

            <div className="w-full text-center">
              <h2 className="truncate text-xl font-bold">{chapter.title}</h2>
              <p className="mt-1 truncate text-sm text-text-secondary">
                {activeItem.title} · {activeItem.author}
              </p>
              {errorMessage ? (
                <p role="alert" className="mt-2 text-xs text-danger-icon">
                  {errorMessage}
                </p>
              ) : null}
            </div>

            <TransientScrubber />

            <div className="flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => void actions?.prevChapter()}
                aria-label="Previous chapter"
                className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:text-text-primary"
              >
                <SkipBack className="h-6 w-6" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => actions?.seekBy(-15)}
                aria-label="Rewind 15 seconds"
                className="flex min-h-12 min-w-12 flex-col items-center justify-center rounded-full text-text-primary hover:bg-tint-strong"
              >
                <RotateCcw className="h-5 w-5" aria-hidden="true" />
                <span className="text-[10px]">-15s</span>
              </button>
              <button
                type="button"
                onClick={() => void actions?.togglePlayPause()}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-on-accent shadow-lg hover:bg-accent-hover"
              >
                {isPlaying ? (
                  <Pause className="h-7 w-7 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="ml-1 h-7 w-7 fill-current" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => actions?.seekBy(30)}
                aria-label="Forward 30 seconds"
                className="flex min-h-12 min-w-12 flex-col items-center justify-center rounded-full text-text-primary hover:bg-tint-strong"
              >
                <RotateCw className="h-5 w-5" aria-hidden="true" />
                <span className="text-[10px]">+30s</span>
              </button>
              <button
                type="button"
                onClick={() => void actions?.nextChapter()}
                aria-label="Next chapter"
                className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:text-text-primary"
              >
                <SkipForward className="h-6 w-6" aria-hidden="true" />
              </button>
            </div>

            <div className="flex w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-line bg-surface px-3 py-2.5">
              <button
                type="button"
                onClick={() => actions?.toggleShuffle()}
                aria-label="Toggle shuffle"
                aria-pressed={shuffle}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold ${
                  shuffle ? 'bg-accent/20 text-accent' : 'bg-surface-hover text-text-secondary'
                }`}
              >
                <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Shuffle</span>
              </button>

              <button
                type="button"
                onClick={() => setAutoNext(!autoNext)}
                aria-pressed={autoNext}
                className={`inline-flex min-h-10 items-center rounded-full px-3 text-xs font-semibold ${
                  autoNext ? 'bg-accent/20 text-accent' : 'bg-surface-hover text-text-secondary'
                }`}
              >
                Auto-Next
              </button>

              <label className="inline-flex min-h-10 items-center gap-1 rounded-full bg-surface-hover px-3 text-xs font-semibold text-text-primary">
                <span className="text-text-secondary">Speed:</span>
                <select
                  aria-label="Playback speed"
                  value={String(playbackRate)}
                  onChange={(e) => setPlaybackRateState(Number(e.target.value))}
                  className="bg-transparent font-semibold text-text-primary focus:outline-none"
                >
                  {SPEED_OPTIONS.map((rate) => (
                    <option key={rate} value={String(rate)} className="bg-surface text-text-primary">
                      {rate}x
                    </option>
                  ))}
                </select>
              </label>

              <label className="inline-flex min-h-10 items-center gap-1 rounded-full bg-surface-hover px-3 text-xs font-semibold text-text-primary">
                <Moon className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                <select
                  aria-label="Sleep timer"
                  value={sleepMode}
                  onChange={(e) => setSleepMode(e.target.value as SleepTimerMode)}
                  className="bg-transparent font-semibold text-text-primary focus:outline-none"
                >
                  {SLEEP_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className="bg-surface text-text-primary">
                      Sleep: {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              {chapter.hasVideo ? (
                <button
                  type="button"
                  onClick={() => void actions?.requestPiP()}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-surface-hover px-3 text-xs font-medium text-text-primary"
                >
                  <PictureInPicture2 className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  <span>PiP</span>
                </button>
              ) : null}
            </div>

            {showChapters ? (
              <div className="w-full space-y-1 rounded-2xl border border-line bg-surface p-3">
                {queue.map((ch, idx) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      void actions?.selectChapterIndex(idx);
                      setShowChapters(false);
                    }}
                    className={`flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-left text-xs ${
                      idx === activeIndex
                        ? 'bg-surface-hover font-semibold text-accent'
                        : 'text-text-primary hover:bg-surface-hover'
                    }`}
                  >
                    <span className="truncate">
                      {ch.chapterNumber}. {ch.title}
                    </span>
                    <span className="ml-2 shrink-0 tabular-nums text-text-secondary">
                      {formatTimestamp(ch.durationSec)}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
