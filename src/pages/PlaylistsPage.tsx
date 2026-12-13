import {
  ArrowDown,
  ArrowUp,
  Check,
  ListMusic,
  Pencil,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { formatTimestamp } from '../lib/library/filters';
import { useLibraryStore } from '../stores/library-store';
import type { LibraryItem, TrackChapter } from '../types/media';

interface PlaylistsPageProps {
  onOpenBook: (itemId: string) => void;
  onPlayChapter?: (item: LibraryItem, chapter: TrackChapter, queueChapters?: TrackChapter[]) => void;
}

export function PlaylistsPage({ onOpenBook, onPlayChapter }: PlaylistsPageProps) {
  const playlists = useLibraryStore((s) => s.playlists);
  const items = useLibraryStore((s) => s.items);
  const chaptersByItem = useLibraryStore((s) => s.chaptersByItem);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const renamePlaylist = useLibraryStore((s) => s.renamePlaylist);
  const removePlaylist = useLibraryStore((s) => s.removePlaylist);
  const reorderPlaylistTrack = useLibraryStore((s) => s.reorderPlaylistTrack);
  const removeChapterFromPlaylist = useLibraryStore((s) => s.removeChapterFromPlaylist);

  const [name, setName] = useState('');
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const chapterLookup = new Map<string, { item: LibraryItem; chapter: TrackChapter }>();
  for (const item of items) {
    const chs = chaptersByItem.get(item.id) ?? [];
    for (const ch of chs) {
      chapterLookup.set(ch.id, { item, chapter: ch });
    }
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await createPlaylist(name);
    setName('');
  }

  async function handleSaveRename(playlistId: string) {
    await renamePlaylist(playlistId, editingName);
    setEditingPlaylistId(null);
    setEditingName('');
  }

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Playlists</h1>
        <p className="text-sm text-text-secondary">
          Group chapters or podcast episodes into custom listening queues.
        </p>
      </div>

      <form onSubmit={(e) => void handleCreate(e)} className="flex max-w-lg gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New playlist name (e.g. Commute Mix)"
          className="min-h-11 flex-1 rounded-full border border-line bg-surface px-4 text-sm text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-accent px-5 text-sm font-semibold text-on-accent hover:bg-accent-hover"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Create Playlist</span>
        </button>
      </form>

      {playlists.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-6 text-sm text-text-secondary">
          No playlists yet. Create one above, then add chapters from any book detail page.
        </div>
      ) : (
        <div className="space-y-4">
          {playlists.map((playlist) => {
            const resolvedTracks = playlist.chapterIds
              .map((id) => chapterLookup.get(id))
              .filter((v): v is { item: LibraryItem; chapter: TrackChapter } => Boolean(v));
            const first = resolvedTracks[0];
            const isEditing = editingPlaylistId === playlist.id;

            return (
              <div
                key={playlist.id}
                className="space-y-3 rounded-2xl border border-line bg-surface p-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-hover text-accent">
                      <ListMusic className="h-5 w-5" aria-hidden="true" />
                    </div>
                    {isEditing ? (
                      <div className="flex flex-1 items-center gap-2">
                        <input
                          aria-label="Edit playlist name"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          className="min-h-11 flex-1 rounded-lg border border-line bg-base px-3 text-sm text-text-primary"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveRename(playlist.id)}
                          aria-label="Save name"
                          className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-accent text-on-accent hover:bg-accent-hover"
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <div className="min-w-0">
                        <h2 className="truncate font-semibold">{playlist.name}</h2>
                        <p className="text-xs text-text-secondary">
                          {resolvedTracks.length} tracks
                        </p>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {first && onPlayChapter ? (
                      <button
                        type="button"
                        onClick={() =>
                          onPlayChapter(
                            first.item,
                            first.chapter,
                            resolvedTracks.map((t) => t.chapter),
                          )
                        }
                        aria-label={`Play ${playlist.name}`}
                        className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-accent text-on-accent hover:bg-accent-hover"
                      >
                        <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
                      </button>
                    ) : null}
                    {!isEditing ? (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPlaylistId(playlist.id);
                          setEditingName(playlist.name);
                        }}
                        aria-label={`Rename playlist ${playlist.name}`}
                        className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void removePlaylist(playlist.id)}
                      aria-label={`Delete playlist ${playlist.name}`}
                      className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-danger-icon"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {resolvedTracks.length > 0 ? (
                  <div className="space-y-1">
                    {resolvedTracks.map(({ item, chapter }, idx) => (
                      <div
                        key={chapter.id}
                        className="flex items-center gap-1 rounded-lg bg-base/60 px-3 py-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onPlayChapter
                              ? onPlayChapter(
                                  item,
                                  chapter,
                                  resolvedTracks.map((t) => t.chapter),
                                )
                              : onOpenBook(item.id)
                          }
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate font-medium text-text-primary">{chapter.title}</p>
                          <p className="truncate text-text-secondary">
                            {item.title} · {item.author}
                          </p>
                        </button>
                        <span className="shrink-0 tabular-nums text-text-secondary">
                          {formatTimestamp(chapter.durationSec)}
                        </span>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => void reorderPlaylistTrack(playlist.id, idx, -1)}
                          aria-label={`Move ${chapter.title} up`}
                          className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary hover:text-text-primary disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === resolvedTracks.length - 1}
                          onClick={() => void reorderPlaylistTrack(playlist.id, idx, 1)}
                          aria-label={`Move ${chapter.title} down`}
                          className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary hover:text-text-primary disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeChapterFromPlaylist(playlist.id, chapter.id)}
                          aria-label={`Remove ${chapter.title} from playlist`}
                          className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary hover:text-danger-icon"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
