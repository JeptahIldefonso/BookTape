import { create } from 'zustand';
import {
  deleteItem,
  deletePlaylist,
  deleteProgress,
  listAllProgress,
  listChaptersByItem,
  listItems,
  listPlaylists,
  savePlaylist,
  saveProgress,
  updateItem,
} from '../lib/storage/db';
import { createSafeId } from '../lib/storage/id';
import { deleteOpfsDir } from '../lib/storage/opfs-client';
import type {
  CompletionState,
  LibraryItem,
  MediaCategory,
  PlaybackProgress,
  Playlist,
  TrackChapter,
} from '../types/media';
import { usePlayerStore } from './player-store';

const itemWriteQueues = new Map<string, Promise<void>>();

function enqueueItemWrite(itemId: string, task: () => Promise<void>): Promise<void> {
  const prev = itemWriteQueues.get(itemId) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  itemWriteQueues.set(itemId, next);
  return next.finally(() => {
    if (itemWriteQueues.get(itemId) === next) {
      itemWriteQueues.delete(itemId);
    }
  });
}

interface LibraryState {
  items: LibraryItem[];
  chaptersByItem: Map<string, TrackChapter[]>;
  progressByItem: Map<string, PlaybackProgress>;
  playlists: Playlist[];
  loaded: boolean;
  loadLibrary: () => Promise<void>;
  removeItem: (itemId: string) => Promise<void>;
  setCompletionState: (itemId: string, state: CompletionState) => Promise<void>;
  toggleChapterCompleted: (itemId: string, chapterId: string) => Promise<void>;
  setMediaCategory: (itemId: string, category: MediaCategory) => Promise<void>;
  persistProgress: (progress: PlaybackProgress) => Promise<void>;
  createPlaylist: (name: string, description?: string) => Promise<Playlist>;
  renamePlaylist: (playlistId: string, name: string) => Promise<void>;
  addChapterToPlaylist: (playlistId: string, chapterId: string) => Promise<void>;
  reorderPlaylistTrack: (playlistId: string, index: number, delta: -1 | 1) => Promise<void>;
  removeChapterFromPlaylist: (playlistId: string, chapterId: string) => Promise<void>;
  removePlaylist: (playlistId: string) => Promise<void>;
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  items: [],
  chaptersByItem: new Map(),
  progressByItem: new Map(),
  playlists: [],
  loaded: false,

  loadLibrary: async () => {
    const [items, allProgress, playlists] = await Promise.all([
      listItems(),
      listAllProgress(),
      listPlaylists(),
    ]);

    const chapterEntries = await Promise.all(
      items.map(async (item) => [item.id, await listChaptersByItem(item.id)] as const),
    );

    const chaptersByItem = new Map<string, TrackChapter[]>(chapterEntries);
    const progressByItem = new Map<string, PlaybackProgress>(
      allProgress.map((p) => [p.itemId, p]),
    );

    set({
      items,
      chaptersByItem,
      progressByItem,
      playlists,
      loaded: true,
    });
  },

  removeItem: async (itemId) => {
    const player = usePlayerStore.getState();
    if (player.activeItem?.id === itemId || player.queue.some((c) => c.itemId === itemId)) {
      player.actions?.stopAndClear();
      player.reset();
    }

    await deleteItem(itemId);
    await deleteOpfsDir(`books/${itemId}`).catch(() => {});
    await get().loadLibrary();
  },

  setCompletionState: async (itemId, completionState) => {
    await enqueueItemWrite(itemId, async () => {
      const existing = get().items.find((i) => i.id === itemId);
      if (!existing) return;
      const now = Date.now();
      const updated: LibraryItem = {
        ...existing,
        completionState,
        updatedAt: now,
      };
      await updateItem(updated);
      if (completionState === 'not_started') {
        await deleteProgress(itemId);
      } else if (completionState === 'completed') {
        const chapters = get().chaptersByItem.get(itemId) ?? [];
        const lastChapter = chapters[chapters.length - 1];
        if (lastChapter) {
          const existingProgress = get().progressByItem.get(itemId);
          await saveProgress({
            itemId,
            chapterId: existingProgress?.chapterId ?? lastChapter.id,
            chapterNumber: existingProgress?.chapterNumber ?? lastChapter.chapterNumber,
            positionSec: existingProgress?.positionSec ?? lastChapter.durationSec,
            playbackRate: existingProgress?.playbackRate ?? 1,
            completedChapterIds: chapters.map((c) => c.id),
            updatedAt: now,
          });
        }
      }
      await get().loadLibrary();
    });
  },

