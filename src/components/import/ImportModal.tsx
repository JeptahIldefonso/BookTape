import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FileArchive,
  FolderOpen,
  Loader2,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { pickDirectoryFilesNative, supportsNativeDirectoryPicker } from '../../lib/import/directory-picker';
import {
  hasNativeAndroidMediaBridge,
  importNativeScannedTracks,
  pickNativeFolder,
  scanNativeDeviceAudio,
  type NativeScanResult,
} from '../../lib/import/native-android-scanner';
import { acquireScreenWakeLock } from '../../lib/import/wake-lock';
import { requestPersistentStorage } from '../../lib/storage/capabilities';
import {
  getItem,
  listChaptersByItem,
  listItems,
  saveItemsWithChaptersBatch,
  saveItemWithChapters,
} from '../../lib/storage/db';
import { createSafeId } from '../../lib/storage/id';
import {
  commitBatchImportInWorker,
  commitImportInWorker,
  deleteOpfsDir,
  discardScanInWorker,
  scanFilesInWorker,
} from '../../lib/storage/opfs-client';
import type { BatchCommitSpec, ImportProgressInfo } from '../../lib/storage/opfs-worker-protocol';
import type {
  ImportGroupSummary,
  ImportScanReport,
  LibraryItem,
  MediaCategory,
  ScannedImportEntry,
  TrackChapter,
} from '../../types/media';
import { GenreCoverFallback } from '../library/BookCover';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (imported: LibraryItem | LibraryItem[]) => void;
}

const PHONE_SAFE_ACCEPT =
  '.zip,.mp3,.m4a,.m4b,.aac,.mp4,.m4v,.webm,audio/*,video/mp4,video/webm,application/zip,application/x-zip-compressed';

function categoryBadgeLabel(category: MediaCategory): string {
  if (category === 'music') return 'Music';
  if (category === 'podcast_audio') return 'Podcast';
  if (category === 'podcast_video') return 'Video';
  if (category === 'video_knowledge') return 'Video Knowledge';
  return 'Audiobook';
}

