import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Film,
  ListPlus,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { BookCover } from '../components/library/BookCover';
import { formatDurationHuman, formatTimestamp } from '../lib/library/filters';
import { useLibraryStore } from '../stores/library-store';
import type { LibraryItem, TrackChapter } from '../types/media';

interface BookDetailPageProps {
  itemId: string;
  onBack: () => void;
  onPlayBook?: (item: LibraryItem, chapter?: TrackChapter) => void;
  onExportBookZip?: (item: LibraryItem) => void;
  onExportChapter?: (item: LibraryItem, chapter: TrackChapter) => void;
}

export function BookDetailPage({
  itemId,
  onBack,
  onPlayBook,
  onExportBookZip,
  onExportChapter,
}: BookDetailPageProps) {
  const item = useLibraryStore((s) => s.items.find((i) => i.id === itemId));
  const chapters = useLibraryStore((s) => s.chaptersByItem.get(itemId) ?? []);
  const progress = useLibraryStore((s) => s.progressByItem.get(itemId));
  const playlists = useLibraryStore((s) => s.playlists);
  const setCompletionState = useLibraryStore((s) => s.setCompletionState);
  const removeItem = useLibraryStore((s) => s.removeItem);
  const addChapterToPlaylist = useLibraryStore((s) => s.addChapterToPlaylist);

  const [playlistPickerChapterId, setPlaylistPickerChapterId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!item) {
    return (
      <section className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-11 items-center gap-2 text-sm text-text-secondary hover:text-text-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back</span>
        </button>
        <p className="text-sm text-text-secondary">Book not found.</p>
      </section>
    );
  }

  const isCompleted = item.completionState === 'completed';

  async function handleDelete() {
    if (!item) return;
    await removeItem(item.id);
    onBack();
  }

  return (
    <section className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-text-secondary hover:text-text-primary"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back</span>
      </button>

      <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
        <BookCover
          coverSource={item.coverSource}
          coverMimeType={item.coverMimeType}
          mediaCategory={item.mediaCategory}
          title={item.title}
          className="h-40 w-40 shrink-0 shadow-xl"
        />

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            {item.mediaCategory === 'podcast_video'
              ? 'Video Podcast'
              : item.mediaCategory === 'podcast_audio'
                ? 'Audio Podcast'
                : 'Audiobook'}
          </p>
          <h1 className="text-2xl font-bold tracking-tight md:text-4xl">{item.title}</h1>
          <p className="text-sm text-text-secondary">
            {item.author}
            {item.year ? ` · ${item.year}` : ''} · {item.chapterCount} chapters ·{' '}
            {formatDurationHuman(item.totalDurationSec)}
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => onPlayBook?.(item)}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-6 text-sm font-semibold text-black hover:bg-accent-hover"
            >
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>{progress ? 'Resume' : 'Play'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                void setCompletionState(item.id, isCompleted ? 'not_started' : 'completed')
              }
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/15 bg-surface px-4 text-xs font-semibold text-text-primary hover:bg-surface-hover"
            >
              {isCompleted ? (
                <>
                  <RotateCcw className="h-4 w-4 text-text-secondary" aria-hidden="true" />
                  <span>Reset Progress</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 text-accent" aria-hidden="true" />
                  <span>Mark Complete</span>
                </>
              )}
            </button>

            {onExportBookZip ? (
              <button
                type="button"
                onClick={() => onExportBookZip(item)}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/15 bg-surface px-4 text-xs font-semibold text-text-primary hover:bg-surface-hover"
              >
                <Download className="h-4 w-4 text-accent" aria-hidden="true" />
                <span>Export .zip</span>
              </button>
            ) : null}

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                aria-label="Delete book"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-white/15 bg-surface px-3 text-text-secondary hover:text-red-400"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleDelete()}
                className="min-h-11 rounded-full bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-500"
              >
                Confirm Delete
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <h2 className="text-lg font-bold">Chapters &amp; Episodes</h2>
        <div className="divide-y divide-white/5 rounded-2xl border border-white/10 bg-surface">
          {chapters.map((chapter) => {
            const isActive = progress?.chapterId === chapter.id;
            const isChDone =
              isCompleted || (progress?.completedChapterIds.includes(chapter.id) ?? false);

            return (
              <div key={chapter.id} className="space-y-2 px-4 py-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onPlayBook?.(item, chapter)}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span className="w-6 shrink-0 text-xs tabular-nums text-text-secondary">
                      {chapter.chapterNumber}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-sm font-medium ${
                          isActive ? 'text-accent' : 'text-text-primary'
                        }`}
                      >
                        {chapter.title}
                      </p>
                      <div className="flex items-center gap-2 text-xs text-text-secondary">
                        <span className="tabular-nums">{formatTimestamp(chapter.durationSec)}</span>
                        {chapter.hasVideo ? (
                          <span className="inline-flex items-center gap-1 text-accent">
                            <Film className="h-3 w-3" aria-hidden="true" />
                            Video
                          </span>
                        ) : null}
                        {isChDone ? (
                          <span className="inline-flex items-center gap-1 text-accent">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Done
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>

                  {playlists.length > 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setPlaylistPickerChapterId((curr) =>
                          curr === chapter.id ? null : chapter.id,
                        )
                      }
                      aria-label={`Add ${chapter.title} to playlist`}
                      className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-white/10 hover:text-text-primary"
                    >
                      <ListPlus className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}

                  {onExportChapter ? (
                    <button
                      type="button"
                      onClick={() => onExportChapter(item, chapter)}
                      aria-label={`Export ${chapter.title}`}
                      className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-white/10 hover:text-text-primary"
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                {playlistPickerChapterId === chapter.id ? (
                  <div className="flex flex-wrap gap-2 pl-9">
                    {playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => {
                          void addChapterToPlaylist(pl.id, chapter.id);
                          setPlaylistPickerChapterId(null);
                        }}
                        className="min-h-11 rounded-full bg-surface-hover px-3 text-xs font-medium text-text-primary hover:bg-accent hover:text-black"
                      >
                        + {pl.name}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
