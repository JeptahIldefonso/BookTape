import { Play, Upload } from 'lucide-react';
import { useState } from 'react';
import { BookCard } from '../components/library/BookCard';
import { BookCover } from '../components/library/BookCover';
import {
  computeItemFraction,
  filterLibraryItems,
  formatDurationHuman,
  formatTimestamp,
  type CategoryFilter,
} from '../lib/library/filters';
import { useLibraryStore } from '../stores/library-store';

interface HomePageProps {
  onOpenBook: (itemId: string) => void;
  onOpenImport: () => void;
  onPlayBook?: (itemId: string) => void;
}

const HOME_FILTER_CHIPS: ReadonlyArray<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'music', label: 'Music' },
  { id: 'podcasts', label: 'Podcasts' },
  { id: 'audiobook', label: 'Audiobooks' },
];

export function HomePage({ onOpenBook, onOpenImport, onPlayBook }: HomePageProps) {
  const [category, setCategory] = useState<CategoryFilter>('all');
  const items = useLibraryStore((s) => s.items);
  const chaptersByItem = useLibraryStore((s) => s.chaptersByItem);
  const progressByItem = useLibraryStore((s) => s.progressByItem);

  const visibleItems = filterLibraryItems(items, progressByItem, chaptersByItem, {
    category,
    progress: 'all',
    author: 'all',
    year: 'all',
    query: '',
  });

  const continueItems = filterLibraryItems(items, progressByItem, chaptersByItem, {
    category,
    progress: 'continue',
    author: 'all',
    year: 'all',
    query: '',
  });

  const unfinishedItems = filterLibraryItems(items, progressByItem, chaptersByItem, {
    category,
    progress: 'in_progress',
    author: 'all',
    year: 'all',
    query: '',
  });

  const completedItems = filterLibraryItems(items, progressByItem, chaptersByItem, {
    category,
    progress: 'completed',
    author: 'all',
    year: 'all',
    query: '',
  });

  const quickGridItems = visibleItems.slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Authentic Spotify Top Category Chip Bar + Clean Header */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Books on Port</h1>
        </div>

        <div
          role="tablist"
          aria-label="Filter home feed"
          className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-0.5"
        >
          {HOME_FILTER_CHIPS.map((chip) => {
            const active = category === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(chip.id)}
                className={`h-8 shrink-0 rounded-full px-3.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-accent text-on-accent'
                    : 'border border-line bg-surface text-text-primary hover:bg-surface-hover'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {items.length === 0 ? (
        <section className="rounded-2xl border border-line bg-surface p-6">
          <h2 className="text-lg font-semibold">No media imported yet</h2>
          <p className="mt-1 max-w-xl text-sm text-text-secondary">
            Import `.zip` audiobooks, `.mp3`/`.m4a`/`.m4b` albums, or `.mp4` podcasts directly from
            your device for offline playback.
          </p>
          <button
            type="button"
            onClick={onOpenImport}
            className="mt-4 inline-flex h-9 items-center gap-2 rounded-full bg-accent px-4 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Import Files</span>
          </button>
        </section>
      ) : visibleItems.length === 0 ? (
        <section className="rounded-2xl border border-line bg-surface p-5 text-sm text-text-secondary">
          <p>No {category === 'podcasts' ? 'podcasts' : category} imported yet.</p>
          <button
            type="button"
            onClick={onOpenImport}
            className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-semibold text-on-accent hover:bg-accent-hover"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Import Now</span>
          </button>
        </section>
      ) : (
        <>
          {/* Compact 2-column Spotify Quick Picks Tile Grid */}
          <section aria-label="Quick picks" className="grid grid-cols-2 gap-2 lg:grid-cols-3">
            {quickGridItems.map((item) => (
              <div
                key={item.id}
                className="group flex h-14 items-center overflow-hidden rounded-lg bg-surface/85 transition-colors hover:bg-surface-hover"
              >
                <button
                  type="button"
                  onClick={() => onOpenBook(item.id)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 pr-2 text-left"
                >
                  <BookCover
                    coverSource={item.coverSource}
                    coverMimeType={item.coverMimeType}
                    mediaCategory={item.mediaCategory}
                    title={item.title}
                    className="h-14 w-14 shrink-0 rounded-none"
                  />
                  <span className="line-clamp-2 min-w-0 text-xs font-semibold leading-tight text-text-primary">
                    {item.title}
                  </span>
                </button>
                {onPlayBook ? (
                  <button
                    type="button"
                    onClick={() => onPlayBook(item.id)}
                    aria-label={`Play ${item.title}`}
                    className="mr-2 hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent shadow-md transition hover:scale-105 group-hover:flex"
                  >
                    <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            ))}
          </section>

          {continueItems.length > 0 ? (
            <section className="space-y-2.5">
              <h2 className="text-lg font-bold">Continue Listening</h2>
              <div className="grid gap-2.5 md:grid-cols-2">
                {continueItems.slice(0, 4).map((item) => {
                  const prog = progressByItem.get(item.id);
                  const chapters = chaptersByItem.get(item.id) ?? [];
                  const activeChapter = chapters.find((c) => c.id === prog?.chapterId);
                  const pct = Math.round(computeItemFraction(item, chapters, prog) * 100);

                  return (
                    <div
                      key={item.id}
                      className="flex items-center gap-3 rounded-xl bg-surface/80 p-2.5 transition-colors hover:bg-surface-hover"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenBook(item.id)}
                        className="h-14 w-14 shrink-0"
                      >
                        <BookCover
                          coverSource={item.coverSource}
                          coverMimeType={item.coverMimeType}
                          mediaCategory={item.mediaCategory}
                          title={item.title}
                          className="h-14 w-14"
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
                        <div className="mt-1 flex items-center gap-1.5 text-[11px] tabular-nums text-text-secondary">
                          <span>{prog ? formatTimestamp(prog.positionSec) : '00:00'}</span>
                          <span>·</span>
                          <span>{pct}%</span>
                          <span>·</span>
                          <span>{formatDurationHuman(item.totalDurationSec)}</span>
                        </div>
                      </button>
                      {onPlayBook ? (
                        <button
                          type="button"
                          onClick={() => onPlayBook(item.id)}
                          aria-label={`Resume ${item.title}`}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent transition hover:scale-105 hover:bg-accent-hover"
                        >
                          <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section className="space-y-2.5">
            <h2 className="text-lg font-bold">Recently Imported</h2>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {visibleItems.slice(0, 10).map((item) => (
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
            <section className="space-y-2.5">
              <h2 className="text-lg font-bold">Unfinished</h2>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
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
            <section className="space-y-2.5">
              <h2 className="text-lg font-bold">Completed</h2>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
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
        </>
      )}
    </div>
  );
}
