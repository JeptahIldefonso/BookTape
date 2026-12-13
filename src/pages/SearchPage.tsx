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
  onOpenBook: (itemId: string) => void;
  onPlayBook?: (itemId: string) => void;
}

export function SearchPage({ category = 'all', onOpenBook, onPlayBook }: SearchPageProps) {
  const [query, setQuery] = useState('');
  const items = useLibraryStore((s) => s.items);
  const chaptersByItem = useLibraryStore((s) => s.chaptersByItem);
  const progressByItem = useLibraryStore((s) => s.progressByItem);

  const authors = getAvailableAuthors(items);
  const years = getAvailableYears(items);

  const results = filterLibraryItems(items, progressByItem, chaptersByItem, {
    category,
    progress: 'all',
    author: 'all',
    year: 'all',
    query,
  });

  return (
    <section className="space-y-6">
      <div className="space-y-3">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Search</h1>
        <div className="relative max-w-xl">
          <SearchIcon
            className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search books, authors, years, or chapter titles…"
            aria-label="Search library"
            className="min-h-11 w-full rounded-full border border-line bg-surface py-2.5 pl-11 pr-4 text-sm text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      {!query && (authors.length > 0 || years.length > 0) ? (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
            Quick Filter Suggestions
          </p>
          <div className="flex flex-wrap gap-2">
            {authors.slice(0, 6).map((author) => (
              <button
                key={author}
                type="button"
                onClick={() => setQuery(author)}
                className="min-h-11 rounded-full bg-surface px-4 text-xs font-medium text-text-primary hover:bg-surface-hover"
              >
                {author}
              </button>
            ))}
            {years.slice(0, 5).map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => setQuery(String(yr))}
                className="min-h-11 rounded-full bg-surface px-4 text-xs font-medium tabular-nums text-text-secondary hover:bg-surface-hover hover:text-text-primary"
              >
                {yr}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {results.length === 0 ? (
        <p className="text-sm text-text-secondary">
          {items.length === 0
            ? 'Your library is empty. Import a book or podcast first.'
            : `No matches found for "${query}".`}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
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
      )}
    </section>
  );
}
