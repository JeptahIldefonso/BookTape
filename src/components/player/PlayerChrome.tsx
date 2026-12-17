import {
  ChevronDown,
  Gauge,
  ListMusic,
  Maximize2,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Timer,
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

  if (compact) {
    return (
      <div className="flex w-full max-w-md items-center gap-2">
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

  return (
    <div className="w-full space-y-1.5">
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
        className="h-1.5 w-full cursor-pointer accent-accent"
      />
      <div className="flex items-center justify-between text-[11px] tabular-nums text-text-secondary">
        <span ref={elapsedRef} data-testid="player-elapsed-time">
          00:00
        </span>
        <span ref={totalRef}>00:00</span>
      </div>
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
  const [activePopover, setActivePopover] = useState<'speed' | 'sleep' | null>(null);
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

      {/* Expandable Full-Screen Now Playing Sheet (Spotify Style) */}
      {expanded ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Now Playing"
          className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-canvas px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:px-6"
        >
          {/* Top Bar */}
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
            className="mx-auto flex w-full max-w-md items-center justify-between gap-2"
          >
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Collapse player"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-primary hover:bg-tint"
            >
              <ChevronDown className="h-6 w-6" aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1 text-center">
              <p className="text-[10px] font-medium uppercase tracking-widest text-text-secondary">
                Playing from BookTape
              </p>
              <p className="truncate text-xs font-semibold text-text-primary">{activeItem.title}</p>
            </div>
            <button
              type="button"
              onClick={() => actions?.stopAndClear()}
              aria-label="Close player"
              title="Close player"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-tint hover:text-text-primary"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          {/* Main Centered Artwork + Track Info + Single-Row Controls */}
          <div className="mx-auto mt-4 flex w-full max-w-md flex-1 flex-col justify-between gap-5 pb-2">
            <div className="flex flex-1 items-center justify-center">
              {chapter.hasVideo ? (
                <div className="aspect-video w-full" aria-hidden="true" />
              ) : (
                <BookCover
                  coverSource={activeItem.coverSource}
                  coverMimeType={activeItem.coverMimeType}
                  mediaCategory={activeItem.mediaCategory}
                  title={activeItem.title}
                  className="aspect-square w-64 max-w-[74vw] rounded-2xl shadow-2xl sm:w-72"
                />
              )}
            </div>

            <div className="space-y-4">
              {/* Track Title & Author */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-lg font-bold text-text-primary sm:text-xl">
                    {chapter.title}
                  </h2>
                  <p className="mt-0.5 truncate text-xs text-text-secondary sm:text-sm">
                    {activeItem.author}
                  </p>
                  {errorMessage ? (
                    <p role="alert" className="mt-1.5 text-xs text-danger-icon">
                      {errorMessage}
                    </p>
                  ) : null}
                </div>

                {activeItem.mediaCategory !== 'music' ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => actions?.seekBy(-15)}
                      aria-label="Rewind 15 seconds"
                      className="inline-flex h-9 items-center gap-1 rounded-full bg-tint px-2.5 text-[11px] font-semibold text-text-primary hover:bg-tint-strong"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>15s</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => actions?.seekBy(30)}
                      aria-label="Forward 30 seconds"
                      className="inline-flex h-9 items-center gap-1 rounded-full bg-tint px-2.5 text-[11px] font-semibold text-text-primary hover:bg-tint-strong"
                    >
                      <span>30s</span>
                      <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Scrubber */}
              <TransientScrubber />

              {/* Single-Row Transport Controls: Shuffle, Prev, Play/Pause, Next, Sleep Timer */}
              <div className="relative flex items-center justify-between px-1">
                <button
                  type="button"
                  onClick={() => actions?.toggleShuffle()}
                  aria-label="Toggle shuffle"
                  aria-pressed={shuffle}
                  className={`flex min-h-11 min-w-11 flex-col items-center justify-center rounded-full transition-colors ${
                    shuffle ? 'text-accent' : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <Shuffle className="h-5 w-5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => void actions?.prevChapter()}
                  aria-label="Previous chapter"
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-primary hover:bg-tint"
                >
                  <SkipBack className="h-6 w-6 fill-current" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => void actions?.togglePlayPause()}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="flex h-16 w-16 items-center justify-center rounded-full bg-contrast text-on-contrast shadow-xl transition hover:scale-105"
                >
                  {isPlaying ? (
                    <Pause className="h-7 w-7 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="ml-1 h-7 w-7 fill-current" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void actions?.nextChapter()}
                  aria-label="Next chapter"
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-primary hover:bg-tint"
                >
                  <SkipForward className="h-6 w-6 fill-current" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => setActivePopover((p) => (p === 'sleep' ? null : 'sleep'))}
                  aria-label="Sleep timer"
                  aria-expanded={activePopover === 'sleep'}
                  className={`flex min-h-11 min-w-11 items-center justify-center rounded-full transition-colors ${
                    sleepMode !== 'off'
                      ? 'text-accent'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <Timer className="h-5 w-5" aria-hidden="true" />
                </button>

                {activePopover === 'sleep' ? (
                  <div
                    role="menu"
                    aria-label="Sleep timer options"
                    className="absolute right-0 bottom-14 z-50 w-40 rounded-xl border border-line bg-surface p-1.5 shadow-2xl"
                  >
                    {SLEEP_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={sleepMode === opt.id}
                        onClick={() => {
                          setSleepMode(opt.id);
                          setActivePopover(null);
                        }}
                        className={`flex min-h-9 w-full items-center justify-between rounded-lg px-3 text-xs font-medium ${
                          sleepMode === opt.id
                            ? 'bg-accent/15 text-accent'
                            : 'text-text-primary hover:bg-tint'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {sleepMode === opt.id ? <span>✓</span> : null}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Compact Bottom Utility Icon Strip */}
              <div className="relative flex items-center justify-between border-t border-line/50 pt-2 text-text-secondary">
                <button
                  type="button"
                  onClick={() => setActivePopover((p) => (p === 'speed' ? null : 'speed'))}
                  aria-label="Playback speed"
                  aria-expanded={activePopover === 'speed'}
                  className={`inline-flex min-h-10 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition-colors ${
                    playbackRate !== 1
                      ? 'text-accent'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <Gauge className="h-4 w-4" aria-hidden="true" />
                  <span>{playbackRate}x</span>
                </button>

                {activePopover === 'speed' ? (
                  <div
                    role="menu"
                    aria-label="Playback speed options"
                    className="absolute left-0 bottom-12 z-50 w-32 rounded-xl border border-line bg-surface p-1.5 shadow-2xl"
                  >
                    {SPEED_OPTIONS.map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        role="menuitemradio"
                        aria-checked={playbackRate === rate}
                        onClick={() => {
                          setPlaybackRateState(rate);
                          setActivePopover(null);
                        }}
                        className={`flex min-h-9 w-full items-center justify-between rounded-lg px-3 text-xs font-medium ${
                          playbackRate === rate
                            ? 'bg-accent/15 text-accent'
                            : 'text-text-primary hover:bg-tint'
                        }`}
                      >
                        <span>{rate}x</span>
                        {playbackRate === rate ? <span>✓</span> : null}
                      </button>
                    ))}
                  </div>
                ) : null}

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setAutoNext(!autoNext)}
                    aria-label="Toggle auto-next"
                    aria-pressed={autoNext}
                    title={autoNext ? 'Auto-Next On' : 'Auto-Next Off'}
                    className={`flex min-h-10 min-w-10 items-center justify-center rounded-full transition-colors ${
                      autoNext ? 'text-accent' : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <Repeat className="h-4 w-4" aria-hidden="true" />
                  </button>

                  {chapter.hasVideo ? (
                    <button
                      type="button"
                      onClick={() => void actions?.requestPiP()}
                      aria-label="Picture in Picture"
                      className="flex min-h-10 min-w-10 items-center justify-center rounded-full text-text-secondary hover:text-text-primary"
                    >
                      <PictureInPicture2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => setShowChapters((s) => !s)}
                    aria-label="Toggle chapter list"
                    aria-expanded={showChapters}
                    className={`flex min-h-10 min-w-10 items-center justify-center rounded-full transition-colors ${
                      showChapters ? 'text-accent' : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <ListMusic className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {showChapters ? (
                <div className="max-h-48 space-y-1 overflow-y-auto rounded-2xl border border-line bg-surface p-2.5">
                  {queue.map((ch, idx) => (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => {
                        void actions?.selectChapterIndex(idx);
                        setShowChapters(false);
                      }}
                      className={`flex min-h-10 w-full items-center justify-between rounded-lg px-3 text-left text-xs ${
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
        </div>
      ) : null}
    </>
  );
}
