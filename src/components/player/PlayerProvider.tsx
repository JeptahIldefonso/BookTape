import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import {
  advanceShuffle,
  createShuffleSession,
  cryptoRandomInt,
  jumpShuffleToIndex,
  peekNextShuffleIndex,
  persistShuffle,
  stepBackShuffle,
} from '../../lib/player/shuffle';
import { shouldSleepPause } from '../../lib/player/sleep-timer';
import {
  resolveChapterMediaSource,
  type ResolvedMediaSource,
} from '../../lib/player/source-resolver';
import { readOpfsFile } from '../../lib/storage/opfs-client';
import { useLibraryStore } from '../../stores/library-store';
import { usePlayerStore } from '../../stores/player-store';
import { isLocalMediaSource, type LibraryItem, type TrackChapter } from '../../types/media';

interface NavigatorWithAudioSession extends Navigator {
  audioSession?: { type: string };
}

function getSourceKey(chapter: TrackChapter): string {
  return isLocalMediaSource(chapter.source)
    ? `local:${chapter.source.path}`
    : `remote:${chapter.source.url}`;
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
  const autoCompletedItemRef = useRef<Set<string>>(new Set());

  const expanded = usePlayerStore((s) => s.expanded);
  const activeItem = usePlayerStore((s) => s.activeItem);
  const activeChapter = usePlayerStore((s) => s.queue[s.activeChapterIndex] ?? null);
  const hasNextChapter = usePlayerStore((s) =>
    s.shuffle ? s.queue.length > 1 : s.activeChapterIndex < s.queue.length - 1,
  );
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

  const persistCurrentProgress = useCallback(
    async (force = false, justCompletedChapterId?: string) => {
      if (advancingRef.current && !justCompletedChapterId) return;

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

      const existingCompleted =
        useLibraryStore.getState().progressByItem.get(item.id)?.completedChapterIds ?? [];
      const mergedCompleted = justCompletedChapterId
        ? Array.from(new Set([...existingCompleted, justCompletedChapterId]))
        : existingCompleted;

      await useLibraryStore.getState().persistProgress({
        itemId: item.id,
        chapterId: chapter.id,
        chapterNumber: chapter.chapterNumber,
        positionSec: Number.isFinite(media.currentTime) ? media.currentTime : 0,
        playbackRate: state.playbackRate,
        completedChapterIds: mergedCompleted,
        updatedAt: now,
      });
    },
    [resolveItemForChapter],
  );

  const collectAllMusicQueue = useCallback((anchorChapter?: TrackChapter): TrackChapter[] => {
    const lib = useLibraryStore.getState();
    const collected: TrackChapter[] = anchorChapter ? [anchorChapter] : [];
    const seen = new Set<string>(anchorChapter ? [anchorChapter.id] : []);
    for (const libItem of lib.items) {
      if (libItem.mediaCategory !== 'music') continue;
      for (const ch of lib.chaptersByItem.get(libItem.id) ?? []) {
        if (!seen.has(ch.id)) {
          seen.add(ch.id);
          collected.push(ch);
        }
      }
    }
    return collected;
  }, []);

  const preloadNextChapter = useCallback(async (queue: TrackChapter[], index: number) => {
    const state = usePlayerStore.getState();
    const nextIdx =
      state.shuffle && state.queue.length > 1
        ? peekNextShuffleIndex(state.shuffleSession)
        : index + 1;
    const nextChapter = nextIdx !== null ? queue[nextIdx] : undefined;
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

      const targetTimeSec = resumeSec ?? chapter.startTimeSec ?? 0;
      const initialRelSec = Math.max(0, targetTimeSec - (chapter.startTimeSec ?? 0));
      usePlayerStore.getState().setActiveTrackState(item, queue, index);
      usePlayerStore.getState().setTimeFromElement(initialRelSec, chapter.durationSec);
      lastObservedTimeRef.current = targetTimeSec;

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

  const advanceToNextChapter = useCallback(
    async ({
      markCompleted = true,
      pauseFirst = false,
      pauseForSleep = false,
    }: {
      markCompleted?: boolean;
      pauseFirst?: boolean;
      pauseForSleep?: boolean;
    } = {}) => {
      if (advancingRef.current) return;
      advancingRef.current = true;

      try {
        if (pauseFirst) {
          mediaRef.current?.pause();
        }

        const state = usePlayerStore.getState();
        const current = state.queue[state.activeChapterIndex];
        const currentItem = current
          ? resolveItemForChapter(current, state.activeItem)
          : state.activeItem;

        if (current && markCompleted) {
          await persistCurrentProgress(true, current.id);
        }

        if (
          markCompleted &&
          current &&
          currentItem &&
          current.chapterNumber >= currentItem.chapterCount &&
          currentItem.completionState !== 'completed'
        ) {
          autoCompletedItemRef.current.add(currentItem.id);
          await useLibraryStore.getState().setCompletionState(currentItem.id, 'completed');
        }

        if (pauseForSleep) {
          state.setSleepMode('off');
          mediaRef.current?.pause();
          return;
        }

        let nextIdx: number | null = state.activeChapterIndex + 1;
        let nextShuffleSession = state.shuffleSession;

        if (state.shuffle && state.queue.length > 1) {
          const baseSession =
            state.shuffleSession && state.shuffleSession.queueLength === state.queue.length
              ? state.shuffleSession
              : createShuffleSession(state.queue.length, state.activeChapterIndex);
          const stepped = advanceShuffle(baseSession);
          if (stepped) {
            nextIdx = stepped.nextIndex;
            nextShuffleSession = stepped.session;
          }
        }

        const nextChapter = nextIdx !== null ? state.queue[nextIdx] : undefined;
        if (nextChapter && nextIdx !== null && state.autoNext) {
          if (state.shuffle && nextShuffleSession) {
            usePlayerStore.getState().setShuffleSession(nextShuffleSession);
          }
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
    },
    [loadChapterAtIndex, persistCurrentProgress, resolveItemForChapter],
  );

  const stepToPreviousTrack = useCallback(async () => {
    const s = usePlayerStore.getState();
    let prevIdx: number | null = s.activeChapterIndex - 1;
    let nextSession = s.shuffleSession;

    if (s.shuffle && s.shuffleSession && s.queue.length > 1) {
      const back = stepBackShuffle(s.shuffleSession);
      if (!back) return;
      prevIdx = back.prevIndex;
      nextSession = back.session;
    }

    const prevCh = prevIdx !== null ? s.queue[prevIdx] : undefined;
    if (prevCh && prevIdx !== null) {
      if (s.shuffle) {
        s.setShuffleSession(nextSession);
      }
      const prevItem = resolveItemForChapter(prevCh, s.activeItem) ?? s.activeItem;
      if (prevItem) {
        await loadChapterAtIndex(prevItem, s.queue, prevIdx, null, true);
      }
    }
  }, [loadChapterAtIndex, resolveItemForChapter]);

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
      void stepToPreviousTrack();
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
  }, [advanceToNextChapter, resolveItemForChapter, stepToPreviousTrack]);

  useEffect(() => {
    let active = true;
    const prevCover = coverUrlRef.current;
    coverUrlRef.current = null;
    if (prevCover?.startsWith('blob:')) URL.revokeObjectURL(prevCover);

    if (!activeItem?.coverSource) {
      return;
    }

    if (activeItem.coverSource.kind === 'remote') {
      coverUrlRef.current = activeItem.coverSource.url;
      registerMediaSessionHandlers();
      return;
    }

    if (!isLocalMediaSource(activeItem.coverSource) || typeof Worker === 'undefined') {
      return;
    }

    void readOpfsFile(
      activeItem.coverSource.path,
      activeItem.coverSource.mimeType ?? activeItem.coverMimeType ?? 'image/jpeg',
    )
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
        autoCompletedItemRef.current.delete(item.id);

        if (saved?.playbackRate) {
          usePlayerStore.getState().setPlaybackRateState(saved.playbackRate);
        }

        let playQueue = chapters;
        let shuffleActive = usePlayerStore.getState().shuffle;
        if (
          shuffleActive &&
          item.mediaCategory === 'audiobook' &&
          usePlayerStore.getState().activeItem?.id !== item.id
        ) {
          usePlayerStore.getState().setShuffle(false);
          shuffleActive = false;
        }
        if (shuffleActive && chapters.length === 1 && item.mediaCategory === 'music') {
          const allSongs = collectAllMusicQueue(chapters[0]);
          if (allSongs.length > 1) {
            playQueue = allSongs;
          }
        }

        let targetIndex = 0;
        let targetResume = resumeSec ?? null;
        if (startChapter) {
          const found = playQueue.findIndex((c) => c.id === startChapter.id);
          targetIndex = found >= 0 ? found : 0;
          if (targetResume === null) {
            targetResume =
              saved && saved.chapterId === startChapter.id
                ? saved.positionSec
                : startChapter.startTimeSec;
          }
        } else if (saved) {
          const found = playQueue.findIndex((c) => c.id === saved.chapterId);
          targetIndex = found >= 0 ? found : 0;
          if (targetResume === null) targetResume = saved.positionSec;
        }

        if (shuffleActive && playQueue.length > 1) {
          usePlayerStore
            .getState()
            .setShuffleSession(createShuffleSession(playQueue.length, targetIndex));
        } else {
          usePlayerStore.getState().setShuffleSession(null);
        }

        await loadChapterAtIndex(item, playQueue, targetIndex, targetResume, true);
      },

      playShuffled: async (item, chapters) => {
        if (chapters.length === 0) return;
        const nav = navigator as NavigatorWithAudioSession;
        if (nav.audioSession) {
          nav.audioSession.type = 'playback';
        }
        autoCompletedItemRef.current.delete(item.id);

        const startIndex = cryptoRandomInt(chapters.length);
        const startChapter = chapters[startIndex];
        const firstItem =
          (startChapter ? resolveItemForChapter(startChapter, item) : null) ?? item;

        persistShuffle(true);
        usePlayerStore.setState({
          shuffle: true,
          shuffleSession: createShuffleSession(chapters.length, startIndex),
        });
        await loadChapterAtIndex(firstItem, chapters, startIndex, null, true);
      },

      toggleShuffle: (enabled) => {
        const state = usePlayerStore.getState();
        const nextEnabled = enabled ?? !state.shuffle;
        let activeQueue = state.queue;
        let activeIdx = state.activeChapterIndex;

        if (
          nextEnabled &&
          state.activeItem?.mediaCategory === 'music' &&
          state.queue.length === 1 &&
          state.queue[0]
        ) {
          const expandedSongs = collectAllMusicQueue(state.queue[0]);
          if (expandedSongs.length > 1) {
            activeQueue = expandedSongs;
            activeIdx = 0;
            state.setActiveTrackState(state.activeItem, activeQueue, 0);
          }
        }

        state.setShuffle(nextEnabled);
        if (activeQueue.length > 1) {
          void preloadNextChapter(activeQueue, activeIdx);
        }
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
        const state = usePlayerStore.getState();
        const media = mediaRef.current;
        const chapter = state.queue[state.activeChapterIndex];
        const bounds = getChapterBounds(chapter, media?.duration ?? 0);
        const relPos = media
          ? Math.max(0, media.currentTime - bounds.offset)
          : state.currentTimeSec;
        const nearlyFinished = bounds.span > 0 && relPos / bounds.span >= 0.9;
        await advanceToNextChapter({ markCompleted: nearlyFinished });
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
        await stepToPreviousTrack();
      },

      selectChapterIndex: async (index) => {
        const state = usePlayerStore.getState();
        const target = state.queue[index];
        if (!target) return;
        if (state.shuffle && state.queue.length > 1) {
          const base =
            state.shuffleSession && state.shuffleSession.queueLength === state.queue.length
              ? state.shuffleSession
              : createShuffleSession(state.queue.length, state.activeChapterIndex);
          state.setShuffleSession(jumpShuffleToIndex(base, index));
        }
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
  }, [
    advanceToNextChapter,
    collectAllMusicQueue,
    loadChapterAtIndex,
    preloadNextChapter,
    registerMediaSessionHandlers,
    resolveItemForChapter,
    stepToPreviousTrack,
  ]);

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
    const wrapMargin = Math.min(5, Math.max(2, bounds.span * 0.25));
    if (
      shouldUseLoopSwap &&
      !manualSeekInFlightRef.current &&
      bounds.end > 5 &&
      lastObservedTimeRef.current >= bounds.end - wrapMargin &&
      current < 1.5
    ) {
      lastObservedTimeRef.current = current;
      const pauseForSleep = shouldSleepPause({
        mode: state.sleepMode,
        sleepEndsAtMs: state.sleepEndsAtMs,
        nowMs: Date.now(),
        chapterEnded: true,
      });
      void advanceToNextChapter({ markCompleted: true, pauseFirst: true, pauseForSleep });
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
      const pauseForSleep = shouldSleepPause({
        mode: state.sleepMode,
        sleepEndsAtMs: state.sleepEndsAtMs,
        nowMs: Date.now(),
        chapterEnded: true,
      });
      void advanceToNextChapter({ markCompleted: true, pauseFirst: true, pauseForSleep });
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
    const pauseForSleep = shouldSleepPause({
      mode: state.sleepMode,
      sleepEndsAtMs: state.sleepEndsAtMs,
      nowMs: Date.now(),
      chapterEnded: true,
    });
    void advanceToNextChapter({ markCompleted: true, pauseForSleep });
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
          if (!advancingRef.current) {
            void persistCurrentProgress(true);
          }
        }}
        onPlay={() => usePlayerStore.getState().setPlayingState(true)}
        onPause={() => {
          usePlayerStore.getState().setPlayingState(false);
          if (!advancingRef.current) {
            void persistCurrentProgress(true);
          }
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
