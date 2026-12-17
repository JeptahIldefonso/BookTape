import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Film,
  ListPlus,
  MoreVertical,
  Play,
  RotateCcw,
  Shuffle,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useState } from 'react';
import { deleteBookAndPhysicalFiles } from '../lib/import/device-delete';
import { BookCover } from '../components/library/BookCover';
import {
  computeBookProgressSummary,
  formatDurationHuman,
  formatTimestamp,
} from '../lib/library/filters';
import { useLibraryStore } from '../stores/library-store';
import { usePlayerStore } from '../stores/player-store';
import type { LibraryItem, MediaCategory, TrackChapter } from '../types/media';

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
  const toggleChapterCompleted = useLibraryStore((s) => s.toggleChapterCompleted);
  const setMediaCategory = useLibraryStore((s) => s.setMediaCategory);
  const addChapterToPlaylist = useLibraryStore((s) => s.addChapterToPlaylist);

  const activeChapterId = usePlayerStore((s) =>
    s.activeItem?.id === itemId ? (s.queue[s.activeChapterIndex]?.id ?? null) : null,
  );
  const isPlayingNow = usePlayerStore((s) => s.isPlaying && s.activeItem?.id === itemId);
  const liveElapsedSec = usePlayerStore((s) =>
    s.activeItem?.id === itemId ? Math.floor(s.currentTimeSec) : -1,
  );

  const [playlistPickerChapterId, setPlaylistPickerChapterId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [musicMenuOpen, setMusicMenuOpen] = useState(false);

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

  const isMusic = item.mediaCategory === 'music';
  const isCompleted = !isMusic && item.completionState === 'completed';
  const liveState =
    activeChapterId && liveElapsedSec >= 0
      ? { chapterId: activeChapterId, elapsedSec: liveElapsedSec }
      : null;
  const summary = computeBookProgressSummary(item, chapters, progress, liveState);
  const unitPlural = isMusic ? 'tracks' : 'chapters';

  async function handleDelete() {
    if (!item || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteBookAndPhysicalFiles(item, chapters);
      onBack();
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Unable to delete file from device storage.',
      );
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  if (isMusic) {
    const firstChapter = chapters[0];
    return (
      <section className="space-y-4">
        {/* Compact Spotify-Style Music Header */}
        <div className="rounded-2xl bg-gradient-to-b from-tint-strong/70 via-surface/50 to-transparent p-3.5 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-text-secondary transition-colors hover:bg-tint hover:text-text-primary"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back</span>
            </button>

            <button
              type="button"
              onClick={() => setMusicMenuOpen((v) => !v)}
              aria-label="Track options"
              aria-expanded={musicMenuOpen}
              className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-tint hover:text-text-primary"
            >
              <MoreVertical className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {musicMenuOpen ? (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-xs">
              <span className="text-text-secondary">Category</span>
              <select
                aria-label="Media category"
                value={item.mediaCategory}
                onChange={(e) => {
                  void setMediaCategory(item.id, e.target.value as MediaCategory);
                  setMusicMenuOpen(false);
                }}
                className="min-h-8 rounded-full border border-line bg-canvas px-3 text-xs font-semibold text-text-primary focus:border-accent focus:outline-none"
              >
                <option value="music">Music</option>
                <option value="audiobook">Audiobook</option>
                <option value="podcast_audio">Audio Podcast</option>
                <option value="podcast_video">Video Podcast</option>
                <option value="video_knowledge">Video Knowledge</option>
              </select>
            </div>
          ) : null}

          <div className="flex items-center gap-3.5 sm:gap-4">
            <BookCover
              coverSource={item.coverSource}
              coverMimeType={item.coverMimeType}
              mediaCategory={item.mediaCategory}
              title={item.title}
              className="h-20 w-20 shrink-0 rounded-lg shadow-lg sm:h-24 sm:w-24"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <h1 className="line-clamp-2 text-lg font-bold tracking-tight text-text-primary sm:text-2xl">
                {item.title}
              </h1>
              <p className="truncate text-xs text-text-secondary sm:text-sm">
                <span className="font-medium text-text-primary">{item.author}</span>
                {item.year ? ` · ${item.year}` : ''}
                {item.totalDurationSec > 0 ? ` · ${formatDurationHuman(item.totalDurationSec)}` : ''}
              </p>
            </div>
          </div>

          {/* Clean Play / Shuffle / Playlist / Delete Action Bar */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onPlayBook?.(item)}
              aria-label="Play"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-on-accent shadow-md transition hover:scale-105 hover:bg-accent-hover"
            >
              <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
            </button>

            {chapters.length > 1 ? (
              <button
                type="button"
                onClick={() => void usePlayerStore.getState().actions?.playShuffled(item, chapters)}
                aria-label="Shuffle"
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-tint px-3.5 text-xs font-semibold text-text-primary transition-colors hover:bg-tint-strong"
              >
                <Shuffle className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                <span>Shuffle</span>
              </button>
            ) : null}

            {playlists.length > 0 && firstChapter ? (
              <button
                type="button"
                onClick={() =>
                  setPlaylistPickerChapterId((curr) =>
                    curr === firstChapter.id ? null : firstChapter.id,
                  )
                }
                aria-label={`Add ${item.title} to playlist`}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-tint px-3.5 text-xs font-semibold text-text-primary transition-colors hover:bg-tint-strong"
              >
                <ListPlus className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                <span>Add to playlist</span>
              </button>
            ) : null}

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => {
                  setDeleteError(null);
                  setConfirmDelete(true);
                }}
                aria-label="Delete book"
                title="Delete from device"
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-tint px-3 text-xs font-medium text-text-secondary transition-colors hover:bg-tint-strong hover:text-danger-icon"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Delete</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleDelete()}
                  className="h-9 rounded-full bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                >
                  {deleting ? 'Deleting…' : 'Confirm Delete'}
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmDelete(false)}
                  className="h-9 rounded-full border border-line bg-canvas px-3 text-xs font-medium text-text-primary hover:bg-tint"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>

          {playlistPickerChapterId && firstChapter ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => {
                    void addChapterToPlaylist(pl.id, firstChapter.id);
                    setPlaylistPickerChapterId(null);
                  }}
                  className="h-8 rounded-full bg-surface px-3 text-xs font-medium text-text-primary hover:bg-accent hover:text-on-accent"
                >
                  + {pl.name}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {deleteError ? (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-xl border border-warn-border bg-warn-bg px-3.5 py-2.5 text-xs text-warn-text"
          >
            <span>{deleteError}</span>
            <button
              type="button"
              onClick={() => setDeleteError(null)}
              className="shrink-0 font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {/* Clean Simple Track Row(s) */}
        <div className="space-y-0.5">
          {chapters.map((chapter) => {
            const isPlayingThis = activeChapterId === chapter.id;
            return (
              <button
                key={chapter.id}
                type="button"
                onClick={() => onPlayBook?.(item, chapter)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                  isPlayingThis ? 'bg-accent/10' : 'hover:bg-tint'
                }`}
              >
                <span
                  className={`w-6 shrink-0 text-center text-xs tabular-nums ${
                    isPlayingThis ? 'font-bold text-accent' : 'text-text-secondary'
                  }`}
                >
                  {isPlayingThis && isPlayingNow ? (
                    <Volume2 className="mx-auto h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  ) : (
                    chapter.chapterNumber
                  )}
                </span>
                <span
                  className={`min-w-0 flex-1 truncate text-sm font-medium ${
                    isPlayingThis ? 'text-accent' : 'text-text-primary'
                  }`}
                >
                  {chapter.title}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-text-secondary">
                  {formatTimestamp(chapter.durationSec)}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    );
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
            <select
              aria-label="Media category"
              value={item.mediaCategory}
              onChange={(e) => void setMediaCategory(item.id, e.target.value as MediaCategory)}
              className="inline-block rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-widest text-text-secondary transition-colors hover:text-text-primary focus:border-accent focus:outline-none"
            >
              <option value="audiobook">Audiobook</option>
              <option value="music">Music</option>
              <option value="podcast_audio">Audio Podcast</option>
              <option value="podcast_video">Video Podcast</option>
              <option value="video_knowledge">Video Knowledge</option>
            </select>
            <h1 className="text-2xl font-bold tracking-tight sm:text-4xl lg:text-5xl">
              {item.title}
            </h1>
            <p className="text-xs text-text-secondary sm:text-sm">
              <span className="font-medium text-text-primary">{item.author}</span>
              {item.narrator ? ` · Read by ${item.narrator}` : ''}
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

          {!isMusic ? (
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
          ) : null}

          {!isMusic && onExportBookZip ? (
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
              onClick={() => {
                setDeleteError(null);
                setConfirmDelete(true);
              }}
              aria-label="Delete book"
              title="Delete"
              className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-tint hover:text-danger-icon"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDelete()}
              className="h-8 rounded-full bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
            >
              {deleting ? 'Deleting…' : 'Confirm Delete'}
            </button>
          )}
        </div>

        {deleteError ? (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-warn-border bg-warn-bg px-3.5 py-2.5 text-xs text-warn-text"
          >
            {deleteError}
          </div>
        ) : null}

        {!isMusic && chapters.length > 0 ? (
          <div
            data-testid="book-progress-panel"
            className="mt-5 space-y-3 rounded-xl border border-line bg-surface/80 p-3.5 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    summary.isCompleted
                      ? 'bg-accent text-on-accent'
                      : summary.overallFraction > 0 || summary.completedChaptersCount > 0
                        ? 'bg-accent/15 text-accent'
                        : 'bg-tint text-text-secondary'
                  }`}
                >
                  {summary.isCompleted ? (
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  ) : null}
                  <span>
                    {summary.isCompleted
                      ? 'Completed'
                      : summary.overallFraction > 0 || summary.completedChaptersCount > 0
                        ? 'In Progress'
                        : 'Not Started'}
                  </span>
                </span>
                <span className="font-semibold text-text-primary tabular-nums">
                  {summary.overallPct}% complete
                </span>
                <span className="text-text-secondary tabular-nums">
                  · {summary.completedChaptersCount} of {summary.totalChapters} {unitPlural} done
                </span>
              </div>

              <span className="text-[11px] text-text-secondary tabular-nums">
                {summary.isCompleted
                  ? `${formatDurationHuman(summary.totalDurationSec)} finished`
                  : `${formatDurationHuman(summary.listenedSec)} listened · ${formatDurationHuman(summary.remainingSec)} left`}
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="Overall progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={summary.overallPct}
              className="h-2 w-full overflow-hidden rounded-full bg-tint-strong"
            >
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-300"
                style={{ width: `${summary.overallPct}%` }}
              />
            </div>

            <div
              role="status"
              data-testid="book-continue-notice"
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-line/70 bg-tint/50 px-3 py-2 text-xs"
            >
              {summary.isCompleted ? (
                <p className="text-text-secondary">
                  All {summary.totalChapters} {unitPlural} finished. Replay any chapter below or
                  reset progress above.
                </p>
              ) : summary.continueChapter ? (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                      {activeChapterId === summary.continueChapter.id
                        ? isPlayingNow
                          ? 'Now Playing'
                          : 'Paused Here'
                        : summary.continueOffsetSec > 0 || summary.completedChaptersCount > 0
                          ? 'Up Next to Continue'
                          : 'Start Listening'}
                    </p>
                    <p className="truncate font-medium text-text-primary">
                      Ch. {summary.continueChapter.chapterNumber} · {summary.continueChapter.title}
                    </p>
                    <p className="text-[11px] text-text-secondary tabular-nums">
                      {summary.continueOffsetSec > 0
                        ? `Resume at ${formatTimestamp(summary.continueOffsetSec)} · ${formatDurationHuman(summary.continueRemainingSec)} left in chapter`
                        : `${formatDurationHuman(summary.continueRemainingSec)} in chapter`}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onPlayBook?.(item, summary.continueChapter ?? undefined)}
                    aria-label={`Continue ${summary.continueChapter.title}`}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>
                      {summary.continueOffsetSec > 0 || summary.completedChaptersCount > 0
                        ? `Continue Ch. ${summary.continueChapter.chapterNumber}`
                        : `Start Ch. ${summary.continueChapter.chapterNumber}`}
                    </span>
                  </button>
                </>
              ) : null}
            </div>
          </div>
        ) : null}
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
            const detail = summary.byChapterId.get(chapter.id);
            const isChDone = !isMusic && (detail?.isDone ?? false);
            const isPlayingThis = activeChapterId === chapter.id;
            const isContinueTarget =
              !isMusic && !summary.isCompleted && summary.continueChapter?.id === chapter.id;
            const chPct = isMusic ? 0 : Math.round((detail?.fraction ?? 0) * 100);
            const chElapsedSec = detail?.elapsedSec ?? 0;
            const chRemainingSec = detail?.remainingSec ?? chapter.durationSec;

            return (
              <div key={chapter.id} className="space-y-1.5">
                <div
                  className={`group grid grid-cols-[1.75rem_1fr_auto] items-center gap-3 rounded-lg px-3 py-2 transition-colors ${
                    isPlayingThis || isContinueTarget
                      ? 'border border-accent/25 bg-accent/10'
                      : 'hover:bg-tint'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onPlayBook?.(item, chapter)}
                    aria-label={`Play ${chapter.title}`}
                    className={`flex items-center justify-center text-xs tabular-nums ${
                      isPlayingThis || isContinueTarget || isChDone
                        ? 'font-bold text-accent'
                        : 'text-text-secondary group-hover:text-text-primary'
                    }`}
                  >
                    {isPlayingThis && isPlayingNow ? (
                      <Volume2 className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                    ) : isChDone ? (
                      <Check className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                    ) : (
                      chapter.chapterNumber
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onPlayBook?.(item, chapter)}
                    className="min-w-0 text-left"
                  >
                    <p
                      className={`truncate text-sm font-medium ${
                        isPlayingThis || isContinueTarget
                          ? 'text-accent'
                          : isChDone
                            ? 'text-text-secondary'
                            : 'text-text-primary'
                      }`}
                    >
                      {chapter.title}
                    </p>

                    {chapter.hasVideo || isChDone || isPlayingThis || isContinueTarget || chPct > 0 ? (
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-text-secondary">
                        {isPlayingThis ? (
                          <span className="font-semibold text-accent tabular-nums">
                            {isPlayingNow ? 'Playing now' : 'Paused'} ·{' '}
                            {formatTimestamp(chElapsedSec)}
                          </span>
                        ) : isContinueTarget ? (
                          <span className="font-semibold text-accent tabular-nums">
                            {chElapsedSec > 0
                              ? `Continue · ${formatTimestamp(chElapsedSec)}`
                              : 'Continue next'}
                          </span>
                        ) : isChDone ? (
                          <span className="font-medium text-accent">Done</span>
                        ) : null}

                        {!isChDone && chPct > 0 ? (
                          <span className="tabular-nums">
                            {chPct}% · {formatDurationHuman(chRemainingSec)} left
                          </span>
                        ) : null}

                        {chapter.hasVideo ? (
                          <span className="inline-flex items-center gap-1 text-accent">
                            <Film className="h-3 w-3" aria-hidden="true" />
                            Video
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {isChDone || chPct > 0 ? (
                      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-tint-strong">
                        <div
                          className={`h-full rounded-full transition-[width] duration-300 ${
                            isChDone ? 'bg-accent/70' : 'bg-accent'
                          }`}
                          style={{ width: `${chPct}%` }}
                        />
                      </div>
                    ) : null}
                  </button>

                  <div className="flex items-center gap-1">
                    {!isMusic ? (
                      <button
                        type="button"
                        onClick={() => void toggleChapterCompleted(item.id, chapter.id)}
                        aria-label={
                          isChDone
                            ? `Mark ${chapter.title} not done`
                            : `Mark ${chapter.title} done`
                        }
                        title={isChDone ? 'Mark chapter incomplete' : 'Mark chapter done'}
                        className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                          isChDone
                            ? 'text-accent hover:bg-tint-strong'
                            : 'text-text-secondary opacity-70 hover:bg-tint-strong hover:text-text-primary hover:opacity-100'
                        }`}
                      >
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : null}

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
                        aria-label={`Save ${chapter.title} to Downloads`}
                        title="Save MP3 + Cover to Downloads"
                        className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary opacity-80 hover:bg-tint-strong hover:text-accent hover:opacity-100"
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
