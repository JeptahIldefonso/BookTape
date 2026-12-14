import { Upload, WifiOff } from 'lucide-react';
import { DiscoverSection } from '../components/discover/DiscoverSection';
import type { CatalogProvider } from '../lib/discover/types';
import type { CategoryFilter } from '../lib/library/filters';
import { useOnlineStatus } from '../lib/network/use-online-status';
import { useLibraryStore } from '../stores/library-store';

interface DiscoverPageProps {
  category?: CategoryFilter;
  onOpenBook: (itemId: string) => void;
  onOpenImport: () => void;
  discoverProviders?: {
    audiobooks?: CatalogProvider;
    podcasts?: CatalogProvider;
  };
  onlineOverride?: boolean;
}

export function DiscoverPage({
  category = 'all',
  onOpenBook,
  onOpenImport,
  discoverProviders,
  onlineOverride,
}: DiscoverPageProps) {
  const items = useLibraryStore((s) => s.items);
  const detectedOnline = useOnlineStatus();
  const isOnline = onlineOverride ?? detectedOnline;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-text-secondary">
          Browse free LibriVox public-domain audiobooks &amp; podcasts to stream or save offline
        </p>
        <button
          type="button"
          onClick={onOpenImport}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-4 text-xs font-semibold text-text-primary transition-colors hover:bg-tint-strong md:min-h-9"
        >
          <Upload className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          <span>Import Local ZIP / Audio</span>
        </button>
      </div>

      {!isOnline ? (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 text-xs text-text-secondary"
        >
          <WifiOff className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <span>
            Offline mode — connect to the internet to browse online Discover, or open your saved
            Library.
          </span>
        </div>
      ) : category === 'music' ? (
        <div className="rounded-xl border border-line bg-surface p-4 text-xs text-text-secondary">
          Online Discover focuses on Audiobooks and Podcasts. Switch to All, Audiobooks, or Podcasts
          above to browse.
        </div>
      ) : (
        <DiscoverSection
          activeCategory={category}
          online={isOnline}
          items={items}
          onOpenSavedBook={onOpenBook}
          audiobookProvider={discoverProviders?.audiobooks}
          podcastProvider={discoverProviders?.podcasts}
          expandAllByDefault
        />
      )}
    </div>
  );
}
