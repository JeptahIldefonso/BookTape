import { Check, Film, Play } from 'lucide-react';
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
    <article className="editorial-card group relative flex flex-col p-2.5 transition-colors duration-150 hover:bg-surface-hover">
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
            className="aspect-square w-full rounded-[8px]"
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
            className="absolute bottom-2 right-2 flex h-10 w-10 items-center justify-center rounded-full bg-accent text-on-accent transition-colors duration-150 hover:bg-accent-hover md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
          >
            <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
          </button>
        ) : null}

        {item.mediaCategory === 'podcast_video' || chapters.some((c) => c.hasVideo) ? (
          <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-badge px-2 py-0.5 font-mono text-[10px] font-medium text-on-badge">
            <Film className="h-3 w-3" aria-hidden="true" />
            Video
          </span>
        ) : null}
      </div>

      <button
        type="button"
        onClick={() => onOpen(item.id)}
        className="mt-2.5 flex flex-1 flex-col text-left"
      >
        <h3 className="line-clamp-1 text-sm font-medium text-text-primary">{item.title}</h3>
        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-text-secondary">
          <span className="truncate">{item.author}</span>
          {item.year ? <span className="shrink-0 font-mono tabular-nums">· {item.year}</span> : null}
        </p>
        {item.narrator ? (
          <p className="truncate text-[11px] text-text-muted">Read by {item.narrator}</p>
        ) : null}
        <div className="mt-1 flex items-center justify-between font-mono text-[11px] tabular-nums text-text-muted">
          <span>
            {item.chapterCount} ch · {formatDurationHuman(item.totalDurationSec)}
          </span>
          {item.completionState === 'completed' ? (
            <span className="inline-flex items-center gap-0.5 font-sans font-medium text-success-text">
              <Check className="h-3 w-3" aria-hidden="true" />
              Done
            </span>
          ) : null}
        </div>
      </button>

      {fraction > 0 && item.completionState !== 'completed' ? (
        <div className="mt-2 h-0.5 w-full overflow-hidden rounded-full bg-tint-strong">
          <div className="h-full bg-accent" style={{ width: `${Math.round(fraction * 100)}%` }} />
        </div>
      ) : null}
    </article>
  );
}
