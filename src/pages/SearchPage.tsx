import { Search as SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { BookCard } from '../components/library/BookCard';
import {
  filterLibraryItems,
  getAvailableAuthors,
  getAvailableYears,
  type CategoryFilter,
} from '../lib/library/filters';
import { useLibraryStore } from '../stores/library-store';

interface SearchPageProps {
  category?: CategoryFilter;
  query?: string;
  onQueryChange?: (query: string) => void;
  onSelectCategory?: (category: CategoryFilter) => void;
  onOpenBook: (itemId: string) => void;
  onPlayBook?: (itemId: string) => void;
}

const CATEGORY_LABELS: Record<CategoryFilter, string> = {
  all: 'All Media',
  podcasts: 'Podcasts',
  audiobook: 'Audiobooks',
  video_knowledge: 'Video Knowledge',
};

export function SearchPage({
  category = 'all',
  query: controlledQuery,
  onQueryChange,
  onSelectCategory,
  onOpenBook,
  onPlayBook,
}: SearchPageProps) {
  const [localQuery, setLocalQuery] = useState('');
  const query = controlledQuery ?? localQuery;
  const setQuery = onQueryChange ?? setLocalQuery;

  const items = useLibraryStore((s) => s.items);
  const chaptersByItem = useLibraryStore((s) => s.chaptersByItem);
  const progressByItem = useLibraryStore((s) => s.progressByItem);

  const authors = getAvailableAuthors(items);
  const years = getAvailableYears(items);

  const results = filterLibraryItems(items, chaptersByItem, {
    category,
    progress: 'all',
    author: 'all',
    year: 'all',
    query,
  });

  const allCategoryResults =
    category === 'all'
      ? results
      : filterLibraryItems(items, chaptersByItem, {
          category: 'all',
          progress: 'all',
          author: 'all',
          year: 'all',
          query,
        });

  const activeCategoryLabel = CATEGORY_LABELS[category];

  return (
    <section className="space-y-6">
      <h1 className="sr-only">Search</h1>
      <div className="space-y-3 md:hidden">
        <div className="relative max-w-xl">
          <SearchIcon
            className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search books, authors, chapters…"
            aria-label="Search library"
            className="h-11 w-full rounded-[6px] border border-line-interactive bg-surface pl-11 pr-4 text-sm text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none"
          />
        </div>
      </div>

      {!query && (authors.length > 0 || years.length > 0) ? (
        <div className="space-y-2">
          <p className="text-xs font-medium text-text-muted">
            Quick Filter Suggestions
          </p>
          <div className="flex flex-wrap gap-1.5">
            {authors.slice(0, 6).map((author) => (
              <button
                key={author}
                type="button"
                onClick={() => setQuery(author)}
                className="min-h-11 rounded-full border border-line-interactive bg-surface px-3.5 text-xs font-medium text-text-primary transition-colors duration-150 hover:bg-surface-hover md:min-h-9"
              >
                {author}
              </button>
            ))}
            {years.slice(0, 5).map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => setQuery(String(yr))}
                className="min-h-11 rounded-full border border-line-interactive bg-surface px-3.5 font-mono text-xs font-medium tabular-nums text-text-secondary transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary md:min-h-9"
              >
                {yr}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {results.length === 0 ? (
        <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
          <p className="text-sm text-text-secondary">
            {items.length === 0
              ? 'Your library is empty. Import a book or podcast first.'
              : !query.trim() && category !== 'all'
                ? `No items in ${activeCategoryLabel} yet.`
                : category !== 'all'
                  ? `No matches found for "${query}" in ${activeCategoryLabel}.`
                  : `No matches found for "${query}".`}
          </p>
          {category !== 'all' && allCategoryResults.length > 0 && onSelectCategory ? (
            <button
              type="button"
              onClick={() => onSelectCategory('all')}
              className="min-h-11 rounded-full bg-accent px-4 text-xs font-semibold text-on-accent hover:bg-accent-hover"
            >
              Show {allCategoryResults.length}{' '}
              {query.trim()
                ? allCategoryResults.length === 1
                  ? 'match'
                  : 'matches'
                : allCategoryResults.length === 1
                  ? 'item'
                  : 'items'}{' '}
              across All Media
            </button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          {category !== 'all' && allCategoryResults.length > results.length && onSelectCategory ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 py-2 text-xs">
              <span className="text-text-secondary">
                Showing {results.length} in {activeCategoryLabel} ({allCategoryResults.length} total
                across All Media).
              </span>
              <button
                type="button"
                onClick={() => onSelectCategory('all')}
                className="font-semibold text-accent hover:underline"
              >
                Show All Media
              </button>
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(142px,1fr))]">
            {results.map((item) => (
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
        </div>
      )}
    </section>
  );
}