  toggleChapterCompleted: async (itemId, chapterId) => {
    await enqueueItemWrite(itemId, async () => {
      const existing = get().items.find((i) => i.id === itemId);
      const chapters = get().chaptersByItem.get(itemId) ?? [];
      if (!existing || !chapters.some((c) => c.id === chapterId)) return;

      const now = Date.now();
      const existingProgress = get().progressByItem.get(itemId);
      const doneSet = new Set<string>(
        existing.completionState === 'completed'
          ? chapters.map((c) => c.id)
          : (existingProgress?.completedChapterIds ?? []),
      );

      if (doneSet.has(chapterId)) {
        doneSet.delete(chapterId);
      } else {
        doneSet.add(chapterId);
      }

      const nextCompletedChapterIds = chapters.filter((c) => doneSet.has(c.id)).map((c) => c.id);
      const allDone = chapters.length > 0 && nextCompletedChapterIds.length === chapters.length;
      const firstIncomplete = chapters.find((c) => !doneSet.has(c.id)) ?? chapters[0];
      if (!firstIncomplete) return;

      if (allDone) {
        const lastChapter = chapters[chapters.length - 1] ?? firstIncomplete;
        await updateItem({ ...existing, completionState: 'completed', updatedAt: now });
        await saveProgress({
          itemId,
          chapterId: existingProgress?.chapterId ?? lastChapter.id,
          chapterNumber: existingProgress?.chapterNumber ?? lastChapter.chapterNumber,
          positionSec: existingProgress?.positionSec ?? lastChapter.durationSec,
          playbackRate: existingProgress?.playbackRate ?? 1,
          completedChapterIds: nextCompletedChapterIds,
          updatedAt: now,
        });
        await get().loadLibrary();
        return;
      }

      if (
        nextCompletedChapterIds.length === 0 &&
        (!existingProgress || existingProgress.positionSec <= 1)
      ) {
        await updateItem({ ...existing, completionState: 'not_started', updatedAt: now });
        await deleteProgress(itemId);
        await get().loadLibrary();
        return;
      }

      const activeExistingChapter = existingProgress
        ? chapters.find((c) => c.id === existingProgress.chapterId)
        : undefined;
      const keepExistingTarget =
        activeExistingChapter && !doneSet.has(activeExistingChapter.id);
      const nextTargetChapter = keepExistingTarget ? activeExistingChapter : firstIncomplete;
      const nextPositionSec = keepExistingTarget
        ? (existingProgress?.positionSec ?? 0)
        : (nextTargetChapter.startTimeSec ?? 0);

      await updateItem({ ...existing, completionState: 'in_progress', updatedAt: now });
      await saveProgress({
        itemId,
        chapterId: nextTargetChapter.id,
        chapterNumber: nextTargetChapter.chapterNumber,
        positionSec: nextPositionSec,
        playbackRate: existingProgress?.playbackRate ?? 1,
        completedChapterIds: nextCompletedChapterIds,
        updatedAt: now,
      });
      await get().loadLibrary();
    });
  },

  setMediaCategory: async (itemId, mediaCategory) => {
    const existing = get().items.find((i) => i.id === itemId);
    if (!existing || existing.mediaCategory === mediaCategory) return;
    const updated: LibraryItem = {
      ...existing,
      mediaCategory,
      updatedAt: Date.now(),
    };
    await updateItem(updated);
    await get().loadLibrary();
  },

