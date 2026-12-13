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

function getSourceKey(chapter: TrackChapter): string {
  return chapter.source.kind === 'opfs' ? `opfs:${chapter.source.path}` : `remote:${chapter.source.url}`;
}

function getChapterBounds(chapter: TrackChapter | undefined, mediaDuration: number): {
  offset: number;
  span: number;
  end: number;
} {
  if (!chapter) {
    const safeDur = Number.isFinite(mediaDuration) ? Math.max(0, mediaDuration) : 0;
    return { offset: 0, span: safeDur, end: safeDur };
  }
  const offset = chapter.startTimeSec ?? 0;
  const end =
    chapter.endTimeSec !== null
      ? chapter.endTimeSec
      : Number.isFinite(mediaDuration) && mediaDuration > 0
        ? mediaDuration
        : chapter.durationSec;
  return {
    offset,
    span: Math.max(0, end - offset),
    end,
  };
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const currentSourceRef = useRef<{ sourceKey: string; resolved: ResolvedMediaSource } | null>(null);
  const nextPreloadedRef = useRef<{ sourceKey: string; resolved: ResolvedMediaSource } | null>(null);
  const coverUrlRef = useRef<string | null>(null);
  const lastSavedAtMsRef = useRef<number>(0);
  const lastObservedTimeRef = useRef<number>(0);
  const manualSeekInFlightRef = useRef<boolean>(false);
  const pendingResumeSecRef = useRef<number | null>(null);
  const advancingRef = useRef<boolean>(false);
  const loadSeqRef = useRef<number>(0);
  const completedSetRef = useRef<Set<string>>(new Set());
  const autoCompletedItemRef = useRef<Set<string>>(new Set());

  const expanded = usePlayerStore((s) => s.expanded);
  const activeItem = usePlayerStore((s) => s.activeItem);
  const activeChapter = usePlayerStore((s) => s.queue[s.activeChapterIndex] ?? null);
  const hasNextChapter = usePlayerStore((s) => s.activeChapterIndex < s.queue.length - 1);
  const autoNext = usePlayerStore((s) => s.autoNext);
  const storeDuration = usePlayerStore((s) => s.durationSec);

  const effectiveDuration = storeDuration > 0 ? storeDuration : (activeChapter?.durationSec ?? 0);
  // Loop-and-swap requires >5s standalone audio tracks (short tracks and virtual .m4b slices use native ended/timeupdate)
  const shouldUseLoopSwap = Boolean(
    autoNext &&
      activeChapter &&
      !activeChapter.hasVideo &&
      hasNextChapter &&
      activeChapter.endTimeSec === null &&
      effectiveDuration > 5,
  );

  const resolveItemForChapter = useCallback(
    (chapter: TrackChapter, fallbackItem: LibraryItem | null): LibraryItem | null => {
      return (
        useLibraryStore.getState().items.find((i) => i.id === chapter.itemId) ?? fallbackItem
      );
    },
    [],
  );

  const persistCurrentProgress = useCallback(async (force = false) => {
    const state = usePlayerStore.getState();
    const media = mediaRef.current;
    const chapter = state.queue[state.activeChapterIndex];
    if (!chapter || !media) return;

    const item = resolveItemForChapter(chapter, state.activeItem);
    if (!item) return;

    // Never write orphan progress if the item was deleted from library
    if (!useLibraryStore.getState().items.some((i) => i.id === item.id)) return;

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
  }, [resolveItemForChapter]);

  const preloadNextChapter = useCallback(async (queue: TrackChapter[], index: number) => {
    const nextChapter = queue[index + 1];
    if (!nextChapter) return;
    const nextKey = getSourceKey(nextChapter);
    if (currentSourceRef.current?.sourceKey === nextKey) return;
    if (nextPreloadedRef.current?.sourceKey === nextKey) return;

    nextPreloadedRef.current?.resolved.revoke();
    nextPreloadedRef.current = null;
    try {
      const resolved = await resolveChapterMediaSource(nextChapter);
      nextPreloadedRef.current = { sourceKey: nextKey, resolved };
    } catch {
      // Ignore preload errors; active load surfaces errors cleanly
    }
  }, []);

  const loadChapterAtIndex = useCallback(
    async (
      fallbackItem: LibraryItem,
      queue: TrackChapter[],
      index: number,
      resumeSec: number | null,
      autoPlay: boolean,
    ) => {
      const media = mediaRef.current;
      const chapter = queue[index];
      if (!media || !chapter) return;

      const seq = ++loadSeqRef.current;
      const item = resolveItemForChapter(chapter, fallbackItem) ?? fallbackItem;
      const sourceKey = getSourceKey(chapter);

      usePlayerStore.getState().setActiveTrackState(item, queue, index);
      lastObservedTimeRef.current = resumeSec ?? chapter.startTimeSec ?? 0;

      // Fast path: consecutive virtual .m4b chapters sharing the same OPFS file avoid reloading media
      if (currentSourceRef.current?.sourceKey === sourceKey && media.src) {
        const target = resumeSec ?? chapter.startTimeSec ?? 0;
        manualSeekInFlightRef.current = true;
        media.currentTime = target;
        media.playbackRate = usePlayerStore.getState().playbackRate;
        if (autoPlay && media.paused) {
          try {
            await media.play();
          } catch (err) {
            usePlayerStore
              .getState()
              .setError(err instanceof Error ? err.message : 'Unable to start playback.');
          }
        }
        void preloadNextChapter(queue, index);
        return;
      }

      usePlayerStore.getState().setBufferingState(true);
      let resolved: ResolvedMediaSource;
      try {
        if (nextPreloadedRef.current?.sourceKey === sourceKey) {
          resolved = nextPreloadedRef.current.resolved;
          nextPreloadedRef.current = null;
        } else {
          resolved = await resolveChapterMediaSource(chapter);
        }
      } catch (err) {
        if (loadSeqRef.current === seq) {
          usePlayerStore.getState().setBufferingState(false);
          usePlayerStore
            .getState()
            .setError(err instanceof Error ? err.message : 'Unable to open offline chapter file.');
        }
        return;
      }

      if (loadSeqRef.current !== seq) {
        resolved.revoke();
        return;
      }

      const prev = currentSourceRef.current;
      currentSourceRef.current = { sourceKey, resolved };
      pendingResumeSecRef.current = resumeSec ?? chapter.startTimeSec ?? 0;

      media.src = resolved.url;
      media.load();
      media.playbackRate = usePlayerStore.getState().playbackRate;
      prev?.resolved.revoke();

      if (autoPlay) {
        try {
          await media.play();
        } catch (err) {
          if (loadSeqRef.current === seq) {
            usePlayerStore
              .getState()
              .setError(err instanceof Error ? err.message : 'Unable to start playback.');
          }
        }
      }

      void preloadNextChapter(queue, index);
    },
    [preloadNextChapter, resolveItemForChapter],
  );

  const advanceToNextChapter = useCallback(async () => {
    if (advancingRef.current) return;
    advancingRef.current = true;

    try {
      const state = usePlayerStore.getState();
      const current = state.queue[state.activeChapterIndex];
      const currentItem = current
        ? resolveItemForChapter(current, state.activeItem)
        : state.activeItem;

      if (current) {
        completedSetRef.current.add(current.id);
        await persistCurrentProgress(true);
      }

      if (
        current &&
        currentItem &&
        current.chapterNumber >= currentItem.chapterCount &&
        currentItem.completionState !== 'completed'
      ) {
        autoCompletedItemRef.current.add(currentItem.id);
        await useLibraryStore.getState().setCompletionState(currentItem.id, 'completed');
      }

      const nextIdx = state.activeChapterIndex + 1;
      const nextChapter = state.queue[nextIdx];
      if (nextChapter && state.autoNext) {
        const nextItem = resolveItemForChapter(nextChapter, currentItem) ?? currentItem;
        if (nextItem) {
          await loadChapterAtIndex(nextItem, state.queue, nextIdx, null, true);
          return;
        }
      }

      mediaRef.current?.pause();
    } finally {
      advancingRef.current = false;
    }
  }, [loadChapterAtIndex, persistCurrentProgress, resolveItemForChapter]);

  const registerMediaSessionHandlers = useCallback(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const state = usePlayerStore.getState();
    const chapter = state.queue[state.activeChapterIndex];
    const media = mediaRef.current;
    if (!chapter || !media) return;
    const item = resolveItemForChapter(chapter, state.activeItem);
    if (!item) return;

    const artwork: MediaImage[] = coverUrlRef.current
      ? [{ src: coverUrlRef.current, sizes: '512x512', type: item.coverMimeType ?? 'image/jpeg' }]
      : [];

    navigator.mediaSession.metadata = new MediaMetadata({
      title: chapter.title,
      artist: item.author,
      album: item.title,
      artwork,
    });

    const syncPositionState = () => {
      try {
        const bounds = getChapterBounds(chapter, media.duration);
        if (bounds.span > 0) {
          const relPos = Math.max(0, Math.min(bounds.span, media.currentTime - bounds.offset));
          navigator.mediaSession.setPositionState({
            duration: bounds.span,
            playbackRate: media.playbackRate,
            position: relPos,
          });
        }
      } catch {
        // Ignore transient MediaSession errors during metadata transitions
      }
    };

    const seekRelative = (delta: number) => {
      const bounds = getChapterBounds(chapter, media.duration);
      const next = Math.max(bounds.offset, Math.min(bounds.end, media.currentTime + delta));
      manualSeekInFlightRef.current = true;
      lastObservedTimeRef.current = next;
      media.currentTime = next;
      syncPositionState();
    };

    navigator.mediaSession.setActionHandler('play', () => {
      void media.play().catch((err: unknown) => {
        usePlayerStore
          .getState()
          .setError(err instanceof Error ? err.message : 'Unable to resume playback.');
      });
    });
    navigator.mediaSession.setActionHandler('pause', () => media.pause());
    navigator.mediaSession.setActionHandler('seekbackward', () => seekRelative(-15));
    navigator.mediaSession.setActionHandler('seekforward', () => seekRelative(30));
    navigator.mediaSession.setActionHandler('previoustrack', () => {
      const s = usePlayerStore.getState();
      const prevCh = s.queue[s.activeChapterIndex - 1];
      if (prevCh) {
        const prevItem = resolveItemForChapter(prevCh, s.activeItem) ?? s.activeItem;
        if (prevItem) {
          void loadChapterAtIndex(prevItem, s.queue, s.activeChapterIndex - 1, null, true);
        }
      }
    });
    navigator.mediaSession.setActionHandler('nexttrack', () => {
      void advanceToNextChapter();
    });
    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (details.seekTime !== undefined) {
        const bounds = getChapterBounds(chapter, media.duration);
        const target = Math.max(
          bounds.offset,
          Math.min(bounds.end, bounds.offset + details.seekTime),
        );
        manualSeekInFlightRef.current = true;
        lastObservedTimeRef.current = target;
        media.currentTime = target;
        syncPositionState();
      }
    });

    syncPositionState();
  }, [advanceToNextChapter, loadChapterAtIndex, resolveItemForChapter]);

  useEffect(() => {
    let active = true;
    const prevCover = coverUrlRef.current;
    coverUrlRef.current = null;
    if (prevCover) URL.revokeObjectURL(prevCover);

    if (
      !activeItem?.coverSource ||
      activeItem.coverSource.kind !== 'opfs' ||
      typeof Worker === 'undefined'
    ) {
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
        autoCompletedItemRef.current.delete(item.id);

        if (saved?.playbackRate) {
          usePlayerStore.getState().setPlaybackRateState(saved.playbackRate);
        }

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
          try {
            await media.play();
          } catch (err) {
            usePlayerStore
              .getState()
              .setError(err instanceof Error ? err.message : 'Unable to start playback.');
          }
        } else {
          media.pause();
        }
      },

      seekTo: (chapterRelativeSec) => {
        const media = mediaRef.current;
        if (!media) return;
        const state = usePlayerStore.getState();
        const chapter = state.queue[state.activeChapterIndex];
        const bounds = getChapterBounds(chapter, media.duration);
        const clampedRel = Math.max(0, Math.min(bounds.span, chapterRelativeSec));
        const target = bounds.offset + clampedRel;

        manualSeekInFlightRef.current = true;
        lastObservedTimeRef.current = target;
        media.currentTime = target;
        state.setTimeFromElement(clampedRel, bounds.span);
        registerMediaSessionHandlers();
      },

      seekBy: (deltaSeconds) => {
        const media = mediaRef.current;
        if (!media) return;
        const state = usePlayerStore.getState();
        const chapter = state.queue[state.activeChapterIndex];
        const bounds = getChapterBounds(chapter, media.duration);
        const next = Math.max(bounds.offset, Math.min(bounds.end, media.currentTime + deltaSeconds));

        manualSeekInFlightRef.current = true;
        lastObservedTimeRef.current = next;
        media.currentTime = next;
        state.setTimeFromElement(next - bounds.offset, bounds.span);
        registerMediaSessionHandlers();
      },

      nextChapter: async () => {
        await advanceToNextChapter();
      },

      prevChapter: async () => {
        const state = usePlayerStore.getState();
        const media = mediaRef.current;
        const chapter = state.queue[state.activeChapterIndex];
        const bounds = getChapterBounds(chapter, media?.duration ?? 0);

        if (media && media.currentTime - bounds.offset > 5) {
          manualSeekInFlightRef.current = true;
          lastObservedTimeRef.current = bounds.offset;
          media.currentTime = bounds.offset;
          state.setTimeFromElement(0, bounds.span);
          return;
        }
        const prevCh = state.queue[state.activeChapterIndex - 1];
        if (prevCh) {
          const prevItem = resolveItemForChapter(prevCh, state.activeItem) ?? state.activeItem;
          if (prevItem) {
            await loadChapterAtIndex(prevItem, state.queue, state.activeChapterIndex - 1, null, true);
          }
        }
      },

      selectChapterIndex: async (index) => {
        const state = usePlayerStore.getState();
        const target = state.queue[index];
        if (!target) return;
        const item = resolveItemForChapter(target, state.activeItem) ?? state.activeItem;
        if (item) {
          await loadChapterAtIndex(item, state.queue, index, null, true);
        }
      },

      setPlaybackRate: (rate) => {
        const media = mediaRef.current;
        if (media) media.playbackRate = rate;
        registerMediaSessionHandlers();
      },

      setVolume: (volume, muted) => {
        const media = mediaRef.current;
        if (media) {
          media.volume = Math.max(0, Math.min(1, volume));
          media.muted = muted;
        }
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

      stopAndClear: () => {
        loadSeqRef.current += 1;
        const media = mediaRef.current;
        if (media) {
          media.pause();
          media.removeAttribute('src');
          media.load();
        }
        currentSourceRef.current?.resolved.revoke();
        currentSourceRef.current = null;
        nextPreloadedRef.current?.resolved.revoke();
        nextPreloadedRef.current = null;
      },
    });

    return () => {
      usePlayerStore.getState().setActions(null);
    };
  }, [advanceToNextChapter, loadChapterAtIndex, registerMediaSessionHandlers, resolveItemForChapter]);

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
      currentSourceRef.current?.resolved.revoke();
      nextPreloadedRef.current?.resolved.revoke();
      if (coverUrlRef.current) URL.revokeObjectURL(coverUrlRef.current);
    };
  }, [persistCurrentProgress]);

  function handleTimeUpdate() {
    const media = mediaRef.current;
    if (!media) return;
    const state = usePlayerStore.getState();
    const chapter = state.queue[state.activeChapterIndex];
    const bounds = getChapterBounds(chapter, media.duration);
    const current = media.currentTime;

    // Detect loop-and-swap natural wrap-around on iOS lock screen (ignoring user seeks)
    if (
      shouldUseLoopSwap &&
      !manualSeekInFlightRef.current &&
      bounds.end > 5 &&
      lastObservedTimeRef.current >= bounds.end - 2 &&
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

    const relTime = Math.max(0, Math.min(bounds.span, current - bounds.offset));
    state.setTimeFromElement(relTime, bounds.span);

    // Evaluate timestamp sleep timer inside timeupdate (never setTimeout)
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

    // Auto-mark book completed at >= 98% of the book's actual final chapter
    const item = chapter ? resolveItemForChapter(chapter, state.activeItem) : state.activeItem;
    if (
      chapter &&
      item &&
      chapter.chapterNumber >= item.chapterCount &&
      bounds.span > 0 &&
      relTime / bounds.span >= 0.98 &&
      item.completionState !== 'completed' &&
      !autoCompletedItemRef.current.has(item.id)
    ) {
      autoCompletedItemRef.current.add(item.id);
      void useLibraryStore.getState().setCompletionState(item.id, 'completed');
    }

    // Virtual .m4b chapter end boundary
    if (
      chapter?.endTimeSec !== null &&
      chapter?.endTimeSec !== undefined &&
      !manualSeekInFlightRef.current &&
      current >= chapter.endTimeSec
    ) {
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

    void persistCurrentProgress(false);
  }

  function handleLoadedMetadata() {
    const media = mediaRef.current;
    if (!media) return;
    // media.load() resets playbackRate to 1.0 per HTML spec; always restore desired speed here
    media.playbackRate = usePlayerStore.getState().playbackRate;

    const state = usePlayerStore.getState();
    const chapter = state.queue[state.activeChapterIndex];
    const resume = pendingResumeSecRef.current;
    if (resume !== null && resume > 0 && Number.isFinite(media.duration)) {
      const target = Math.min(resume, Math.max(0, media.duration - 1));
      media.currentTime = target;
      lastObservedTimeRef.current = target;
    }
    pendingResumeSecRef.current = null;
    const bounds = getChapterBounds(chapter, media.duration);
    state.setTimeFromElement(Math.max(0, media.currentTime - bounds.offset), bounds.span);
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
          void persistCurrentProgress(true);
        }}
        onEnded={handleEnded}
        onError={() => {
          usePlayerStore.getState().setBufferingState(false);
          usePlayerStore.getState().setPlayingState(false);
          usePlayerStore.getState().setError('Unable to decode this chapter on this device.');
        }}
        className={
          showInlineVideo
            ? 'fixed left-1/2 top-16 z-40 aspect-video w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 rounded-xl bg-black object-contain shadow-2xl'
            : 'pointer-events-none fixed -left-px -top-px h-px w-px opacity-0'
        }
      />
    </>
  );
}
