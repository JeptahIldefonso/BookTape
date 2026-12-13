import { Check, HardDrive, LayoutGrid, List, ListMusic, Play, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BookCard } from '../components/library/BookCard';
import { BookCover } from '../components/library/BookCover';
import {
  filterLibraryItems,
  formatBytesHuman,
  formatDurationHuman,
  getAvailableAuthors,
  getAvailableYears,
  type CategoryFilter,
  type ProgressFilter,
} from '../lib/library/filters';
import { getStorageEstimate, type StorageEstimateInfo } from '../lib/storage/capabilities';
import { useLibraryStore } from '../stores/library-store';

interface LibraryPageProps {
  onOpenBook: (itemId: string) => void;
  onOpenImport: () => void;
  onOpenPlaylists: () => void;
  onPlayBook?: (itemId: string) => void;
  initialCategory?: CategoryFilter;
  initialProgress?: ProgressFilter;
}

const PROGRESS_TABS: ReadonlyArray<{ id: ProgressFilter; label: string }> = [
  { id: 'all', label: 'All Status' },
  { id: 'continue', label: 'Continue' },
  { id: 'in_progress', label: 'Unfinished' },
  { id: 'completed', label: 'Completed' },
  { id: 'not_started', label: 'Not Started' },
];

export function LibraryPage({
  onOpenBook,
  onOpenImport,
  onOpenPlaylists,
  onPlayBook,
  initialCategory = 'all',
  initialProgress = 'all',
}: LibraryPageProps) {
  const items = useLibraryStore((s) => s.items);
  const chaptersByItem = useLibraryStore((s) => s.chaptersByItem);
  const progressByItem = useLibraryStore((s) => s.progressByItem);

  const category = initialCategory;
  const [progress, setProgress] = useState<ProgressFilter>(initialProgress);
  const [author, setAuthor] = useState<string>('all');
  const [year, setYear] = useState<number | 'all'>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [estimate, setEstimate] = useState<StorageEstimateInfo>({
    usageBytes: null,
    quotaBytes: null,
  });

  useEffect(() => {
    let active = true;
    void getStorageEstimate().then((info) => {
      if (active) setEstimate(info);
    });
    return () => {
      active = false;
    };
  }, [items, chaptersByItem]);

  const authors = getAvailableAuthors(items);
  const years = getAvailableYears(items);

  const filtered = filterLibraryItems(items, progressByItem, chaptersByItem, {
    category,
    progress,
    author,
    year,
    query: '',
  });

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Your Library</h1>
          {estimate.usageBytes !== null ? (
            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] tabular-nums text-text-secondary">
              <HardDrive className="h-3 w-3 text-accent" aria-hidden="true" />
              <span>
                Offline: {formatBytesHuman(estimate.usageBytes)}
                {estimate.quotaBytes ? ` / ${formatBytesHuman(estimate.quotaBytes)}` : ''}
              </span>
            </p>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
            aria-label={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
            title={viewMode === 'grid' ? 'List view' : 'Grid view'}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-line bg-surface text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
          >
            {viewMode === 'grid' ? (
              <List className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenPlaylists}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs font-medium text-text-primary transition-colors hover:bg-surface-hover"
          >
            <ListMusic className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            <span>Playlists</span>
          </button>

          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-semibold text-on-accent transition-colors hover:bg-accent-hover"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Import</span>
          </button>
        </div>
      </div>

      {/* Single-Row Status + Author/Year Filter Chips */}
      <div className="no-scrollbar -mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
        {PROGRESS_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setProgress(tab.id)}
            className={`h-8 shrink-0 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
              progress === tab.id
                ? 'bg-contrast text-on-contrast'
                : 'bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary'
            }`}
          >
            {tab.label}
          </button>
        ))}

        <select
          aria-label="Filter by author"
          value={author}
          onChange={(e) => setAuthor(e.target.value)}
          className="h-8 shrink-0 rounded-full border border-line bg-surface px-3 text-xs text-text-primary focus:border-accent focus:outline-none"
        >
          <option value="all">All Authors</option>
          {authors.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by release year"
          value={year === 'all' ? 'all' : String(year)}
          onChange={(e) => {
            const val = e.target.value;
            setYear(val === 'all' ? 'all' : Number.parseInt(val, 10));
          }}
          className="h-8 shrink-0 rounded-full border border-line bg-surface px-3 text-xs text-text-primary focus:border-accent focus:outline-none"
        >
          <option value="all">All Years</option>
          {years.map((yr) => (
            <option key={yr} value={String(yr)}>
              {yr}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-6 text-sm text-text-secondary">
          {items.length === 0
            ? 'No imported audiobooks, music, or podcasts yet.'
            : 'No titles match the current filters.'}
        </div>
      ) : viewMode === 'list' ? (
        <div className="divide-y divide-line rounded-xl border border-line bg-surface">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="flex items-center gap-3 px-3 py-2 transition-colors hover:bg-tint"
            >
              <button
                type="button"
                onClick={() => onOpenBook(item.id)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <BookCover
                  coverSource={item.coverSource}
                  coverMimeType={item.coverMimeType}
                  mediaCategory={item.mediaCategory}
                  title={item.title}
                  className="h-12 w-12 shrink-0 rounded-md"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-text-primary">{item.title}</p>
                  <p className="truncate text-xs text-text-secondary">
                    {item.author}
                    {item.year ? ` · ${item.year}` : ''} · {item.chapterCount} ch ·{' '}
                    {formatDurationHuman(item.totalDurationSec)}
                  </p>
                </div>
              </button>

              {item.completionState === 'completed' ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-accent">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Done</span>
                </span>
              ) : null}

              {onPlayBook ? (
                <button
                  type="button"
                  onClick={() => onPlayBook(item.id)}
                  aria-label={`Play ${item.title}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent hover:bg-accent-hover"
                >
                  <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {filtered.map((item) => (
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
      )}
    </section>
  );
}
