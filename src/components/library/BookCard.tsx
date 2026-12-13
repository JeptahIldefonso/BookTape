import { CheckCircle2, Film, Play } from 'lucide-react';
import { computeItemFraction, formatDurationHuman } from '../../lib/library/filters';
import type { LibraryItem, PlaybackProgress, TrackChapter } from '../../types/media';
import { BookCover } from './BookCover';

interface BookCardProps {
  item: LibraryItem;
  chapters: ReadonlyArray<TrackChapter>;
  progress?: PlaybackProgress;
  onOpen: (itemId: string) => void;
  onPlay?: (itemId: string) => void;
}

export function BookCard({ item, chapters, progress, onOpen, onPlay }: BookCardProps) {
  const fraction = computeItemFraction(item, chapters, progress);

  return (
    <article className="group relative flex flex-col rounded-xl bg-surface p-3 transition hover:bg-surface-hover">
      <div className="relative">
        <button
          type="button"
          onClick={() => onOpen(item.id)}
          className="block w-full text-left focus:outline-none"
        >
          <BookCover
            coverSource={item.coverSource}
            coverMimeType={item.coverMimeType}
            mediaCategory={item.mediaCategory}
            title={item.title}
          />
        </button>

        {onPlay ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPlay(item.id);
            }}
            aria-label={`Play ${item.title}`}
            className="absolute bottom-2 right-2 flex min-h-11 min-w-11 items-center justify-center rounded-full bg-accent text-black shadow-lg transition hover:scale-105 hover:bg-accent-hover md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
          >
            <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
          </button>
        ) : null}

        {item.completionState === 'completed' ? (
          <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/80 px-2 py-0.5 text-[11px] font-semibold text-accent">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Done
          </span>
        ) : null}

        {item.mediaCategory === 'podcast_video' ? (
          <span className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-black/80 px-2 py-0.5 text-[11px] font-medium text-text-primary">
            <Film className="h-3 w-3 text-accent" aria-hidden="true" />
            Video
          </span>
        ) : null}
      </div>

      <button
        type="button"
        onClick={() => onOpen(item.id)}
        className="mt-3 flex flex-1 flex-col text-left"
      >
        <h3 className="line-clamp-2 text-sm font-semibold text-text-primary">{item.title}</h3>
        <p className="mt-1 truncate text-xs text-text-secondary">
          {item.author}
          {item.year ? ` · ${item.year}` : ''}
        </p>
        <div className="mt-2 flex items-center justify-between text-[11px] tabular-nums text-text-secondary">
          <span>{item.chapterCount} ch</span>
          <span>{formatDurationHuman(item.totalDurationSec)}</span>
        </div>
      </button>

      {fraction > 0 && item.completionState !== 'completed' ? (
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/10">
          <div className="h-full bg-accent" style={{ width: `${Math.round(fraction * 100)}%` }} />
        </div>
      ) : null}
    </article>
  );
}