  persistProgress: async (progress) => {
    const existing = get().items.find((i) => i.id === progress.itemId);
    if (!existing) return;

    // Synchronously merge completed chapters and update Zustand immediately so
    // back-to-back pause/ended events during chapter transitions never drop done chapters.
    const prevProgress = get().progressByItem.get(progress.itemId);
    const mergedCompleted = Array.from(
      new Set([...(prevProgress?.completedChapterIds ?? []), ...progress.completedChapterIds]),
    );
    const mergedProgress: PlaybackProgress = {
      ...progress,
      completedChapterIds: mergedCompleted,
    };

    const nextMap = new Map(get().progressByItem);
    nextMap.set(progress.itemId, mergedProgress);

    let updatedItem: LibraryItem | null = null;
    if (
      existing.completionState === 'not_started' &&
      (mergedProgress.positionSec > 1 || mergedCompleted.length > 0)
    ) {
      updatedItem = {
        ...existing,
        completionState: 'in_progress',
        updatedAt: Date.now(),
      };
      set({
        progressByItem: nextMap,
        items: get().items.map((i) => (i.id === updatedItem!.id ? updatedItem! : i)),
      });
    } else {
      set({ progressByItem: nextMap });
    }

    await enqueueItemWrite(progress.itemId, async () => {
      if (!get().items.some((i) => i.id === progress.itemId)) return;
      await saveProgress(mergedProgress);
      if (updatedItem) {
        await updateItem(updatedItem);
      }
    });
  },

  createPlaylist: async (name, description = '') => {
    const now = Date.now();
    const playlist: Playlist = {
      id: createSafeId(),
      name: name.trim() || 'Untitled Playlist',
      description: description.trim(),
      chapterIds: [],
      createdAt: now,
      updatedAt: now,
    };
    await savePlaylist(playlist);
    set({ playlists: [playlist, ...get().playlists] });
    return playlist;
  },

  renamePlaylist: async (playlistId, name) => {
    const playlist = get().playlists.find((p) => p.id === playlistId);
    const trimmed = name.trim();
    if (!playlist || !trimmed) return;
    const updated: Playlist = {
      ...playlist,
      name: trimmed,
      updatedAt: Date.now(),
    };
    await savePlaylist(updated);
    set({
      playlists: get().playlists.map((p) => (p.id === playlistId ? updated : p)),
    });
  },

  addChapterToPlaylist: async (playlistId, chapterId) => {
    const playlist = get().playlists.find((p) => p.id === playlistId);
    if (!playlist || playlist.chapterIds.includes(chapterId)) return;
    const updated: Playlist = {
      ...playlist,
      chapterIds: [...playlist.chapterIds, chapterId],
      updatedAt: Date.now(),
    };
    await savePlaylist(updated);
    set({
      playlists: get().playlists.map((p) => (p.id === playlistId ? updated : p)),
    });
  },

  reorderPlaylistTrack: async (playlistId, index, delta) => {
    const playlist = get().playlists.find((p) => p.id === playlistId);
    if (!playlist) return;
    const target = index + delta;
    if (target < 0 || target >= playlist.chapterIds.length) return;
    const nextIds = [...playlist.chapterIds];
    const currentId = nextIds[index];
    const swapId = nextIds[target];
    if (!currentId || !swapId) return;
    nextIds[index] = swapId;
    nextIds[target] = currentId;

    const updated: Playlist = {
      ...playlist,
      chapterIds: nextIds,
      updatedAt: Date.now(),
    };
    await savePlaylist(updated);
    set({
      playlists: get().playlists.map((p) => (p.id === playlistId ? updated : p)),
    });
  },

  removeChapterFromPlaylist: async (playlistId, chapterId) => {
    const playlist = get().playlists.find((p) => p.id === playlistId);
    if (!playlist) return;
    const updated: Playlist = {
      ...playlist,
      chapterIds: playlist.chapterIds.filter((c) => c !== chapterId),
      updatedAt: Date.now(),
    };
    await savePlaylist(updated);
    set({
      playlists: get().playlists.map((p) => (p.id === playlistId ? updated : p)),
    });
  },

  removePlaylist: async (playlistId) => {
    await deletePlaylist(playlistId);
    set({ playlists: get().playlists.filter((p) => p.id !== playlistId) });
  },
}));