export function ImportModal({ open, onClose, onImported }: ImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scanCancelledRef = useRef(false);
  const committedResultRef = useRef<{
    item: LibraryItem;
    chapters: TrackChapter[];
  } | null>(null);
  const committedBatchRef = useRef<Array<{ item: LibraryItem; chapters: TrackChapter[] }> | null>(
    null,
  );
  const pendingBatchIdsRef = useRef<string[]>([]);

  const isAndroid =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
  const hasNativeBridge = hasNativeAndroidMediaBridge();

  const [phase, setPhase] = useState<'pick' | 'scanning' | 'preview' | 'transferring' | 'error'>(
    'pick',
  );
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [showSkipped, setShowSkipped] = useState(false);
  const [report, setReport] = useState<ImportScanReport | null>(null);
  const [importMode, setImportMode] = useState<'single' | 'split'>('single');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [batchCategoryOverride, setBatchCategoryOverride] = useState<'auto' | MediaCategory>('auto');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [yearInput, setYearInput] = useState('');
  const [category, setCategory] = useState<MediaCategory>('audiobook');
  const [orderedTracks, setOrderedTracks] = useState<ScannedImportEntry[]>([]);
  const [duplicateMode, setDuplicateMode] = useState<'new' | 'merge'>('new');
  const [progress, setProgress] = useState<ImportProgressInfo | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);

  useEffect(() => {
    const previewUrl = report?.coverPreviewBlobUrl;
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [report?.coverPreviewBlobUrl]);

  if (!open) return null;

  function openFilePicker(options: { unrestricted?: boolean; directory?: boolean } = {}) {
    const input = fileInputRef.current;
    if (!input) return;

    if (options.directory) {
      input.setAttribute('webkitdirectory', '');
      input.setAttribute('directory', '');
      input.removeAttribute('accept');
    } else {
      input.removeAttribute('webkitdirectory');
      input.removeAttribute('directory');
      if (options.unrestricted || isAndroid) {
        input.removeAttribute('accept');
      } else {
        input.setAttribute('accept', PHONE_SAFE_ACCEPT);
      }
    }
    input.click();
  }

  async function handleNativeScan(runScan: () => Promise<NativeScanResult>) {
    setPhase('scanning');
    setErrorMsg(null);
    setScanNotice(null);
    try {
      const result = await runScan();
      if (!result.ok) {
        if (result.message === 'Cancelled') {
          setPhase('pick');
          return;
        }
        setErrorMsg(result.message ?? 'Unable to scan selected phone storage.');
        setPhase('error');
        return;
      }

      if (result.items.length === 0) {
        setErrorMsg('No supported audio, video, or .zip files found.');
        setPhase('error');
        return;
      }

      const { added, skippedCount, zipFiles } = await importNativeScannedTracks(result.items, {
        sourceKind: result.source,
      });

      if (zipFiles.length > 0) {
        await startScan(zipFiles);
        if (added.length > 0) {
          setScanNotice(
            `Added ${added.length} loose ${added.length === 1 ? 'track' : 'tracks'} to your library. Review ${zipFiles.length} .zip ${zipFiles.length === 1 ? 'archive' : 'archives'} below.`,
          );
        }
        return;
      }

      if (added.length > 0) {
        completeImportReset(added);
        return;
      }

      setPhase('pick');
      setScanNotice(
        skippedCount > 0
          ? `All ${skippedCount} scanned ${skippedCount === 1 ? 'track is' : 'tracks are'} already in your library.`
          : 'No new supported tracks were found.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setErrorMsg(msg && msg !== 'undefined' ? msg : 'Unable to scan device storage.');
      setPhase('error');
    }
  }

  async function handleChooseFolder() {
    if (hasNativeBridge) {
      await handleNativeScan(() => pickNativeFolder());
      return;
    }
    if (supportsNativeDirectoryPicker()) {
      try {
        const picked = await pickDirectoryFilesNative();
        if (picked && picked.files.length > 0) {
          await startScan(picked.files, picked.relativePaths);
          return;
        }
        if (picked && picked.files.length === 0) {
          setErrorMsg('No files found inside the selected folder.');
          setPhase('error');
          return;
        }
      } catch (err) {
        // User dismissed native folder picker -> keep Pick phase quietly
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
      }
    }
    openFilePicker({ directory: true });
  }

  async function handleClose() {
    if (phase === 'transferring') return;
    if (phase === 'scanning') {
      scanCancelledRef.current = true;
    }
    if (report?.scanId) {
      await discardScanInWorker(report.scanId).catch(() => {});
    }
    if (phase === 'error') {
      if (activeItemId && duplicateMode !== 'merge') {
        await deleteOpfsDir(`books/${activeItemId}`).catch(() => {});
      }
      if (pendingBatchIdsRef.current.length > 0) {
        await Promise.allSettled(
          pendingBatchIdsRef.current.map((id) => deleteOpfsDir(`books/${id}`)),
        );
      }
    }
    committedResultRef.current = null;
    committedBatchRef.current = null;
    pendingBatchIdsRef.current = [];
    setPhase('pick');
    setReport(null);
    setErrorMsg(null);
    setScanNotice(null);
    setProgress(null);
    setActiveItemId(null);
    onClose();
  }

  async function startScan(files: File[], relativePaths?: string[]) {
    if (files.length === 0) return;
    scanCancelledRef.current = false;
    committedResultRef.current = null;
    committedBatchRef.current = null;
    pendingBatchIdsRef.current = [];
    setPhase('scanning');
    setErrorMsg(null);

    try {
      const existingItems = await listItems();
      const fpMap = new Map(existingItems.map((it) => [it.fingerprint, it.id]));
      const result = await scanFilesInWorker(files, fpMap, relativePaths);

      if (scanCancelledRef.current) {
        await discardScanInWorker(result.report.scanId).catch(() => {});
        return;
      }

      setReport(result.report);
      setImportMode(result.report.recommendedMode);
      setSkipDuplicates(true);
      setBatchCategoryOverride('auto');
      setTitle(result.report.suggestedTitle);
      setAuthor(result.report.suggestedAuthor);
      setYearInput(result.report.suggestedYear ? String(result.report.suggestedYear) : '');
      setCategory(result.report.suggestedCategory);
      setOrderedTracks(result.report.readyTracks);
      setDuplicateMode('new');
      setActiveItemId(null);
      setProgress(null);
      setShowSkipped(false);
      setPhase('preview');
    } catch (err) {
      if (scanCancelledRef.current) return;
      const msg = err instanceof Error ? err.message : '';
      setErrorMsg(msg && msg !== 'undefined' ? msg : 'Failed to inspect selected files.');
      setPhase('error');
    }
  }

  async function handleFilesSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    await startScan(Array.from(fileList));
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    void handleFilesSelected(e.dataTransfer.files);
  }

  function moveTrack(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= orderedTracks.length) return;
    const next = [...orderedTracks];
    const current = next[index];
    const swap = next[target];
    if (!current || !swap) return;
    next[index] = swap;
    next[target] = current;
    setOrderedTracks(next);
  }

  const allGroups: ImportGroupSummary[] = report?.groups ?? [];
  const hasMultipleGroups = allGroups.length > 1;
  const duplicateGroupCount = allGroups.filter((g) => g.duplicateItemId !== null).length;
  const groupsToCommit = skipDuplicates
    ? allGroups.filter((g) => g.duplicateItemId === null)
    : allGroups;
  const hasOnlyLooseTracks = allGroups.every((g) => !g.isFromZip);

  function completeImportReset(imported: LibraryItem | LibraryItem[]) {
    committedResultRef.current = null;
    committedBatchRef.current = null;
    pendingBatchIdsRef.current = [];
    setReport(null);
    setActiveItemId(null);
    setDuplicateMode('new');
    setProgress(null);
    setPhase('pick');
    onImported(imported);
  }

  async function handleCommitTransfer() {
    if (!report || orderedTracks.length === 0) return;
    setPhase('transferring');
    setErrorMsg(null);
    void requestPersistentStorage();
    const releaseWakeLock = await acquireScreenWakeLock();

    try {
      if (importMode === 'split' && allGroups.length > 1) {
        if (committedBatchRef.current) {
          await saveItemsWithChaptersBatch(committedBatchRef.current);
          completeImportReset(committedBatchRef.current.map((r) => r.item));
          return;
        }

        if (groupsToCommit.length === 0) {
          await discardScanInWorker(report.scanId).catch(() => {});
          completeImportReset([]);
          return;
        }

        const specs: BatchCommitSpec[] = groupsToCommit.map((grp, idx) => {
          const stableId = pendingBatchIdsRef.current[idx] ?? createSafeId();
          pendingBatchIdsRef.current[idx] = stableId;
          const resolvedCategory =
            !grp.isFromZip && batchCategoryOverride !== 'auto'
              ? batchCategoryOverride
              : grp.mediaCategory;

          return {
            itemId: stableId,
            title: grp.title,
            author: grp.author,
            year: grp.year,
            mediaCategory: resolvedCategory,
            orderedTempIds: grp.trackTempIds,
            fingerprint: grp.fingerprint,
          };
        });

        const results = await commitBatchImportInWorker({
          scanId: report.scanId,
          specs,
          onProgress: (info) => setProgress(info),
        });

        committedBatchRef.current = results;
        await saveItemsWithChaptersBatch(results);
        completeImportReset(results.map((r) => r.item));
        return;
      }

      if (committedResultRef.current) {
        await saveItemWithChapters(
          committedResultRef.current.item,
          committedResultRef.current.chapters,
        );
        completeImportReset(committedResultRef.current.item);
        return;
      }

      const mergeTargetId = duplicateMode === 'merge' ? report.duplicateItemId : null;
      const existingItem = mergeTargetId ? await getItem(mergeTargetId) : undefined;
      const existingChapters = mergeTargetId ? await listChaptersByItem(mergeTargetId) : [];

      let tracksToCommit = orderedTracks;
      if (mergeTargetId && existingItem) {
        const existingKeys = new Set(
          existingChapters.map((c) => `${c.title}:${c.fileSizeBytes}`),
        );
        tracksToCommit = orderedTracks.filter((t) => {
          const trackTitle = t.detectedTitle ?? t.fileName;
          return (
            !existingKeys.has(`${trackTitle}:${t.sizeBytes}`) &&
            !existingKeys.has(`${t.fileName}:${t.sizeBytes}`)
          );
        });
      }

      const targetId = mergeTargetId ?? activeItemId ?? createSafeId();
      setActiveItemId(targetId);

      const parsedYear = yearInput.trim() ? Number.parseInt(yearInput.trim(), 10) : null;
      const safeYear = parsedYear && Number.isFinite(parsedYear) ? parsedYear : null;

      if (mergeTargetId && existingItem && tracksToCommit.length === 0) {
        const updatedExisting: LibraryItem = {
          ...existingItem,
          title: title.trim() || existingItem.title,
          author: author.trim() || existingItem.author,
          year: safeYear ?? existingItem.year,
          mediaCategory: category,
          updatedAt: Date.now(),
        };
        await saveItemWithChapters(updatedExisting, existingChapters);
        await discardScanInWorker(report.scanId).catch(() => {});
        completeImportReset(updatedExisting);
        return;
      }

      const { item, chapters } = await commitImportInWorker({
        scanId: report.scanId,
        itemId: targetId,
        title,
        author,
        year: safeYear,
        mediaCategory: category,
        orderedTempIds: tracksToCommit.map((t) => t.tempId),
        skipCoverWrite: Boolean(existingItem?.coverSource),
        onProgress: (info) => setProgress(info),
      });

      if (mergeTargetId && existingItem) {
        const appended = chapters.map((ch, idx) => ({
          ...ch,
          chapterNumber: existingChapters.length + idx + 1,
        }));
        const merged = [...existingChapters, ...appended];
        const updatedItem: LibraryItem = {
          ...existingItem,
          title: title.trim() || existingItem.title,
          author: author.trim() || existingItem.author,
          year: safeYear ?? existingItem.year,
          mediaCategory: category,
          chapterCount: merged.length,
          totalDurationSec: merged.reduce((sum, c) => sum + c.durationSec, 0),
          completionState:
            existingItem.completionState === 'completed' && appended.length > 0
              ? 'in_progress'
              : existingItem.completionState,
          updatedAt: Date.now(),
        };
        committedResultRef.current = { item: updatedItem, chapters: merged };
        await saveItemWithChapters(updatedItem, merged);
        completeImportReset(updatedItem);
        return;
      }

      committedResultRef.current = { item, chapters };
      await saveItemWithChapters(item, chapters);
      completeImportReset(item);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setErrorMsg(
        msg && msg !== 'undefined'
          ? msg
          : 'Transfer interrupted (device storage quota or Private Browsing limit may be reached).',
      );
      setPhase('error');
    } finally {
      await releaseWakeLock();
    }
  }

  const confirmCount =
    importMode === 'split' && hasMultipleGroups ? groupsToCommit.length : orderedTracks.length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import Media"
      className="fixed inset-0 z-50 flex items-end justify-center bg-overlay p-0 md:items-center md:p-4"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-line bg-surface pb-[env(safe-area-inset-bottom)] md:rounded-2xl md:pb-0">
        <div className="flex items-center justify-between border-b border-line px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-center gap-2.5">
            <FileArchive className="h-5 w-5 text-accent" aria-hidden="true" />
            <h2 className="text-lg font-bold">Import Media</h2>
          </div>
          <button
            type="button"
            disabled={phase === 'transferring'}
            onClick={() => void handleClose()}
            aria-label="Close import modal"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary disabled:opacity-40"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {phase === 'pick' ? (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDrop}
              className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-line bg-canvas/60 p-5 text-center sm:p-8"
            >
              <Upload className="h-7 w-7 text-accent" aria-hidden="true" />
              <p className="mt-3 text-base font-semibold">Choose files or folder</p>
              <p className="mt-1 text-xs text-text-secondary">ZIP · MP3 · M4A · M4B · FLAC · MP4</p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={isAndroid ? undefined : PHONE_SAFE_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  void handleFilesSelected(e.target.files);
                  e.target.value = '';
                }}
              />
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => openFilePicker()}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-on-accent transition hover:bg-accent-hover"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>Choose Files</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleChooseFolder()}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface px-5 text-sm font-semibold text-text-primary transition hover:bg-tint-strong"
                >
                  <FolderOpen className="h-4 w-4 text-accent" aria-hidden="true" />
                  <span>Choose Folder</span>
                </button>
              </div>
              {hasNativeBridge ? (
                <button
                  type="button"
                  onClick={() => void handleNativeScan(() => scanNativeDeviceAudio('all'))}
                  className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-full border border-accent/40 bg-tint px-4 text-xs font-semibold text-accent transition hover:bg-tint-strong"
                >
                  <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Scan Phone Audio Library</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => openFilePicker({ unrestricted: true })}
                className="mt-2.5 min-h-8 text-xs font-medium text-text-secondary underline-offset-2 hover:text-text-primary hover:underline"
              >
                All file formats (.zip / .m4b)
              </button>
              {scanNotice ? (
                <p
                  role="status"
                  className="mt-3 rounded-xl border border-line bg-surface px-3.5 py-2 text-xs text-text-primary"
                >
                  {scanNotice}
                </p>
              ) : null}
            </div>
          ) : null}

          {phase === 'scanning' ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-accent" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium">Scanning files &amp; metadata…</p>
            </div>
          ) : null}

          {phase === 'preview' && report ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-canvas p-3 text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-accent">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {orderedTracks.length} ready
                </span>
                {report.ignoredOrUnsupported.length > 0 ? (
                  <>
                    <span className="text-text-secondary">·</span>
                    <span className="text-text-secondary">
                      {report.ignoredOrUnsupported.length} skipped
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowSkipped((s) => !s)}
                      className="ml-auto font-medium text-warn-icon underline"
                    >
                      {showSkipped ? 'Hide skipped' : 'Details'}
                    </button>
                  </>
                ) : null}
              </div>

              {showSkipped && report.ignoredOrUnsupported.length > 0 ? (
                <div className="max-h-36 space-y-2 overflow-y-auto rounded-xl border border-warn-border bg-warn-bg p-3 text-xs">
                  {report.ignoredOrUnsupported.map((skipped) => (
                    <div
                      key={skipped.tempId}
                      className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                    >
                      <span className="truncate font-medium text-warn-text">{skipped.fileName}</span>
                      <span className="break-words text-[11px] text-warn-muted sm:text-right">
                        {skipped.reason}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}

              {hasMultipleGroups ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setImportMode('split')}
                    className={`min-h-9 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                      importMode === 'split'
                        ? 'bg-accent text-on-accent'
                        : 'border border-line bg-canvas text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    Separate Items ({allGroups.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('single')}
                    className={`min-h-9 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                      importMode === 'single'
                        ? 'bg-accent text-on-accent'
                        : 'border border-line bg-canvas text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    Combine into 1 Book / Album
                  </button>
                </div>
              ) : null}

              {importMode === 'split' && hasMultipleGroups ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-xs">
                    <span className="text-text-secondary">
                      Importing{' '}
                      <strong className="text-text-primary">{groupsToCommit.length}</strong>{' '}
                      {groupsToCommit.length === 1 ? 'item' : 'items'} independently (each ZIP keeps
                      its chapters; loose songs stay separate).
                    </span>

                    {hasOnlyLooseTracks ? (
                      <select
                        aria-label="Override batch media type"
                        value={batchCategoryOverride}
                        onChange={(e) =>
                          setBatchCategoryOverride(e.target.value as 'auto' | MediaCategory)
                        }
                        className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs text-text-primary"
                      >
                        <option value="auto">Auto-detect type</option>
                        <option value="music">All as Music</option>
                        <option value="audiobook">All as Audiobooks</option>
                        <option value="podcast_audio">All as Podcasts</option>
                      </select>
                    ) : null}
                  </div>

                  {duplicateGroupCount > 0 ? (
                    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-warn-border bg-warn-bg px-3.5 py-2 text-xs text-warn-text">
                      <input
                        type="checkbox"
                        checked={skipDuplicates}
                        onChange={(e) => setSkipDuplicates(e.target.checked)}
                        className="h-4 w-4 accent-accent"
                      />
                      <span>
                        Skip {duplicateGroupCount}{' '}
                        {duplicateGroupCount === 1 ? 'item' : 'items'} already in library
                      </span>
                    </label>
                  ) : null}

                  <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                    {groupsToCommit.slice(0, 100).map((grp) => {
                      const effectiveCat =
                        !grp.isFromZip && batchCategoryOverride !== 'auto'
                          ? batchCategoryOverride
                          : grp.mediaCategory;

                      return (
                        <div
                          key={grp.groupId}
                          className="flex items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-text-primary">{grp.title}</p>
                            <p className="truncate text-[11px] text-text-secondary">
                              {grp.author}
                              {grp.isFromZip ? ` · ${grp.trackTempIds.length} ch` : ''}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full bg-tint px-2.5 py-0.5 text-[10px] font-semibold text-accent">
                            {categoryBadgeLabel(effectiveCat)}
                          </span>
                        </div>
                      );
                    })}
                    {groupsToCommit.length > 100 ? (
                      <p className="pt-1 text-center text-[11px] text-text-secondary">
                        + {groupsToCommit.length - 100} more queued
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : (
                <>
                  {report.duplicateItemId ? (
                    <div className="rounded-xl border border-warn-border bg-warn-bg p-3 text-xs">
                      <p className="font-semibold text-warn-text">
                        Matching book already exists in your library
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setDuplicateMode('merge')}
                          className={`min-h-11 rounded-full px-4 font-semibold ${
                            duplicateMode === 'merge'
                              ? 'bg-accent text-on-accent'
                              : 'border border-line text-text-primary'
                          }`}
                        >
                          Merge Missing Chapters
                        </button>
                        <button
                          type="button"
                          onClick={() => setDuplicateMode('new')}
                          className={`min-h-11 rounded-full px-4 font-semibold ${
                            duplicateMode === 'new'
                              ? 'bg-accent text-on-accent'
                              : 'border border-line text-text-primary'
                          }`}
                        >
                          Import as Separate Copy
                        </button>
                      </div>
                    </div>
                  ) : null}

                  <div className="grid gap-3 md:grid-cols-[96px_1fr]">
                    <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-xl bg-canvas">
                      {report.coverPreviewBlobUrl ? (
                        <img
                          src={report.coverPreviewBlobUrl}
                          alt="Book cover preview"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <GenreCoverFallback mediaCategory={category} />
                      )}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="block text-xs">
                        <span className="text-text-secondary">Title</span>
                        <input
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-text-primary"
                        />
                      </label>
                      <label className="block text-xs">
                        <span className="text-text-secondary">Author / Creator</span>
                        <input
                          value={author}
                          onChange={(e) => setAuthor(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-text-primary"
                        />
                      </label>
                      <label className="block text-xs">
                        <span className="text-text-secondary">Year</span>
                        <input
                          value={yearInput}
                          onChange={(e) => setYearInput(e.target.value)}
                          placeholder="e.g. 2024"
                          inputMode="numeric"
                          className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-text-primary"
                        />
                      </label>
                      <label className="block text-xs">
                        <span className="text-text-secondary">Media Type</span>
                        <select
                          value={category}
                          onChange={(e) => setCategory(e.target.value as MediaCategory)}
                          className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-text-primary"
                        >
                          <option value="audiobook">Audiobook</option>
                          <option value="music">Music / Album</option>
                          <option value="podcast_audio">Audio Podcast</option>
                          <option value="podcast_video">Video Podcast</option>
                          <option value="video_knowledge">Video Knowledge</option>
                        </select>
                      </label>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                      Chapter Order ({orderedTracks.length})
                    </p>
                    <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                      {orderedTracks.map((track, idx) => (
                        <div
                          key={track.tempId}
                          className="flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-xs"
                        >
                          <span className="w-6 shrink-0 tabular-nums text-text-secondary">
                            {idx + 1}.
                          </span>
                          <span className="min-w-0 flex-1 truncate font-medium">
                            {track.detectedTitle ?? track.fileName}
                          </span>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveTrack(idx, -1)}
                            aria-label={`Move ${track.fileName} up`}
                            className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary hover:bg-tint-strong disabled:opacity-30"
                          >
                            <ArrowUp className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === orderedTracks.length - 1}
                            onClick={() => moveTrack(idx, 1)}
                            aria-label={`Move ${track.fileName} down`}
                            className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-secondary hover:bg-tint-strong disabled:opacity-30"
                          >
                            <ArrowDown className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : null}

          {phase === 'transferring' ? (
            <div className="space-y-3 py-8 text-center">
              <Loader2 className="mx-auto h-8 w-8 animate-spin text-accent" aria-hidden="true" />
              <p className="text-sm font-semibold">Saving to offline storage…</p>
              {progress ? (
                <>
                  <p className="truncate px-2 text-xs text-text-secondary">
                    {progress.completedCount} of {progress.totalCount} · {progress.currentFileName}
                  </p>
                  <div className="mx-auto h-2 w-full max-w-sm overflow-hidden rounded-full bg-canvas">
                    <div
                      className="h-full bg-accent transition-all"
                      style={{
                        width: `${Math.round(
                          (progress.completedCount / Math.max(1, progress.totalCount)) * 100,
                        )}%`,
                      }}
                    />
                  </div>
                </>
              ) : null}
            </div>
          ) : null}

          {phase === 'error' ? (
            <div className="space-y-3 rounded-xl border border-danger-border bg-danger-bg p-4 text-sm">
              <div className="flex items-start gap-2.5 text-danger-text">
                <AlertCircle
                  className="mt-0.5 h-5 w-5 shrink-0 text-danger-icon"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold">Import interrupted</p>
                  <p className="mt-1 break-words text-xs text-danger-text">{errorMsg}</p>
                </div>
              </div>
              {report ? (
                <button
                  type="button"
                  onClick={() => void handleCommitTransfer()}
                  className="min-h-11 rounded-full bg-accent px-5 text-xs font-semibold text-on-accent hover:bg-accent-hover"
                >
                  Retry Remaining
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setPhase('pick')}
                  className="min-h-11 rounded-full border border-line px-4 text-xs font-medium text-text-primary hover:bg-tint"
                >
                  Try Again
                </button>
              )}
            </div>
          ) : null}
        </div>

        {phase === 'preview' ? (
          <div className="flex items-center justify-end gap-3 border-t border-line px-4 py-3.5 sm:px-5 sm:py-4">
            <button
              type="button"
              onClick={() => void handleClose()}
              className="min-h-11 rounded-full border border-line px-5 text-sm font-medium text-text-primary hover:bg-tint-strong"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={confirmCount === 0}
              onClick={() => void handleCommitTransfer()}
              className="min-h-11 rounded-full bg-accent px-6 text-sm font-semibold text-on-accent transition hover:bg-accent-hover disabled:opacity-40"
            >
              Confirm Import ({confirmCount})
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
