import { create } from 'zustand';
import type {
  CompletionState,
  LibraryItem,
  PlaybackProgress,
  Playlist,
  TrackChapter,
} from '../types/media';
import {
  deleteItem,
  deletePlaylist,
  listAllProgress,
  listChaptersByItem,
  listItems,
  listPlaylists,
  savePlaylist,
  saveProgress,
  updateItem,
} from '../lib/storage/db';
import { deleteOpfsDir } from '../lib/storage/opfs-client';

interface LibraryState {
  items: LibraryItem[];
  chaptersByItem: Map<string, TrackChapter[]>;
  progressByItem: Map<string, PlaybackProgress>;
  playlists: Playlist[];
  loaded: boolean;
  loadLibrary: () => Promise<void>;
  removeItem: (itemId: string) => Promise<void>;
  setCompletionState: (itemId: string, state: CompletionState) => Promise<void>;
  persistProgress: (progress: PlaybackProgress) => Promise<void>;
  createPlaylist: (name: string, description?: string) => Promise<Playlist>;
  addChapterToPlaylist: (playlistId: string, chapterId: string) => Promise<void>;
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
    await deleteItem(itemId);
    await deleteOpfsDir(`books/${itemId}`).catch(() => {});
    await get().loadLibrary();
  },

  setCompletionState: async (itemId, completionState) => {
    const existing = get().items.find((i) => i.id === itemId);
    if (!existing) return;
    const updated: LibraryItem = {
      ...existing,
      completionState,
      updatedAt: Date.now(),
    };
    await updateItem(updated);
    if (completionState === 'not_started') {
      const prog = get().progressByItem.get(itemId);
      if (prog) {
        const firstCh = get().chaptersByItem.get(itemId)?.[0];
        if (firstCh) {
          await saveProgress({
            ...prog,
            chapterId: firstCh.id,
            chapterNumber: firstCh.chapterNumber,
            positionSec: firstCh.startTimeSec ?? 0,
            completedChapterIds: [],
            updatedAt: Date.now(),
          });
        }
      }
    }
    await get().loadLibrary();
  },

  persistProgress: async (progress) => {
    await saveProgress(progress);
    const nextMap = new Map(get().progressByItem);
    nextMap.set(progress.itemId, progress);

    const existing = get().items.find((i) => i.id === progress.itemId);
    if (existing && existing.completionState === 'not_started' && progress.positionSec > 1) {
      const updatedItem: LibraryItem = {
        ...existing,
        completionState: 'in_progress',
        updatedAt: Date.now(),
      };
      await updateItem(updatedItem);
      set({
        progressByItem: nextMap,
        items: get().items.map((i) => (i.id === updatedItem.id ? updatedItem : i)),
      });
      return;
    }

    set({ progressByItem: nextMap });
  },

  createPlaylist: async (name, description = '') => {
    const now = Date.now();
    const playlist: Playlist = {
      id: crypto.randomUUID(),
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

  addChapterToPlaylist: async (playlistId, chapterId) => {
    const playlist = get().playlists.find((p) => p.id === playlistId);
    if (!playlist) return;
    if (playlist.chapterIds.includes(chapterId)) return;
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
