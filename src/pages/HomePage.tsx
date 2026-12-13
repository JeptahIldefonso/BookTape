import { Play, Upload } from 'lucide-react';
import { BookCard } from '../components/library/BookCard';
import { BookCover } from '../components/library/BookCover';
import {
  computeItemFraction,
  filterLibraryItems,
  formatDurationHuman,
  formatTimestamp,
} from '../lib/library/filters';
import { useLibraryStore } from '../stores/library-store';

interface HomePageProps {
  onOpenBook: (itemId: string) => void;
  onOpenImport: () => void;
  onPlayBook?: (itemId: string) => void;
}

export function HomePage({ onOpenBook, onOpenImport, onPlayBook }: HomePageProps) {
  const items = useLibraryStore((s) => s.items);
  const chaptersByItem = useLibraryStore((s) => s.chaptersByItem);
  const progressByItem = useLibraryStore((s) => s.progressByItem);

  const continueItems = filterLibraryItems(items, progressByItem, chaptersByItem, {
    category: 'all',
    progress: 'continue',
    author: 'all',
    year: 'all',
    query: '',
  });

  const unfinishedItems = filterLibraryItems(items, progressByItem, chaptersByItem, {
    category: 'all',
    progress: 'in_progress',
    author: 'all',
    year: 'all',
    query: '',
  });

  const completedItems = filterLibraryItems(items, progressByItem, chaptersByItem, {
    category: 'all',
    progress: 'completed',
    author: 'all',
    year: 'all',
    query: '',
  });

  if (items.length === 0) {
    return (
      <section className="space-y-6">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Books on Port</h1>
          <p className="max-w-xl text-sm text-text-secondary">
            Import your `.zip` audiobooks, chapter `.mp3`/`.m4a`/`.m4b` files, or `.mp4` video
            podcasts for fast offline listening on phone and desktop.
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-6">
          <h2 className="text-lg font-semibold">No audiobooks imported yet</h2>
          <p className="mt-1 text-sm text-text-secondary">
            Import free `.zip` books or individual audio/video files directly from your device.
          </p>
          <button
            type="button"
            onClick={onOpenImport}
            className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-on-accent transition hover:bg-accent-hover"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>Import Audiobooks</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Books on Port</h1>
      </div>

      {continueItems.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Continue Listening</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {continueItems.slice(0, 4).map((item) => {
              const prog = progressByItem.get(item.id);
              const chapters = chaptersByItem.get(item.id) ?? [];
              const activeChapter = chapters.find((c) => c.id === prog?.chapterId);
              const pct = Math.round(computeItemFraction(item, chapters, prog) * 100);

              return (
                <div
                  key={item.id}
                  className="flex items-center gap-3 rounded-xl bg-surface p-3 transition hover:bg-surface-hover"
                >
                  <button
                    type="button"
                    onClick={() => onOpenBook(item.id)}
                    className="h-16 w-16 shrink-0"
                  >
                    <BookCover
                      coverSource={item.coverSource}
                      coverMimeType={item.coverMimeType}
                      mediaCategory={item.mediaCategory}
                      title={item.title}
                      className="h-16 w-16"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenBook(item.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-sm font-semibold">{item.title}</p>
                    <p className="truncate text-xs text-text-secondary">
                      {activeChapter
                        ? `Ch. ${activeChapter.chapterNumber}: ${activeChapter.title}`
                        : item.author}
                    </p>
                    <div className="mt-1.5 flex items-center gap-2 text-[11px] tabular-nums text-text-secondary">
                      <span>{prog ? formatTimestamp(prog.positionSec) : '00:00'}</span>
                      <span>·</span>
                      <span>{pct}% complete</span>
                      <span>·</span>
                      <span>{formatDurationHuman(item.totalDurationSec)} total</span>
                    </div>
                  </button>
                  {onPlayBook ? (
                    <button
                      type="button"
                      onClick={() => onPlayBook(item.id)}
                      aria-label={`Resume ${item.title}`}
                      className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent hover:bg-accent-hover"
                    >
                      <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Recently Imported</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {items.slice(0, 10).map((item) => (
            <BookCard
              key={item.id}
              item={item}
              chapters={chaptersByItem.get(item.id) ?? []}
              progress={progressByItem.get(item.id)}
              onOpen={onOpenBook}
              onPlay={onPlayBook}
            />
          ))}
        </div>
      </section>

      {unfinishedItems.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Unfinished</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {unfinishedItems.map((item) => (
              <BookCard
                key={item.id}
                item={item}
                chapters={chaptersByItem.get(item.id) ?? []}
                progress={progressByItem.get(item.id)}
                onOpen={onOpenBook}
                onPlay={onPlayBook}
              />
            ))}
          </div>
        </section>
      ) : null}

      {completedItems.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Completed</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {completedItems.map((item) => (
              <BookCard
                key={item.id}
                item={item}
                chapters={chaptersByItem.get(item.id) ?? []}
                progress={progressByItem.get(item.id)}
                onOpen={onOpenBook}
                onPlay={onPlayBook}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
