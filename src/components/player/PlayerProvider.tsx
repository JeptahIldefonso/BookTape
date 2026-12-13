import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { shouldSleepPause } from '../../lib/player/sleep-timer';
import {
  resolveChapterMediaSource,
  type ResolvedMediaSource,
} from '../../lib/player/source-resolver';
import { readOpfsFile } from '../../lib/storage/opfs-client';
import { useLibraryStore } from '../../stores/library-store';
import { usePlayerStore } from '../../stores/player-store';
import type { LibraryItem, TrackChapter } from '../../types/media';

interface NavigatorWithAudioSession extends Navigator {
  audioSession?: { type: string };
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const currentSourceRef = useRef<ResolvedMediaSource | null>(null);
  const nextPreloadedRef = useRef<{ chapterId: string; source: ResolvedMediaSource } | null>(null);
  const coverUrlRef = useRef<string | null>(null);
  const lastSavedAtMsRef = useRef<number>(0);
  const lastObservedTimeRef = useRef<number>(0);
  const manualSeekInFlightRef = useRef<boolean>(false);
  const pendingResumeSecRef = useRef<number | null>(null);
  const completedSetRef = useRef<Set<string>>(new Set());

  const expanded = usePlayerStore((s) => s.expanded);
  const activeItem = usePlayerStore((s) => s.activeItem);
  const activeChapter = usePlayerStore((s) => s.queue[s.activeChapterIndex] ?? null);
  const hasNextChapter = usePlayerStore((s) => s.activeChapterIndex < s.queue.length - 1);
  const autoNext = usePlayerStore((s) => s.autoNext);

  // Use WebKit loop-and-swap only for audio tracks advancing to a next chapter so iOS lock screen stays alive
  const shouldUseLoopSwap = Boolean(
    autoNext && activeChapter && !activeChapter.hasVideo && hasNextChapter,
  );

  const persistCurrentProgress = useCallback(async (force = false) => {
    const state = usePlayerStore.getState();
    const media = mediaRef.current;
    const item = state.activeItem;
    const chapter = state.queue[state.activeChapterIndex];
    if (!item || !chapter || !media) return;

    const now = Date.now();
    if (!force && now - lastSavedAtMsRef.current < 5000) return;
    lastSavedAtMsRef.current = now;

    await useLibraryStore.getState().persistProgress({
      itemId: item.id,
      chapterId: chapter.id,
      chapterNumber: chapter.chapterNumber,
      positionSec: Number.isFinite(media.currentTime) ? media.currentTime : 0,
      playbackRate: state.playbackRate,
      completedChapterIds: Array.from(completedSetRef.current),
      updatedAt: now,
    });
  }, []);

  const preloadNextChapter = useCallback(async (queue: TrackChapter[], index: number) => {
    const nextChapter = queue[index + 1];
    if (!nextChapter) return;
    if (nextPreloadedRef.current?.chapterId === nextChapter.id) return;

    nextPreloadedRef.current?.source.revoke();
    nextPreloadedRef.current = null;
    try {
      const resolved = await resolveChapterMediaSource(nextChapter);
      nextPreloadedRef.current = { chapterId: nextChapter.id, source: resolved };
    } catch {
      // Ignore preload errors; foreground load will surface error if missing
    }
  }, []);

  const loadChapterAtIndex = useCallback(
    async (
      item: LibraryItem,
      queue: TrackChapter[],
      index: number,
      resumeSec: number | null,
      autoPlay: boolean,
    ) => {
      const media = mediaRef.current;
      const chapter = queue[index];
      if (!media || !chapter) return;

      usePlayerStore.getState().setActiveTrackState(item, queue, index);
      usePlayerStore.getState().setBufferingState(true);
      lastObservedTimeRef.current = resumeSec ?? chapter.startTimeSec ?? 0;

      let resolved: ResolvedMediaSource;
      if (nextPreloadedRef.current?.chapterId === chapter.id) {
        resolved = nextPreloadedRef.current.source;
        nextPreloadedRef.current = null;
      } else {
        resolved = await resolveChapterMediaSource(chapter);
      }

      const prevSource = currentSourceRef.current;
      currentSourceRef.current = resolved;
      pendingResumeSecRef.current = resumeSec ?? chapter.startTimeSec ?? 0;

      media.src = resolved.url;
      media.playbackRate = usePlayerStore.getState().playbackRate;
      media.load();
      prevSource?.revoke();

      if (autoPlay) {
        try {
          await media.play();
        } catch (err) {
          usePlayerStore
            .getState()
            .setError(err instanceof Error ? err.message : 'Unable to start playback.');
        }
      }

      void preloadNextChapter(queue, index);
    },
    [preloadNextChapter],
  );

