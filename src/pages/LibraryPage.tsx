import { HardDrive, ListMusic, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BookCard } from '../components/library/BookCard';
import {
  filterLibraryItems,
  formatBytesHuman,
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

const CATEGORY_TABS: ReadonlyArray<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'All Media' },
  { id: 'audiobook', label: 'Audiobooks' },
  { id: 'podcasts', label: 'Podcasts / Video' },
];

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

  const [category, setCategory] = useState<CategoryFilter>(initialCategory);
  const [progress, setProgress] = useState<ProgressFilter>(initialProgress);
  const [author, setAuthor] = useState<string>('all');
  const [year, setYear] = useState<number | 'all'>('all');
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
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Your Library</h1>
          {estimate.usageBytes !== null ? (
            <p className="mt-1 flex items-center gap-1.5 text-xs tabular-nums text-text-secondary">
              <HardDrive className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              <span>
                Offline storage: {formatBytesHuman(estimate.usageBytes)}
                {estimate.quotaBytes ? ` of ${formatBytesHuman(estimate.quotaBytes)}` : ''} used
              </span>
            </p>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenPlaylists}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface px-4 text-xs font-semibold text-text-primary hover:bg-surface-hover"
          >
            <ListMusic className="h-4 w-4 text-accent" aria-hidden="true" />
            <span>Playlists</span>
          </button>
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-4 text-xs font-semibold text-on-accent hover:bg-accent-hover"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>Import</span>
          </button>
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="flex flex-wrap gap-2">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`min-h-11 rounded-full px-4 text-xs font-semibold transition ${
                category === tab.id
                  ? 'bg-accent text-on-accent'
                  : 'bg-surface text-text-primary hover:bg-surface-hover'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          {PROGRESS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setProgress(tab.id)}
              className={`min-h-11 rounded-full px-4 text-xs font-medium transition ${
                progress === tab.id
                  ? 'bg-contrast text-on-contrast'
                  : 'bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Filter by author"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            className="min-h-11 rounded-xl border border-line bg-surface px-3 text-xs text-text-primary"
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
            className="min-h-11 rounded-xl border border-line bg-surface px-3 text-xs text-text-primary"
          >
            <option value="all">All Years</option>
            {years.map((yr) => (
              <option key={yr} value={String(yr)}>
                {yr}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-6 text-sm text-text-secondary">
          {items.length === 0
            ? 'No imported audiobooks or podcasts yet.'
            : 'No titles match the current filters.'}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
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
