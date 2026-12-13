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
import { deleteOpfsDir } from '../lib/storage/opfs-client';
import type {
  CompletionState,
  LibraryItem,
  PlaybackProgress,
  Playlist,
  TrackChapter,
} from '../types/media';
import { usePlayerStore } from './player-store';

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
    const existing = get().items.find((i) => i.id === itemId);
    if (!existing) return;
    const updated: LibraryItem = {
      ...existing,
      completionState,
      updatedAt: Date.now(),
    };
    await updateItem(updated);
    if (completionState === 'not_started') {
      await deleteProgress(itemId);
    }
    await get().loadLibrary();
  },

  persistProgress: async (progress) => {
    const existing = get().items.find((i) => i.id === progress.itemId);
    if (!existing) return;

    await saveProgress(progress);
    const nextMap = new Map(get().progressByItem);
    nextMap.set(progress.itemId, progress);

    if (existing.completionState === 'not_started' && progress.positionSec > 1) {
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
