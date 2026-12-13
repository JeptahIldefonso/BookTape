import { create } from 'zustand';
import {
  createShuffleSession,
  persistShuffle,
  readStoredShuffle,
  type ShuffleSession,
} from '../lib/player/shuffle';
import { computeSleepEndsAt, type SleepTimerMode } from '../lib/player/sleep-timer';
import type { LibraryItem, TrackChapter } from '../types/media';

export interface PlayerMediaActions {
  playBook: (
    item: LibraryItem,
    chapters: TrackChapter[],
    startChapter?: TrackChapter,
    resumeSec?: number,
  ) => Promise<void>;
  playShuffled: (item: LibraryItem, chapters: TrackChapter[]) => Promise<void>;
  toggleShuffle: (enabled?: boolean) => void;
  togglePlayPause: () => Promise<void>;
  seekTo: (seconds: number) => void;
  seekBy: (deltaSeconds: number) => void;
  nextChapter: () => Promise<void>;
  prevChapter: () => Promise<void>;
  selectChapterIndex: (index: number) => Promise<void>;
  setPlaybackRate: (rate: number) => void;
  setVolume: (volume: number, muted: boolean) => void;
  requestPiP: () => Promise<void>;
  stopAndClear: () => void;
}

interface PlayerState {
  activeItem: LibraryItem | null;
  queue: TrackChapter[];
  activeChapterIndex: number;
  shuffle: boolean;
  shuffleSession: ShuffleSession | null;
  isPlaying: boolean;
  isBuffering: boolean;
  errorMessage: string | null;
  playbackRate: number;
  volume: number;
  muted: boolean;
  autoNext: boolean;
  sleepMode: SleepTimerMode;
  sleepEndsAtMs: number | null;
  expanded: boolean;
  currentTimeSec: number;
  durationSec: number;
  actions: PlayerMediaActions | null;
  setActions: (actions: PlayerMediaActions | null) => void;
  setExpanded: (expanded: boolean) => void;
  setAutoNext: (autoNext: boolean) => void;
  setShuffle: (enabled: boolean) => void;
  setShuffleSession: (session: ShuffleSession | null) => void;
  setSleepMode: (mode: SleepTimerMode) => void;
  setPlaybackRateState: (rate: number) => void;
  setVolumeState: (volume: number) => void;
  toggleMuteState: () => void;
  setPlayingState: (isPlaying: boolean) => void;
  setBufferingState: (isBuffering: boolean) => void;
  setError: (errorMessage: string | null) => void;
  setTimeFromElement: (currentTimeSec: number, durationSec: number) => void;
  setActiveTrackState: (
    item: LibraryItem,
    queue: TrackChapter[],
    activeChapterIndex: number,
  ) => void;
  reset: () => void;
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  activeItem: null,
  queue: [],
  activeChapterIndex: 0,
  shuffle: readStoredShuffle(),
  shuffleSession: null,
  isPlaying: false,
  isBuffering: false,
  errorMessage: null,
  playbackRate: 1,
  volume: 1,
  muted: false,
  autoNext: true,
  sleepMode: 'off',
  sleepEndsAtMs: null,
  expanded: false,
  currentTimeSec: 0,
  durationSec: 0,
  actions: null,

  setActions: (actions) => set({ actions }),
  setExpanded: (expanded) => set({ expanded }),
  setAutoNext: (autoNext) => set({ autoNext }),
  setShuffle: (enabled) => {
    persistShuffle(enabled);
    const { queue, activeChapterIndex } = get();
    set({
      shuffle: enabled,
      shuffleSession:
        enabled && queue.length > 0 ? createShuffleSession(queue.length, activeChapterIndex) : null,
    });
  },
  setShuffleSession: (shuffleSession) => set({ shuffleSession }),
  setSleepMode: (sleepMode) =>
    set({
      sleepMode,
      sleepEndsAtMs: computeSleepEndsAt(sleepMode, Date.now()),
    }),
  setPlaybackRateState: (playbackRate) => {
    set({ playbackRate });
    get().actions?.setPlaybackRate(playbackRate);
  },
  setVolumeState: (volume) => {
    const safe = Math.max(0, Math.min(1, volume));
    const muted = safe === 0;
    set({ volume: safe, muted });
    get().actions?.setVolume(safe, muted);
  },
  toggleMuteState: () => {
    const { muted, volume } = get();
    const nextMuted = !muted;
    const nextVol = !nextMuted && volume === 0 ? 1 : volume;
    set({ muted: nextMuted, volume: nextVol });
    get().actions?.setVolume(nextVol, nextMuted);
  },
  setPlayingState: (isPlaying) => set({ isPlaying }),
  setBufferingState: (isBuffering) => set({ isBuffering }),
  setError: (errorMessage) => set({ errorMessage }),
  setTimeFromElement: (currentTimeSec, durationSec) => set({ currentTimeSec, durationSec }),
  setActiveTrackState: (activeItem, queue, activeChapterIndex) =>
    set({
      activeItem,
      queue,
      activeChapterIndex,
      errorMessage: null,
    }),
  reset: () =>
    set({
      activeItem: null,
      queue: [],
      activeChapterIndex: 0,
      shuffle: readStoredShuffle(),
      shuffleSession: null,
      isPlaying: false,
      isBuffering: false,
      errorMessage: null,
      playbackRate: 1,
      autoNext: true,
      sleepMode: 'off',
      sleepEndsAtMs: null,
      expanded: false,
      currentTimeSec: 0,
      durationSec: 0,
    }),
}));
