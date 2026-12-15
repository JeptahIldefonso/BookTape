import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import {
  clearNativePlaybackNotification,
  hasNativePlaybackNotificationBridge,
  subscribeNativeMediaActions,
  syncNativePlaybackNotification,
} from '../../lib/player/native-media-session';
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

async function blobToDataUrl(blob: Blob): Promise<string | null> {
  if (blob.size > 1_000_000 || typeof FileReader === 'undefined') return null;
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

function getDefaultArtwork(): MediaImage[] {
  if (typeof window === 'undefined' || !window.location.protocol.startsWith('http')) {
    return [];
  }
  try {
    const src = new URL('/icon-512.png', window.location.href).href;
    return [{ src, sizes: '512x512', type: 'image/png' }];
  } catch {
    return [];
  }
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const currentSourceRef = useRef<{ sourceKey: string; resolved: ResolvedMediaSource } | null>(null);
  const nextPreloadedRef = useRef<{ sourceKey: string; resolved: ResolvedMediaSource } | null>(null);
  const coverUrlRef = useRef<string | null>(null);
  const nativeCoverRef = useRef<string | null>(null);
  const lastSavedAtMsRef = useRef<number>(0);
  const lastNativeSyncAtMsRef = useRef<number>(0);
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

  const clearWebMediaSession = useCallback(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const actions: MediaSessionAction[] = [
      'play',
      'pause',
      'stop',
      'previoustrack',
      'nexttrack',
      'seekbackward',
      'seekforward',
      'seekto',
    ];
    for (const action of actions) {
      try {
        navigator.mediaSession.setActionHandler(action, null);
      } catch {
        // Ignore unsupported action cleanup
      }
    }
    try {
      navigator.mediaSession.playbackState = 'none';
      navigator.mediaSession.metadata = null;
    } catch {
      // Ignore cleanup failure
    }
  }, []);

  const syncOsMediaState = useCallback(
    (isPlayingOverride?: boolean) => {
      const state = usePlayerStore.getState();
      const chapter = state.queue[state.activeChapterIndex];
      const media = mediaRef.current;
      if (!chapter || !media) return;
      const item = resolveItemForChapter(chapter, state.activeItem);
      if (!item) return;

      const isPlaying = isPlayingOverride ?? !media.paused;
      const rawDuration = media.duration;
      const hasValidMediaDuration = Number.isFinite(rawDuration) && rawDuration > 0;
      const bounds = getChapterBounds(chapter, rawDuration);
      const safeCurrent = Number.isFinite(media.currentTime) ? Math.max(0, media.currentTime) : 0;
      const relPos = Math.max(0, Math.min(bounds.span, safeCurrent - bounds.offset));
      const rate =
        Number.isFinite(media.playbackRate) && media.playbackRate > 0
          ? media.playbackRate
          : state.playbackRate;

      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        try {
          navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
          if (
            hasValidMediaDuration &&
            safeCurrent <= rawDuration &&
            bounds.span > 0 &&
            Number.isFinite(bounds.span) &&
            Number.isFinite(rate) &&
            rate > 0
          ) {
            const clampedPosition = Math.max(0, Math.min(bounds.span, relPos));
            navigator.mediaSession.setPositionState({
              duration: bounds.span,
              playbackRate: rate,
              position: clampedPosition,
            });
          }
        } catch {
          // Ignore transient MediaSession errors during metadata transitions
        }
      }

      lastNativeSyncAtMsRef.current = Date.now();
      syncNativePlaybackNotification({
        isPlaying,
        title: chapter.title,
        artist: item.author,
        album: item.title,
        durationMs: hasValidMediaDuration
          ? Math.max(0, Math.round(bounds.span * 1000))
          : Math.max(0, Math.round((chapter.durationSec || 0) * 1000)),
        positionMs: Math.max(0, Math.round(relPos * 1000)),
        playbackRate: rate,
        coverUri: nativeCoverRef.current,
      });
    },
    [resolveItemForChapter],
  );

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
      // Step 1: immediately halt previous audio before any async file resolution
      media.pause();

      const item = resolveItemForChapter(chapter, fallbackItem) ?? fallbackItem;
      const sourceKey = getSourceKey(chapter);
      const targetTimeSec = resumeSec ?? chapter.startTimeSec ?? 0;
      const initialRelSec = Math.max(0, targetTimeSec - (chapter.startTimeSec ?? 0));

      // Fast path: consecutive virtual .m4b chapters sharing the same OPFS file
      if (
        chapter.endTimeSec !== null &&
        currentSourceRef.current?.sourceKey === sourceKey &&
        media.src
      ) {
        usePlayerStore.getState().setActiveTrackState(item, queue, index);
        usePlayerStore.getState().setTimeFromElement(initialRelSec, chapter.durationSec);
        lastObservedTimeRef.current = targetTimeSec;
        const target = resumeSec ?? chapter.startTimeSec ?? 0;
        manualSeekInFlightRef.current = true;
        media.currentTime = target;
        media.playbackRate = usePlayerStore.getState().playbackRate;
        if (autoPlay && media.paused) {
          try {
            await media.play();
            if (loadSeqRef.current === seq) {
              syncOsMediaState(true);
            }
          } catch (err) {
            if (loadSeqRef.current === seq) {
              usePlayerStore
                .getState()
                .setError(err instanceof Error ? err.message : 'Unable to start playback.');
            }
          }
        }
        if (loadSeqRef.current === seq) {
          void preloadNextChapter(queue, index);
        }
        return;
      }

      // Step 2: hard-clear DOM media element before resolving new source so old audio never lingers
      const prevSource = currentSourceRef.current;
      currentSourceRef.current = null;
      media.removeAttribute('src');
      media.load();
      usePlayerStore.getState().setPlayingState(false);
      usePlayerStore.getState().setBufferingState(true);

      // Step 3: resolve / rehydrate fresh playable URL
      let resolved: ResolvedMediaSource;
      try {
        if (nextPreloadedRef.current?.sourceKey === sourceKey) {
          resolved = nextPreloadedRef.current.resolved;
          nextPreloadedRef.current = null;
        } else {
          resolved = await resolveChapterMediaSource(chapter);
        }
      } catch (err) {
        prevSource?.resolved.revoke();
        if (loadSeqRef.current === seq) {
          usePlayerStore.getState().setBufferingState(false);
          usePlayerStore.getState().setPlayingState(false);
          usePlayerStore
            .getState()
            .setError(
              err instanceof Error && err.message ? err.message : 'File unavailable offline.',
            );
          clearWebMediaSession();
          clearNativePlaybackNotification();
        }
        return;
      }

      if (loadSeqRef.current !== seq) {
        resolved.revoke();
        prevSource?.resolved.revoke();
        return;
      }

      // Step 4: commit UI track metadata + attach verified audio source atomically, then revoke previous Blob URL
      currentSourceRef.current = { sourceKey, resolved };
      pendingResumeSecRef.current = resumeSec ?? chapter.startTimeSec ?? 0;
      lastObservedTimeRef.current = targetTimeSec;
      usePlayerStore.getState().setActiveTrackState(item, queue, index);
      usePlayerStore.getState().setTimeFromElement(initialRelSec, chapter.durationSec);

      media.src = resolved.url;
      media.load();
      media.playbackRate = usePlayerStore.getState().playbackRate;
      prevSource?.resolved.revoke();

      if (autoPlay) {
        try {
          await media.play();
          if (loadSeqRef.current === seq) {
            syncOsMediaState(true);
          }
        } catch (err) {
          if (loadSeqRef.current === seq) {
            usePlayerStore.getState().setPlayingState(false);
            usePlayerStore
              .getState()
              .setError(err instanceof Error ? err.message : 'Unable to start playback.');
          }
        }
      }

      if (loadSeqRef.current === seq) {
        void preloadNextChapter(queue, index);
      }
    },
    [clearWebMediaSession, preloadNextChapter, resolveItemForChapter, syncOsMediaState],
  );

  const advanceToNextChapter = useCallback(
    async ({
      markCompleted = true,
      pauseFirst = false,
      pauseForSleep = false,
      forceAdvance = false,
    }: {
      markCompleted?: boolean;
      pauseFirst?: boolean;
      pauseForSleep?: boolean;
      forceAdvance?: boolean;
    } = {}) => {
      if (advancingRef.current && !forceAdvance) return;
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

        if (current && markCompleted && currentItem?.mediaCategory !== 'music') {
          await persistCurrentProgress(true, current.id);
        } else if (current) {
          await persistCurrentProgress(true);
        }

        if (
          markCompleted &&
          current &&
          currentItem &&
          currentItem.mediaCategory !== 'music' &&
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
        } else if (state.activeChapterIndex >= state.queue.length - 1) {
          const shouldWrapMusic =
            state.queue.length > 1 &&
            (forceAdvance || currentItem?.mediaCategory === 'music');
          nextIdx = shouldWrapMusic ? 0 : null;
        }

        const nextChapter = nextIdx !== null ? state.queue[nextIdx] : undefined;
        if (nextChapter && nextIdx !== null && (forceAdvance || state.autoNext)) {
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
    if (s.queue.length === 0) return;

    let prevIdx: number | null = s.activeChapterIndex > 0 ? s.activeChapterIndex - 1 : 0;
    let nextSession = s.shuffleSession;

    if (s.shuffle && s.shuffleSession && s.queue.length > 1) {
      const back = stepBackShuffle(s.shuffleSession);
      if (back) {
        prevIdx = back.prevIndex;
        nextSession = back.session;
      }
    } else if (s.activeChapterIndex <= 0) {
      prevIdx =
        s.queue.length > 1 && s.activeItem?.mediaCategory === 'music'
          ? s.queue.length - 1
          : 0;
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

  const registerMediaSessionHandlers = useCallback((syncState = true) => {
    const state = usePlayerStore.getState();
    const chapter = state.queue[state.activeChapterIndex];
    const media = mediaRef.current;
    if (!chapter || !media) return;
    const item = resolveItemForChapter(chapter, state.activeItem);
    if (!item) return;

    // On Capacitor Android APK, BookTapeMediaService owns MediaSessionCompat to avoid double-firing Next/Prev
    if (hasNativePlaybackNotificationBridge()) {
      clearWebMediaSession();
      if (syncState) {
        syncOsMediaState();
      }
      return;
    }

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      const artwork: MediaImage[] = coverUrlRef.current
        ? [{ src: coverUrlRef.current, sizes: '512x512', type: item.coverMimeType ?? 'image/jpeg' }]
        : getDefaultArtwork();

      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: chapter.title,
          artist: item.author,
          album: item.title,
          artwork,
        });
      } catch {
        // Ignore MediaMetadata errors in unsupported WebViews
      }

      const seekRelative = (delta: number) => {
        const bounds = getChapterBounds(chapter, media.duration);
        const next = Math.max(bounds.offset, Math.min(bounds.end, media.currentTime + delta));
        manualSeekInFlightRef.current = true;
        lastObservedTimeRef.current = next;
        media.currentTime = next;
        usePlayerStore.getState().setTimeFromElement(next - bounds.offset, bounds.span);
        syncOsMediaState();
      };

      const setHandler = (
        action: MediaSessionAction,
        fn: MediaSessionActionHandler | null,
      ) => {
        try {
          navigator.mediaSession.setActionHandler(action, fn);
        } catch {
          // Action not supported by this browser
        }
      };

      setHandler('play', () => {
        if (!media.paused) return;
        void media.play().then(
          () => syncOsMediaState(true),
          (err: unknown) => {
            usePlayerStore
              .getState()
              .setError(err instanceof Error ? err.message : 'Unable to resume playback.');
          },
        );
      });
      setHandler('pause', () => {
        if (!media.paused) {
          media.pause();
        }
      });
      setHandler('stop', () => {
        if (!media.paused) {
          media.pause();
        }
        const bounds = getChapterBounds(chapter, media.duration);
        manualSeekInFlightRef.current = true;
        lastObservedTimeRef.current = bounds.offset;
        media.currentTime = bounds.offset;
        usePlayerStore.getState().setPlayingState(false);
        usePlayerStore.getState().setTimeFromElement(0, bounds.span);
        clearWebMediaSession();
        clearNativePlaybackNotification();
      });
      setHandler('seekbackward', (details) =>
        seekRelative(-(details.seekOffset && details.seekOffset > 0 ? details.seekOffset : 15)),
      );
      setHandler('seekforward', (details) =>
        seekRelative(details.seekOffset && details.seekOffset > 0 ? details.seekOffset : 30),
      );
      setHandler('previoustrack', () => {
        void usePlayerStore.getState().actions?.prevChapter();
      });
      setHandler('nexttrack', () => {
        void usePlayerStore.getState().actions?.nextChapter();
      });
      setHandler('seekto', (details) => {
        if (details.seekTime !== undefined) {
          const bounds = getChapterBounds(chapter, media.duration);
          const clampedRel = Math.max(0, Math.min(bounds.span, details.seekTime));
          const target = bounds.offset + clampedRel;
          manualSeekInFlightRef.current = true;
          lastObservedTimeRef.current = target;
          media.currentTime = target;
          usePlayerStore.getState().setTimeFromElement(clampedRel, bounds.span);
          syncOsMediaState();
        }
      });
    }

    if (syncState) {
      syncOsMediaState();
    }
  }, [
    clearWebMediaSession,
    resolveItemForChapter,
    syncOsMediaState,
  ]);

  useEffect(() => {
    let active = true;
    const prevCover = coverUrlRef.current;
    coverUrlRef.current = null;
    nativeCoverRef.current = null;
    if (prevCover?.startsWith('blob:')) URL.revokeObjectURL(prevCover);

    if (!activeItem?.coverSource) {
      if (usePlayerStore.getState().queue.length > 0 && mediaRef.current && !mediaRef.current.paused) {
        registerMediaSessionHandlers();
      }
      return;
    }

    if (activeItem.coverSource.kind === 'remote') {
      coverUrlRef.current = activeItem.coverSource.url;
      nativeCoverRef.current = activeItem.coverSource.url;
      registerMediaSessionHandlers(Boolean(mediaRef.current && !mediaRef.current.paused));
      return;
    }

    if (!isLocalMediaSource(activeItem.coverSource) || typeof Worker === 'undefined') {
      return;
    }

    void readOpfsFile(
      activeItem.coverSource.path,
      activeItem.coverSource.mimeType ?? activeItem.coverMimeType ?? 'image/jpeg',
    )
      .then(async (file) => {
        if (!active) return;
        const dataUrl = await blobToDataUrl(file);
        if (!active) return;
        const url = dataUrl ?? URL.createObjectURL(file);
        coverUrlRef.current = url;
        nativeCoverRef.current = dataUrl;
        registerMediaSessionHandlers(Boolean(mediaRef.current && !mediaRef.current.paused));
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
        if (chapters.length === 1 && item.mediaCategory === 'music') {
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
          if (targetResume === null && item.mediaCategory !== 'music') {
            targetResume =
              saved && saved.chapterId === startChapter.id
                ? saved.positionSec
                : startChapter.startTimeSec;
          }
        } else if (saved && item.mediaCategory !== 'music') {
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
            syncOsMediaState(true);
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
        await advanceToNextChapter({ markCompleted: nearlyFinished, forceAdvance: true });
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
          syncOsMediaState();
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
        advancingRef.current = false;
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
        clearWebMediaSession();
        clearNativePlaybackNotification();
        usePlayerStore.getState().reset();
      },
    });

    return () => {
      usePlayerStore.getState().setActions(null);
    };
  }, [
    advanceToNextChapter,
    clearWebMediaSession,
    collectAllMusicQueue,
    loadChapterAtIndex,
    preloadNextChapter,
    registerMediaSessionHandlers,
    resolveItemForChapter,
    stepToPreviousTrack,
    syncOsMediaState,
  ]);

  useEffect(() => {
    return subscribeNativeMediaActions((action, seekPositionMs) => {
      const actions = usePlayerStore.getState().actions;
      const media = mediaRef.current;
      if (action === 'play') {
        if (media?.paused) {
          void actions?.togglePlayPause();
        }
      } else if (action === 'pause') {
        if (media && !media.paused) {
          void actions?.togglePlayPause();
        }
      } else if (action === 'next') {
        void actions?.nextChapter();
      } else if (action === 'prev') {
        void actions?.prevChapter();
      } else if (action === 'seekto') {
        actions?.seekTo(seekPositionMs / 1000);
      } else if (action === 'stop') {
        if (media && !media.paused) {
          media.pause();
        }
        clearNativePlaybackNotification();
      }
    });
  }, []);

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

    // Auto-mark book/podcast completed at >= 98% of the item's actual final chapter (never Music)
    const item = chapter ? resolveItemForChapter(chapter, state.activeItem) : state.activeItem;
    if (
      chapter &&
      item &&
      item.mediaCategory !== 'music' &&
      chapter.chapterNumber >= item.chapterCount &&
      bounds.span > 0 &&
      relTime / bounds.span >= 0.98 &&
      item.completionState !== 'completed' &&
      !autoCompletedItemRef.current.has(item.id)
    ) {
      autoCompletedItemRef.current.add(item.id);
      void useLibraryStore.getState().setCompletionState(item.id, 'completed');
    }

    if (Date.now() - lastNativeSyncAtMsRef.current >= 10000) {
      syncOsMediaState();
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
    registerMediaSessionHandlers(!media.paused);
  }

  function handleEnded() {
    const state = usePlayerStore.getState();
    const hasNext =
      state.autoNext &&
      (state.shuffle ? state.queue.length > 1 : state.activeChapterIndex < state.queue.length - 1);
    const pauseForSleep = shouldSleepPause({
      mode: state.sleepMode,
      sleepEndsAtMs: state.sleepEndsAtMs,
      nowMs: Date.now(),
      chapterEnded: true,
    });
    if (!hasNext || pauseForSleep) {
      clearWebMediaSession();
    }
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
          registerMediaSessionHandlers(true);
          if (!advancingRef.current) {
            void persistCurrentProgress(true);
          }
        }}
        onPlay={() => usePlayerStore.getState().setPlayingState(true)}
        onPause={() => {
          usePlayerStore.getState().setPlayingState(false);
          if (!usePlayerStore.getState().activeItem) return;
          if (!advancingRef.current) {
            syncOsMediaState(false);
            void persistCurrentProgress(true);
          }
        }}
        onWaiting={() => usePlayerStore.getState().setBufferingState(true)}
        onSeeked={() => {
          if (!advancingRef.current && mediaRef.current && !mediaRef.current.paused) {
            syncOsMediaState();
          }
          void persistCurrentProgress(true);
        }}
        onRateChange={() => {
          if (!advancingRef.current && mediaRef.current && !mediaRef.current.paused) {
            syncOsMediaState();
          }
        }}
        onEnded={handleEnded}
        onError={() => {
          if (!mediaRef.current?.getAttribute('src') || !usePlayerStore.getState().activeItem) {
            return;
          }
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
