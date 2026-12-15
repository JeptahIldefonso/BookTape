import {
  CheckCircle2,
  Download,
  FolderOpen,
  FolderSearch,
  HardDrive,
  KeyRound,
  LayoutGrid,
  List,
  Loader2,
  Palette,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { ThemeToggle } from '../components/theme/ThemeToggle';
import {
  getSavedPodcastIndexConfig,
  hasPodcastIndexConfig,
  savePodcastIndexConfig,
} from '../lib/discover/official-audio-lookup';
import type { VideoKnowledgeSortId } from '../lib/discover/types';
import {
  getVideoKnowledgePrefs,
  saveVideoKnowledgePrefs,
  VIDEO_KNOWLEDGE_SORT_OPTIONS,
} from '../lib/discover/video-knowledge-prefs';
import { getSavedYouTubeApiKey, saveYouTubeApiKey } from '../lib/discover/youtube-api';
import {
  hasNativeAndroidMediaBridge,
  importNativeScannedTracks,
  pickNativeFolder,
  scanNativeDeviceAudio,
  type NativeAudioScope,
  type NativeScanResult,
} from '../lib/import/native-android-scanner';
import { formatBytesHuman } from '../lib/library/filters';
import { getStorageEstimate, type StorageEstimateInfo } from '../lib/storage/capabilities';
import { useLibraryStore } from '../stores/library-store';
import { usePwaStore } from '../stores/pwa-store';
import { useThemeStore } from '../stores/theme-store';

interface SettingsPageProps {
  onOpenImport?: () => void;
  onOpenMusic?: () => void;
}

export function SettingsPage({ onOpenImport, onOpenMusic }: SettingsPageProps = {}) {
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
  const [audioScope, setAudioScope] = useState<NativeAudioScope>('all');
  const [scanningAudio, setScanningAudio] = useState(false);
  const [scanSummary, setScanSummary] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [lastAddedCount, setLastAddedCount] = useState(0);
  const [ytApiKeyInput, setYtApiKeyInput] = useState(() => getSavedYouTubeApiKey());
  const [hasYtApiKey, setHasYtApiKey] = useState(() => Boolean(getSavedYouTubeApiKey()));
  const [ytKeySavedNotice, setYtKeySavedNotice] = useState<string | null>(null);
  const [piKeyInput, setPiKeyInput] = useState(() => getSavedPodcastIndexConfig().apiKey);
  const [piSecretInput, setPiSecretInput] = useState(() => getSavedPodcastIndexConfig().apiSecret);
  const [hasPiConfig, setHasPiConfig] = useState(() => hasPodcastIndexConfig());
  const [piSavedNotice, setPiSavedNotice] = useState<string | null>(null);
  const [vkPrefs, setVkPrefs] = useState(() => getVideoKnowledgePrefs());
  const hasNativeBridge = hasNativeAndroidMediaBridge();

  async function runNativeScanner(runner: () => Promise<NativeScanResult>) {
    setScanningAudio(true);
    setScanSummary(null);
    setScanError(null);
    setLastAddedCount(0);
    try {
      const result = await runner();
      if (!result.ok) {
        if (result.message !== 'Cancelled') {
          setScanError(result.message ?? 'Unable to scan device storage.');
        }
        return;
      }

      if (result.items.length === 0) {
        setScanSummary('No supported audio files found in that folder scope.');
        return;
      }

      const { added, skippedCount, zipFiles } = await importNativeScannedTracks(result.items, {
        sourceKind: result.source,
      });

      setLastAddedCount(added.length);
      const parts: string[] = [];
      if (added.length > 0) {
        parts.push(`Added ${added.length} ${added.length === 1 ? 'track' : 'tracks'}`);
      } else {
        parts.push('No new loose tracks added');
      }
      if (skippedCount > 0) {
        parts.push(`${skippedCount} already in library`);
      }
      if (zipFiles.length > 0) {
        parts.push(`${zipFiles.length} .zip found (unpack via Import tab)`);
      }
      setScanSummary(parts.join(' · '));
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Unable to scan audio storage.');
    } finally {
      setScanningAudio(false);
    }
  }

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
    <section className="max-w-2xl space-y-3">
      <div>
        <h1 className="text-xl font-bold tracking-tight md:text-2xl">Settings</h1>
        <p className="mt-0.5 text-xs leading-snug text-text-secondary">
          Customize theme, offline storage, and API integrations.
        </p>
      </div>

      {/* Appearance / Theme */}
      <div className="rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-tint text-accent">
              <Palette className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold leading-snug text-text-primary">Appearance</h2>
              <p className="truncate text-[11px] leading-snug text-text-secondary">
                {theme === 'light' ? 'Light Mode (Dark Navy Blue)' : 'Dark Mode (Cosmic Latte)'}
              </p>
            </div>
          </div>
          <ThemeToggle />
        </div>
      </div>

      {/* Video Knowledge Feed Display Preferences */}
      <div className="rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-tint text-accent">
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div>
              <h2 className="text-sm font-semibold leading-snug text-text-primary">
                Video Knowledge Feed
              </h2>
              <p className="text-[11px] leading-snug text-text-secondary">
                Choose default sorting and card layout for Video Knowledge.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Sort Video Knowledge"
                value={vkPrefs.sort}
                onChange={(e) => {
                  const next = saveVideoKnowledgePrefs({
                    sort: e.target.value as VideoKnowledgeSortId,
                  });
                  setVkPrefs(next);
                }}
                className="min-h-9 min-w-0 flex-1 rounded-full border border-line bg-canvas px-3 text-xs font-medium text-text-primary focus:border-accent focus:outline-none"
              >
                {VIDEO_KNOWLEDGE_SORT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <div
                role="group"
                aria-label="Video Knowledge layout"
                className="flex items-center rounded-full border border-line bg-canvas p-0.5"
              >
                <button
                  type="button"
                  aria-label="Grid view"
                  aria-pressed={vkPrefs.layout === 'grid'}
                  onClick={() => setVkPrefs(saveVideoKnowledgePrefs({ layout: 'grid' }))}
                  className={`flex min-h-8 min-w-8 items-center justify-center rounded-full transition ${
                    vkPrefs.layout === 'grid'
                      ? 'bg-accent text-on-accent'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="List view"
                  aria-pressed={vkPrefs.layout === 'list'}
                  onClick={() => setVkPrefs(saveVideoKnowledgePrefs({ layout: 'list' }))}
                  className={`flex min-h-8 min-w-8 items-center justify-center rounded-full transition ${
                    vkPrefs.layout === 'list'
                      ? 'bg-accent text-on-accent'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <List className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Phone Music & Audio Scanner */}
      <div className="rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-tint text-accent">
            <FolderSearch className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div>
              <h2 className="text-sm font-semibold leading-snug text-text-primary">
                Phone Music &amp; Audio Scanner
              </h2>
              <p className="mt-0.5 text-[11px] leading-snug text-text-secondary">
                {hasNativeBridge
                  ? 'Scan Android storage or pick a music folder for MP3, M4A, FLAC, WAV, OGG, AAC & Opus tracks.'
                  : 'Scan local audio folders inside the Android APK, or pick files/folders from Import.'}
              </p>
            </div>

            {hasNativeBridge ? (
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="Phone audio folder scope"
                  value={audioScope}
                  disabled={scanningAudio}
                  onChange={(e) => setAudioScope(e.target.value as NativeAudioScope)}
                  className="min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-xs text-text-primary sm:w-auto"
                >
                  <option value="all">All Audio Folders</option>
                  <option value="music">Music Folder Only</option>
                  <option value="downloads">Downloads Folder Only</option>
                  <option value="audio">Audio / Podcasts / Recordings</option>
                </select>

                <button
                  type="button"
                  disabled={scanningAudio}
                  onClick={() => void runNativeScanner(() => scanNativeDeviceAudio(audioScope))}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-5 text-xs font-semibold text-on-accent transition hover:bg-accent-hover disabled:opacity-50"
                >
                  {scanningAudio ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <FolderSearch className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{scanningAudio ? 'Scanning…' : 'Scan Phone Audio'}</span>
                </button>

                <button
                  type="button"
                  disabled={scanningAudio}
                  onClick={() => void runNativeScanner(() => pickNativeFolder())}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-canvas px-4 text-xs font-semibold text-text-primary transition hover:bg-tint-strong disabled:opacity-50"
                >
                  <FolderOpen className="h-4 w-4 text-accent" aria-hidden="true" />
                  <span>Pick Folder…</span>
                </button>
              </div>
            ) : onOpenImport ? (
              <button
                type="button"
                onClick={onOpenImport}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-canvas px-4 text-xs font-semibold text-text-primary transition hover:bg-tint-strong"
              >
                <FolderOpen className="h-4 w-4 text-accent" aria-hidden="true" />
                <span>Open Folder / File Importer</span>
              </button>
            ) : null}

            {scanSummary ? (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-xs text-text-primary"
              >
                <span>{scanSummary}</span>
                {lastAddedCount > 0 && onOpenMusic ? (
                  <button
                    type="button"
                    onClick={onOpenMusic}
                    className="font-semibold text-accent underline underline-offset-2"
                  >
                    Open Music Library
                  </button>
                ) : null}
              </div>
            ) : null}

            {scanError ? (
              <p
                role="alert"
                className="rounded-xl border border-warn-border bg-warn-bg px-3.5 py-2.5 text-xs text-warn-text"
              >
                {scanError}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      {/* Storage Summary */}
      <div className="rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-tint text-accent">
            <HardDrive className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold leading-snug text-text-primary">
              Offline Device Storage
            </h2>
            <p className="text-[11px] leading-snug text-text-secondary">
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
      <div className="rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-tint text-accent">
              <Smartphone className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold leading-snug text-text-primary">
                  Mobile App &amp; Offline
                </h2>
                {isInstalled ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    Installed
                  </span>
                ) : swCached ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    Offline Ready
                  </span>
                ) : null}
              </div>
              <p className="text-[11px] leading-snug text-text-secondary">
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

      {/* Optional YouTube Data API v3 Key */}
      <div className="rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-tint text-accent">
            <KeyRound className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="text-sm font-semibold leading-snug text-text-primary">
                YouTube Discovery API Key (Optional)
              </h2>
              <span className="inline-flex items-center rounded-full bg-tint px-2 py-0.5 text-[10px] font-semibold text-accent">
                {hasYtApiKey ? 'API Key Saved' : 'Keyless RSS'}
              </span>
            </div>
            <p className="text-[11px] leading-snug text-text-secondary">
              Enables live YouTube topic search, @handle resolution, and &ldquo;More Like This&rdquo;
              discovery (18h cache). Leave blank for curated seed &amp; keyless Atom RSS feeds.
            </p>
            <div className="flex items-center gap-2 pt-0.5">
              <input
                type="password"
                aria-label="YouTube Data API v3 Key"
                value={ytApiKeyInput}
                onChange={(e) => {
                  setYtApiKeyInput(e.target.value);
                  setYtKeySavedNotice(null);
                }}
                placeholder="YouTube API v3 key (optional)"
                className="min-h-10 min-w-0 flex-1 rounded-full border border-line bg-canvas px-3.5 text-xs text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const trimmed = ytApiKeyInput.trim();
                  saveYouTubeApiKey(trimmed);
                  setYtApiKeyInput(trimmed);
                  setHasYtApiKey(Boolean(trimmed));
                  setYtKeySavedNotice(
                    trimmed
                      ? 'YouTube API key saved locally in this browser.'
                      : 'API key cleared — keyless RSS mode active.',
                  );
                }}
                className="min-h-10 shrink-0 rounded-full bg-accent px-3.5 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
              >
                Save Key
              </button>
              {hasYtApiKey ? (
                <button
                  type="button"
                  onClick={() => {
                    saveYouTubeApiKey('');
                    setYtApiKeyInput('');
                    setHasYtApiKey(false);
                    setYtKeySavedNotice('API key removed — keyless RSS mode active.');
                  }}
                  className="min-h-10 shrink-0 rounded-full border border-line bg-canvas px-3 text-xs font-semibold text-text-primary transition hover:bg-tint-strong"
                >
                  Clear
                </button>
              ) : null}
            </div>
            {ytKeySavedNotice ? (
              <p role="status" className="text-[11px] font-medium text-accent">
                {ytKeySavedNotice}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      {/* Optional Podcast Index API Credentials (Keyless iTunes + Archive.org is Default) */}
      <div className="rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-tint text-accent">
            <KeyRound className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="text-sm font-semibold leading-snug text-text-primary">
                Podcast Index Directory (Optional)
              </h2>
              <span className="inline-flex items-center rounded-full bg-tint px-2 py-0.5 text-[10px] font-semibold text-accent">
                {hasPiConfig ? 'Podcast Index Enabled' : 'Keyless iTunes + Archive.org Default'}
              </span>
            </div>
            <p className="text-[11px] leading-snug text-text-secondary">
              Official Audio Lookup works keyless via Apple iTunes &amp; Archive.org. Optionally add
              Podcast Index credentials for extra open RSS feeds.
            </p>
            <div className="flex items-center gap-1.5 pt-0.5">
              <input
                type="password"
                aria-label="Podcast Index API Key"
                value={piKeyInput}
                onChange={(e) => {
                  setPiKeyInput(e.target.value);
                  setPiSavedNotice(null);
                }}
                placeholder="Key"
                className="min-h-10 min-w-0 flex-1 rounded-full border border-line bg-canvas px-3 text-xs text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none"
              />
              <input
                type="password"
                aria-label="Podcast Index API Secret"
                value={piSecretInput}
                onChange={(e) => {
                  setPiSecretInput(e.target.value);
                  setPiSavedNotice(null);
                }}
                placeholder="Secret"
                className="min-h-10 min-w-0 flex-1 rounded-full border border-line bg-canvas px-3 text-xs text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  savePodcastIndexConfig({ apiKey: piKeyInput, apiSecret: piSecretInput });
                  const enabled = Boolean(piKeyInput.trim() && piSecretInput.trim());
                  setHasPiConfig(enabled);
                  setPiSavedNotice(
                    enabled
                      ? 'Podcast Index credentials saved locally.'
                      : 'Cleared — using keyless iTunes + Archive.org lookup.',
                  );
                }}
                className="min-h-10 shrink-0 rounded-full bg-accent px-3 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
              >
                Save Credentials
              </button>
              {hasPiConfig ? (
                <button
                  type="button"
                  onClick={() => {
                    savePodcastIndexConfig({ apiKey: '', apiSecret: '' });
                    setPiKeyInput('');
                    setPiSecretInput('');
                    setHasPiConfig(false);
                    setPiSavedNotice('Podcast Index cleared — keyless default active.');
                  }}
                  className="min-h-10 shrink-0 rounded-full border border-line bg-canvas px-2.5 text-xs font-semibold text-text-primary transition hover:bg-tint-strong"
                >
                  Clear
                </button>
              ) : null}
            </div>
            {piSavedNotice ? (
              <p role="status" className="text-[11px] font-medium text-accent">
                {piSavedNotice}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      {/* App Info */}
      <div className="rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-tint text-accent">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold leading-snug text-text-primary">BookTape</h2>
            <p className="text-[11px] leading-snug text-text-secondary">
              v1.0 Local-First Offline PWA. All imported .zip, audio, and video files stay privately
              inside your device storage.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
