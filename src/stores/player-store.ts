import { create } from 'zustand';
import type { LibraryItem, TrackChapter } from '../types/media';
import { computeSleepEndsAt, type SleepTimerMode } from '../lib/player/sleep-timer';

export interface PlayerMediaActions {
  playBook: (item: LibraryItem, chapters: TrackChapter[], startChapter?: TrackChapter, resumeSec?: number) => Promise<void>;
  togglePlayPause: () => Promise<void>;
  seekTo: (seconds: number) => void;
  seekBy: (deltaSeconds: number) => void;
  nextChapter: () => Promise<void>;
  prevChapter: () => Promise<void>;
  selectChapterIndex: (index: number) => Promise<void>;
  setPlaybackRate: (rate: number) => void;
  requestPiP: () => Promise<void>;
  stopAndClear: () => void;
}

interface PlayerState {
  activeItem: LibraryItem | null;
  queue: TrackChapter[];
  activeChapterIndex: number;
  isPlaying: boolean;
  isBuffering: boolean;
  errorMessage: string | null;
  playbackRate: number;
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
  setSleepMode: (mode: SleepTimerMode) => void;
  setPlaybackRateState: (rate: number) => void;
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
  actions: null,

  setActions: (actions) => set({ actions }),
  setExpanded: (expanded) => set({ expanded }),
  setAutoNext: (autoNext) => set({ autoNext }),
  setSleepMode: (sleepMode) =>
    set({
      sleepMode,
      sleepEndsAtMs: computeSleepEndsAt(sleepMode, Date.now()),
    }),
  setPlaybackRateState: (playbackRate) => {
    set({ playbackRate });
    get().actions?.setPlaybackRate(playbackRate);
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
