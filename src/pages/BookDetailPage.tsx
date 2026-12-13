import {
  ArrowLeft,
  CheckCircle2,
  Clock,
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

const EMPTY_CHAPTERS: TrackChapter[] = [];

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
  const chapters = useLibraryStore((s) => s.chaptersByItem.get(itemId) ?? EMPTY_CHAPTERS);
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
          className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-text-secondary hover:bg-tint hover:text-text-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back</span>
        </button>
        <p className="text-sm text-text-secondary">Item not found.</p>
      </section>
    );
  }

  const isCompleted = item.completionState === 'completed';
  const categoryLabel =
    item.mediaCategory === 'podcast_video'
      ? 'Video Podcast'
      : item.mediaCategory === 'podcast_audio'
        ? 'Podcast'
        : item.mediaCategory === 'music'
          ? 'Music'
          : 'Audiobook';

  async function handleDelete() {
    if (!item) return;
    await removeItem(item.id);
    onBack();
  }

  return (
    <section className="space-y-5">
      {/* Spotify-Inspired Minimal Hero Header */}
      <div className="rounded-2xl bg-gradient-to-b from-tint-strong/70 via-surface/50 to-transparent p-4 sm:p-6">
        <button
          type="button"
          onClick={onBack}
          className="mb-4 inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-text-secondary transition-colors hover:bg-tint hover:text-text-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back</span>
        </button>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:gap-6">
          <BookCover
            coverSource={item.coverSource}
            coverMimeType={item.coverMimeType}
            mediaCategory={item.mediaCategory}
            title={item.title}
            className="h-36 w-36 shrink-0 shadow-2xl sm:h-44 sm:w-44"
          />

          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-text-secondary">
              {categoryLabel}
            </p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-4xl lg:text-5xl">
              {item.title}
            </h1>
            <p className="text-xs text-text-secondary sm:text-sm">
              <span className="font-medium text-text-primary">{item.author}</span>
              {item.year ? ` · ${item.year}` : ''} · {item.chapterCount}{' '}
              {item.mediaCategory === 'music' ? 'tracks' : 'chapters'} ·{' '}
              {formatDurationHuman(item.totalDurationSec)}
            </p>
          </div>
        </div>

        {/* Sleek Spotify Action Strip */}
        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onPlayBook?.(item)}
            aria-label={progress ? 'Resume' : 'Play'}
            className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-on-accent shadow-lg transition hover:scale-105 hover:bg-accent-hover"
          >
            <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() =>
              void setCompletionState(item.id, isCompleted ? 'not_started' : 'completed')
            }
            aria-label={isCompleted ? 'Reset Progress' : 'Mark Complete'}
            title={isCompleted ? 'Reset Progress' : 'Mark Complete'}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors hover:bg-tint ${
              isCompleted ? 'text-accent' : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {isCompleted ? (
              <>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Completed</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Mark Complete</span>
              </>
            )}
          </button>

          {onExportBookZip ? (
            <button
              type="button"
              onClick={() => onExportBookZip(item)}
              aria-label="Export .zip"
              title="Export .zip"
              className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-text-secondary transition-colors hover:bg-tint hover:text-text-primary"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Export .zip</span>
            </button>
          ) : null}

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label="Delete book"
              title="Delete"
              className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-tint hover:text-danger-icon"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleDelete()}
              className="h-8 rounded-full bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-500"
            >
              Confirm Delete
            </button>
          )}
        </div>
      </div>

      {item.narrator || item.description.trim() ? (
        <div className="rounded-xl border border-line bg-surface/70 px-4 py-3 text-xs leading-relaxed text-text-secondary">
          {item.narrator ? (
            <p className="font-medium text-text-primary">Narrated by {item.narrator}</p>
          ) : null}
          {item.description.trim() ? <p className="mt-1 max-w-prose">{item.description}</p> : null}
        </div>
      ) : null}

      {/* Minimal Spotify Tracklist Table (# | Title | Duration) */}
      <div>
        <div className="grid grid-cols-[1.75rem_1fr_auto] items-center gap-3 border-b border-line px-3 pb-2 text-[11px] font-medium uppercase tracking-wider text-text-secondary">
          <span className="text-center">#</span>
          <span>Title</span>
          <span className="flex items-center justify-end pr-1">
            <Clock className="h-3.5 w-3.5" aria-label="Duration" />
          </span>
        </div>

        <div className="mt-1 space-y-0.5">
          {chapters.map((chapter) => {
            const isActive = progress?.chapterId === chapter.id;
            const isChDone =
              isCompleted || (progress?.completedChapterIds.includes(chapter.id) ?? false);

            return (
              <div key={chapter.id} className="space-y-1.5">
                <div className="group grid grid-cols-[1.75rem_1fr_auto] items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-tint">
                  <button
                    type="button"
                    onClick={() => onPlayBook?.(item, chapter)}
                    className={`text-center text-xs tabular-nums ${
                      isActive ? 'font-bold text-accent' : 'text-text-secondary group-hover:text-text-primary'
                    }`}
                  >
                    {chapter.chapterNumber}
                  </button>

                  <button
                    type="button"
                    onClick={() => onPlayBook?.(item, chapter)}
                    className="min-w-0 text-left"
                  >
                    <p
                      className={`truncate text-sm font-medium ${
                        isActive ? 'text-accent' : 'text-text-primary'
                      }`}
                    >
                      {chapter.title}
                    </p>
                    {chapter.hasVideo || isChDone ? (
                      <div className="flex items-center gap-2 text-[11px] text-text-secondary">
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
                    ) : null}
                  </button>

                  <div className="flex items-center gap-1">
                    {playlists.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setPlaylistPickerChapterId((curr) =>
                            curr === chapter.id ? null : chapter.id,
                          )
                        }
                        aria-label={`Add ${chapter.title} to playlist`}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-text-secondary opacity-70 hover:bg-tint-strong hover:text-text-primary hover:opacity-100"
                      >
                        <ListPlus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : null}

                    {onExportChapter ? (
                      <button
                        type="button"
                        onClick={() => onExportChapter(item, chapter)}
                        aria-label={`Export ${chapter.title}`}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-text-secondary opacity-70 hover:bg-tint-strong hover:text-text-primary hover:opacity-100"
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : null}

                    <span className="w-12 text-right text-xs tabular-nums text-text-secondary">
                      {formatTimestamp(chapter.durationSec)}
                    </span>
                  </div>
                </div>

                {playlistPickerChapterId === chapter.id ? (
                  <div className="flex flex-wrap gap-1.5 pl-12 pb-1">
                    {playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => {
                          void addChapterToPlaylist(pl.id, chapter.id);
                          setPlaylistPickerChapterId(null);
                        }}
                        className="h-8 rounded-full bg-surface-hover px-3 text-xs font-medium text-text-primary hover:bg-accent hover:text-on-accent"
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