  const advanceToNextChapter = useCallback(async () => {
    const state = usePlayerStore.getState();
    const current = state.queue[state.activeChapterIndex];
    if (current) completedSetRef.current.add(current.id);

    const nextIdx = state.activeChapterIndex + 1;
    if (state.activeItem && nextIdx < state.queue.length && state.autoNext) {
      await loadChapterAtIndex(state.activeItem, state.queue, nextIdx, null, true);
      return;
    }

    if (state.activeItem && nextIdx >= state.queue.length) {
      const media = mediaRef.current;
      if (media) media.pause();
      await persistCurrentProgress(true);
      await useLibraryStore.getState().setCompletionState(state.activeItem.id, 'completed');
    }
  }, [loadChapterAtIndex, persistCurrentProgress]);

  const registerMediaSessionHandlers = useCallback(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const state = usePlayerStore.getState();
    const item = state.activeItem;
    const chapter = state.queue[state.activeChapterIndex];
    const media = mediaRef.current;
    if (!item || !chapter || !media) return;

    const artwork: MediaImage[] = coverUrlRef.current
      ? [{ src: coverUrlRef.current, sizes: '512x512', type: 'image/jpeg' }]
      : [];

    navigator.mediaSession.metadata = new MediaMetadata({
      title: chapter.title,
      artist: item.author,
      album: item.title,
      artwork,
    });

    const seekBy = (delta: number) => {
      manualSeekInFlightRef.current = true;
      const dur = Number.isFinite(media.duration) ? media.duration : chapter.durationSec;
      media.currentTime = Math.max(0, Math.min(dur, media.currentTime + delta));
    };

    navigator.mediaSession.setActionHandler('play', () => void media.play());
    navigator.mediaSession.setActionHandler('pause', () => media.pause());
    navigator.mediaSession.setActionHandler('seekbackward', () => seekBy(-15));
    navigator.mediaSession.setActionHandler('seekforward', () => seekBy(30));
    navigator.mediaSession.setActionHandler('previoustrack', () => {
      const s = usePlayerStore.getState();
      if (s.activeItem && s.activeChapterIndex > 0) {
        void loadChapterAtIndex(s.activeItem, s.queue, s.activeChapterIndex - 1, null, true);
      }
    });
    navigator.mediaSession.setActionHandler('nexttrack', () => {
      void advanceToNextChapter();
    });
    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (details.seekTime !== undefined) {
        manualSeekInFlightRef.current = true;
        media.currentTime = Math.max(0, details.seekTime);
      }
    });

    try {
      if (Number.isFinite(media.duration) && media.duration > 0) {
        navigator.mediaSession.setPositionState({
          duration: media.duration,
          playbackRate: media.playbackRate,
          position: Math.min(media.duration, Math.max(0, media.currentTime)),
        });
      }
    } catch {
      // Ignore transient position state errors during buffering
    }
  }, [advanceToNextChapter, loadChapterAtIndex]);

  useEffect(() => {
    let active = true;
    const prevCover = coverUrlRef.current;
    coverUrlRef.current = null;
    if (prevCover) URL.revokeObjectURL(prevCover);

    if (!activeItem?.coverSource || activeItem.coverSource.kind !== 'opfs' || typeof Worker === 'undefined') {
      return;
    }

    void readOpfsFile(activeItem.coverSource.path, activeItem.coverMimeType ?? 'image/jpeg')
      .then((file) => {
        if (!active) return;
        coverUrlRef.current = URL.createObjectURL(file);
        registerMediaSessionHandlers();
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [activeItem?.coverMimeType, activeItem?.coverSource, registerMediaSessionHandlers]);

  useEffect(() => {
    usePlayerStore.getState().setActions({
      playBook: async (item, chapters, startChapter, resumeSec) => {
        if (chapters.length === 0) return;
        const nav = navigator as NavigatorWithAudioSession;
        if (nav.audioSession) {
          nav.audioSession.type = 'playback';
        }
        const saved = useLibraryStore.getState().progressByItem.get(item.id);
        completedSetRef.current = new Set(saved?.completedChapterIds ?? []);

        let targetIndex = 0;
        let targetResume = resumeSec ?? null;
        if (startChapter) {
          const found = chapters.findIndex((c) => c.id === startChapter.id);
          targetIndex = found >= 0 ? found : 0;
          if (targetResume === null) {
            targetResume =
              saved && saved.chapterId === startChapter.id
                ? saved.positionSec
                : startChapter.startTimeSec;
          }
        } else if (saved) {
          const found = chapters.findIndex((c) => c.id === saved.chapterId);
          targetIndex = found >= 0 ? found : 0;
          if (targetResume === null) targetResume = saved.positionSec;
        }

        await loadChapterAtIndex(item, chapters, targetIndex, targetResume, true);
      },

      togglePlayPause: async () => {
        const media = mediaRef.current;
        if (!media) return;
        if (media.paused) {
          await media.play();
        } else {
          media.pause();
        }
      },

      seekTo: (seconds) => {
        const media = mediaRef.current;
        if (!media) return;
        manualSeekInFlightRef.current = true;
        const dur = Number.isFinite(media.duration) ? media.duration : usePlayerStore.getState().durationSec;
        const clamped = Math.max(0, Math.min(dur || seconds, seconds));
        media.currentTime = clamped;
        usePlayerStore.getState().setTimeFromElement(clamped, dur);
      },

      seekBy: (deltaSeconds) => {
        const media = mediaRef.current;
        if (!media) return;
        manualSeekInFlightRef.current = true;
        const dur = Number.isFinite(media.duration) ? media.duration : usePlayerStore.getState().durationSec;
        const next = Math.max(0, Math.min(dur || 0, media.currentTime + deltaSeconds));
        media.currentTime = next;
        usePlayerStore.getState().setTimeFromElement(next, dur);
      },

      nextChapter: async () => {
        await advanceToNextChapter();
      },

      prevChapter: async () => {
        const state = usePlayerStore.getState();
        const media = mediaRef.current;
        if (media && media.currentTime > 5) {
          manualSeekInFlightRef.current = true;
          media.currentTime = 0;
          return;
        }
        if (state.activeItem && state.activeChapterIndex > 0) {
          await loadChapterAtIndex(
            state.activeItem,
            state.queue,
            state.activeChapterIndex - 1,
            null,
            true,
          );
        }
      },

      selectChapterIndex: async (index) => {
        const state = usePlayerStore.getState();
        if (!state.activeItem || index < 0 || index >= state.queue.length) return;
        await loadChapterAtIndex(state.activeItem, state.queue, index, null, true);
      },

      setPlaybackRate: (rate) => {
        const media = mediaRef.current;
        if (media) media.playbackRate = rate;
      },

      requestPiP: async () => {
        const media = mediaRef.current;
        if (!media) return;
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else if (typeof media.requestPictureInPicture === 'function') {
          await media.requestPictureInPicture();
        }
      },
    });

    return () => {
      usePlayerStore.getState().setActions(null);
    };
  }, [advanceToNextChapter, loadChapterAtIndex]);

  useEffect(() => {
    const onVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        void persistCurrentProgress(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityOrHide);
    window.addEventListener('pagehide', onVisibilityOrHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityOrHide);
      window.removeEventListener('pagehide', onVisibilityOrHide);
      currentSourceRef.current?.revoke();
      nextPreloadedRef.current?.source.revoke();
      if (coverUrlRef.current) URL.revokeObjectURL(coverUrlRef.current);
    };
  }, [persistCurrentProgress]);

  function handleTimeUpdate() {
    const media = mediaRef.current;
    if (!media) return;
    const state = usePlayerStore.getState();
    const chapter = state.queue[state.activeChapterIndex];
    const duration = Number.isFinite(media.duration)
      ? media.duration
      : (chapter?.durationSec ?? 0);
    const current = media.currentTime;

    // Detect loop-and-swap natural wrap-around on iOS lock screen
    if (
      shouldUseLoopSwap &&
      !manualSeekInFlightRef.current &&
      duration > 3 &&
      lastObservedTimeRef.current >= duration - 2 &&
      current < 1.5
    ) {
      lastObservedTimeRef.current = current;
      media.pause();
      if (
        shouldSleepPause({
          mode: state.sleepMode,
          sleepEndsAtMs: state.sleepEndsAtMs,
          nowMs: Date.now(),
          chapterEnded: true,
        })
      ) {
        state.setSleepMode('off');
        void persistCurrentProgress(true);
        return;
      }
      void advanceToNextChapter();
      return;
    }

    lastObservedTimeRef.current = current;
    manualSeekInFlightRef.current = false;
    state.setTimeFromElement(current, duration);

    // Handle sleep timer via timeupdate epoch check (never setTimeout)
    if (
      shouldSleepPause({
        mode: state.sleepMode,
        sleepEndsAtMs: state.sleepEndsAtMs,
        nowMs: Date.now(),
        chapterEnded: false,
      })
    ) {
      media.pause();
      state.setSleepMode('off');
      void persistCurrentProgress(true);
      return;
    }

    // Virtual .m4b chapter end boundary
    if (chapter?.endTimeSec !== null && chapter?.endTimeSec !== undefined && current >= chapter.endTimeSec) {
      if (
        shouldSleepPause({
          mode: state.sleepMode,
          sleepEndsAtMs: state.sleepEndsAtMs,
          nowMs: Date.now(),
          chapterEnded: true,
        })
      ) {
        media.pause();
        state.setSleepMode('off');
        void persistCurrentProgress(true);
        return;
      }
      void advanceToNextChapter();
      return;
    }

    void persistCurrentProgress(false);
  }

  function handleLoadedMetadata() {
    const media = mediaRef.current;
    if (!media) return;
    const resume = pendingResumeSecRef.current;
    if (resume !== null && resume > 0 && Number.isFinite(media.duration)) {
      media.currentTime = Math.min(resume, Math.max(0, media.duration - 1));
    }
    pendingResumeSecRef.current = null;
    usePlayerStore
      .getState()
      .setTimeFromElement(media.currentTime, Number.isFinite(media.duration) ? media.duration : 0);
  }

  function handleEnded() {
    const state = usePlayerStore.getState();
    if (
      shouldSleepPause({
        mode: state.sleepMode,
        sleepEndsAtMs: state.sleepEndsAtMs,
        nowMs: Date.now(),
        chapterEnded: true,
      })
    ) {
      state.setSleepMode('off');
      void persistCurrentProgress(true);
      return;
    }
    void advanceToNextChapter();
  }

  const showInlineVideo = Boolean(expanded && activeChapter?.hasVideo);

  return (
    <>
      {children}
      <video
        ref={mediaRef}
        playsInline
        loop={shouldUseLoopSwap}
        preload="metadata"
        onLoadedMetadata={handleLoadedMetadata}
        onTimeUpdate={handleTimeUpdate}
        onPlaying={() => {
          usePlayerStore.getState().setBufferingState(false);
          usePlayerStore.getState().setPlayingState(true);
          registerMediaSessionHandlers();
        }}
        onPlay={() => usePlayerStore.getState().setPlayingState(true)}
        onPause={() => {
          usePlayerStore.getState().setPlayingState(false);
          void persistCurrentProgress(true);
        }}
        onWaiting={() => usePlayerStore.getState().setBufferingState(true)}
        onSeeked={() => {
          manualSeekInFlightRef.current = false;
          void persistCurrentProgress(true);
        }}
        onEnded={handleEnded}
        onError={() => {
          usePlayerStore.getState().setBufferingState(false);
          usePlayerStore.getState().setPlayingState(false);
          usePlayerStore
            .getState()
            .setError('Unable to decode this chapter on this device.');
        }}
        className={
          showInlineVideo
            ? 'fixed left-1/2 top-16 z-50 aspect-video w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 rounded-xl bg-black object-contain shadow-2xl'
            : 'pointer-events-none fixed -left-px -top-px h-px w-px opacity-0'
        }
      />
    </>
  );
}
