import { Check, LayoutGrid, List, ListMusic, Play, Shuffle } from 'lucide-react';
import { useState } from 'react';
import { BookCard } from '../components/library/BookCard';
import { BookCover } from '../components/library/BookCover';
import {
  filterLibraryItems,
  formatDurationHuman,
  getAvailableAuthors,
  getAvailableYears,
  type CategoryFilter,
  type ProgressFilter,
} from '../lib/library/filters';
import { useLibraryStore } from '../stores/library-store';

interface LibraryPageProps {
  onOpenBook: (itemId: string) => void;
  onOpenImport?: () => void;
  onOpenDiscover?: () => void;
  onOpenPlaylists?: () => void;
  onPlayBook?: (itemId: string) => void;
  onShuffleMusic?: () => void;
  initialCategory?: CategoryFilter;
  initialProgress?: ProgressFilter;
}

const OFFLINE_CATEGORY_TABS: ReadonlyArray<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'All Offline' },
  { id: 'music', label: 'Music' },
  { id: 'audiobook', label: 'Audiobooks' },
  { id: 'video_knowledge', label: 'Video Knowledge' },
];

export function LibraryPage({
  onOpenBook,
  onOpenImport,
  onOpenDiscover,
  onOpenPlaylists,
  onPlayBook,
  onShuffleMusic,
  initialCategory = 'all',
}: LibraryPageProps) {
  const items = useLibraryStore((s) => s.items);
  const chaptersByItem = useLibraryStore((s) => s.chaptersByItem);
  const progressByItem = useLibraryStore((s) => s.progressByItem);

  const [offlineCategory, setOfflineCategory] = useState<CategoryFilter>(initialCategory);
  const [author, setAuthor] = useState<string>('all');
  const [year, setYear] = useState<number | 'all'>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const offlineItems = items.filter((item) => {
    if (item.sourceType === 'local_import') return true;
    const chs = chaptersByItem.get(item.id) ?? [];
    return chs.some((ch) => ch.source.kind !== 'remote' || ch.source.url.includes('/_capacitor_'));
  });

  const authors = getAvailableAuthors(offlineItems);
  const years = getAvailableYears(offlineItems);

  const filtered = filterLibraryItems(offlineItems, progressByItem, chaptersByItem, {
    category: offlineCategory,
    progress: 'all',
    author,
    year,
    query: '',
  });

  return (
    <section className="space-y-4">
      <h1 className="sr-only">Your Library</h1>

      {/* Offline Category Tabs + Author/Year Filter Chips & View Toggle */}
      <div className="no-scrollbar -mx-3 flex items-center gap-1.5 overflow-x-auto px-3 pb-0.5 sm:-mx-4 sm:px-4 md:-mx-6 md:px-6">
        {OFFLINE_CATEGORY_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setOfflineCategory(tab.id)}
            className={`h-8 shrink-0 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
              offlineCategory === tab.id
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

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {offlineCategory === 'music' && filtered.length >= 1 && onShuffleMusic ? (
            <button
              type="button"
              onClick={onShuffleMusic}
              aria-label="Shuffle Songs"
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3 text-xs font-semibold text-on-accent transition-colors hover:bg-accent-hover"
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Shuffle</span>
            </button>
          ) : null}

          {onOpenPlaylists ? (
            <button
              type="button"
              onClick={onOpenPlaylists}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs font-medium text-text-primary transition-colors hover:bg-surface-hover"
            >
              <ListMusic className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              <span>Playlists</span>
            </button>
          ) : null}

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
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-line bg-surface p-6 text-sm text-text-secondary">
          <p className="font-medium text-text-primary">No offline downloads yet</p>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenDiscover ? (
              <button
                type="button"
                onClick={onOpenDiscover}
                className="min-h-10 rounded-full bg-accent px-4 text-xs font-semibold text-on-accent hover:bg-accent-hover"
              >
                Discover
              </button>
            ) : null}
            {onOpenImport ? (
              <button
                type="button"
                onClick={onOpenImport}
                className="min-h-10 rounded-full border border-line bg-canvas px-4 text-xs font-semibold text-text-primary hover:bg-tint-strong"
              >
                Import
              </button>
            ) : null}
          </div>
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

              {item.mediaCategory !== 'music' && item.completionState === 'completed' ? (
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
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(142px,1fr))]">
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
