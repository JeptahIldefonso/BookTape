import { CheckCircle2, Download, HardDrive, Palette, ShieldCheck, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ThemeToggle } from '../components/theme/ThemeToggle';
import { formatBytesHuman } from '../lib/library/filters';
import { getStorageEstimate, type StorageEstimateInfo } from '../lib/storage/capabilities';
import { useLibraryStore } from '../stores/library-store';
import { usePwaStore } from '../stores/pwa-store';
import { useThemeStore } from '../stores/theme-store';

export function SettingsPage() {
  const theme = useThemeStore((s) => s.theme);
  const items = useLibraryStore((s) => s.items);
  const swCached = usePwaStore((s) => s.swCached);
  const isInstalled = usePwaStore((s) => s.isInstalled);
  const installPrompt = usePwaStore((s) => s.installPrompt);
  const promptInstall = usePwaStore((s) => s.promptInstall);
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

      {/* Install & Offline App Status */}
      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-tint text-accent">
              <Smartphone className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-text-primary">Mobile App &amp; Offline</h2>
                {isInstalled ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    Installed
                  </span>
                ) : swCached ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    Offline Ready
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-text-secondary">
                {isInstalled
                  ? 'Running as an installed standalone app. Audio, ZIP, and video libraries stay offline on this device.'
                  : swCached
                    ? 'App shell is cached for Airplane Mode. Install to Home Screen via Chrome menu (⋮ → Install app) or button.'
                    : 'Build & serve over HTTPS (e.g. Netlify) or localhost via USB adb reverse to enable offline Service Worker caching & Home Screen install.'}
              </p>
            </div>
          </div>

          {installPrompt && !isInstalled ? (
            <button
              type="button"
              onClick={() => void promptInstall()}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-5 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Install BookTape App</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* App Info */}
      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-tint text-accent">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-text-primary">BookTape</h2>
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
