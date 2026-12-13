import { HardDrive, Palette, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ThemeToggle } from '../components/theme/ThemeToggle';
import { formatBytesHuman } from '../lib/library/filters';
import { getStorageEstimate, type StorageEstimateInfo } from '../lib/storage/capabilities';
import { useLibraryStore } from '../stores/library-store';
import { useThemeStore } from '../stores/theme-store';

export function SettingsPage() {
  const theme = useThemeStore((s) => s.theme);
  const items = useLibraryStore((s) => s.items);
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
  }, [items]);

  return (
    <section className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Settings</h1>
        <p className="mt-1 text-xs text-text-secondary">
          Customize theme, check offline storage, and manage your local library.
        </p>
      </div>

      {/* Appearance / Theme */}
      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-tint text-accent">
              <Palette className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-text-primary">Appearance</h2>
              <p className="text-xs text-text-secondary">
                Current theme: {theme === 'light' ? 'Light Mode (Dark Navy Blue)' : 'Dark Mode (Cosmic Latte)'}
              </p>
            </div>
          </div>
          <ThemeToggle />
        </div>
      </div>

      {/* Storage Summary */}
      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-tint text-accent">
            <HardDrive className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-text-primary">Offline Device Storage</h2>
            <p className="text-xs text-text-secondary">
              {estimate.usageBytes !== null
                ? `${formatBytesHuman(estimate.usageBytes)}${
                    estimate.quotaBytes ? ` used of ${formatBytesHuman(estimate.quotaBytes)}` : ' used'
                  } across ${items.length} imported ${items.length === 1 ? 'item' : 'items'}.`
                : `${items.length} imported ${items.length === 1 ? 'item' : 'items'} stored locally.`}
            </p>
          </div>
        </div>
      </div>

      {/* App Info */}
      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-tint text-accent">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-text-primary">Books on Port</h2>
            <p className="text-xs text-text-secondary">
              v1.0 Local-First Offline PWA. All imported .zip, audio, and video files stay privately
              inside your device storage.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
