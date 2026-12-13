import { BookOpen, Film, Layers, Music, Search as SearchIcon } from 'lucide-react';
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

const BROWSE_TILES: ReadonlyArray<{
  id: CategoryFilter;
  label: string;
  subtitle: string;
  icon: typeof Layers;
}> = [
  { id: 'all', label: 'All Media', subtitle: 'Books, tracks & episodes', icon: Layers },
  { id: 'music', label: 'Music', subtitle: 'Local albums & mixes', icon: Music },
  { id: 'podcasts', label: 'Podcasts', subtitle: 'Audio & video episodes', icon: Film },
  { id: 'audiobook', label: 'Audiobooks', subtitle: 'Narrated titles & chapters', icon: BookOpen },
];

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

  const results = filterLibraryItems(items, progressByItem, chaptersByItem, {
    category,
    progress: 'all',
    author: 'all',
    year: 'all',
    query,
  });

  const allCategoryResults =
    category === 'all'
      ? results
      : filterLibraryItems(items, progressByItem, chaptersByItem, {
          category: 'all',
          progress: 'all',
          author: 'all',
          year: 'all',
          query,
        });

  const activeCategoryLabel = BROWSE_TILES.find((tile) => tile.id === category)?.label ?? category;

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
            className="h-10 w-full rounded-full border border-line bg-surface pl-11 pr-4 text-sm text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      {!query ? (
        <div className="space-y-5">
          {onSelectCategory ? (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                Browse Categories
              </p>
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                {BROWSE_TILES.map(({ id, label, subtitle, icon: Icon }) => {
                  const active = category === id;
                  const count = filterLibraryItems(items, progressByItem, chaptersByItem, {
                    category: id,
                    progress: 'all',
                    author: 'all',
                    year: 'all',
                    query: '',
                  }).length;

                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSelectCategory(id)}
                      className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition-colors ${
                        active
                          ? 'border-accent bg-surface-hover'
                          : 'border-line bg-surface hover:bg-surface-hover'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <Icon className="h-4 w-4 text-accent" aria-hidden="true" />
                        <span className="text-[11px] tabular-nums text-text-secondary">
                          {count}
                        </span>
                      </div>
                      <div className="mt-3">
                        <p className="text-sm font-semibold text-text-primary">{label}</p>
                        <p className="truncate text-[11px] text-text-secondary">{subtitle}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {authors.length > 0 || years.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                Quick Filter Suggestions
              </p>
              <div className="flex flex-wrap gap-1.5">
                {authors.slice(0, 6).map((author) => (
                  <button
                    key={author}
                    type="button"
                    onClick={() => setQuery(author)}
                    className="h-8 rounded-full border border-line bg-surface px-3.5 text-xs font-medium text-text-primary hover:bg-surface-hover"
                  >
                    {author}
                  </button>
                ))}
                {years.slice(0, 5).map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setQuery(String(yr))}
                    className="h-8 rounded-full border border-line bg-surface px-3.5 text-xs font-medium tabular-nums text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                  >
                    {yr}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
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
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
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
