import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FileArchive,
  HelpCircle,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { acquireScreenWakeLock } from '../../lib/import/wake-lock';
import { requestPersistentStorage } from '../../lib/storage/capabilities';
import { getItem, listChaptersByItem, listItems, saveItemWithChapters } from '../../lib/storage/db';
import { createSafeId } from '../../lib/storage/id';
import {
  commitImportInWorker,
  deleteOpfsDir,
  discardScanInWorker,
  scanFilesInWorker,
} from '../../lib/storage/opfs-client';
import type { ImportProgressInfo } from '../../lib/storage/opfs-worker-protocol';
import type {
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
  onImported: (item: LibraryItem) => void;
}

const PHONE_SAFE_ACCEPT =
  '.zip,.mp3,.m4a,.m4b,.aac,.mp4,.m4v,.webm,audio/*,video/mp4,video/webm,application/zip,application/x-zip-compressed';

export function ImportModal({ open, onClose, onImported }: ImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scanCancelledRef = useRef(false);
  const isAndroid =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

  function openFilePicker(unrestricted = false) {
    const input = fileInputRef.current;
    if (!input) return;
    if (unrestricted || isAndroid) {
      input.removeAttribute('accept');
    } else {
      input.setAttribute('accept', PHONE_SAFE_ACCEPT);
    }
    input.click();
  }
  const committedResultRef = useRef<{
    item: LibraryItem;
    chapters: TrackChapter[];
  } | null>(null);

  const [phase, setPhase] = useState<'pick' | 'scanning' | 'preview' | 'transferring' | 'error'>(
    'pick',
  );
  const [showPhoneTip, setShowPhoneTip] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);
  const [report, setReport] = useState<ImportScanReport | null>(null);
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

  async function handleClose() {
    if (phase === 'transferring') return;
    if (phase === 'scanning') {
      scanCancelledRef.current = true;
    }
    if (report?.scanId) {
      await discardScanInWorker(report.scanId).catch(() => {});
    }
    if (phase === 'error' && activeItemId && duplicateMode !== 'merge') {
      await deleteOpfsDir(`books/${activeItemId}`).catch(() => {});
    }
    committedResultRef.current = null;
    setPhase('pick');
    setReport(null);
    setErrorMsg(null);
    setProgress(null);
    setActiveItemId(null);
    onClose();
  }

  async function handleFilesSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    scanCancelledRef.current = false;
    committedResultRef.current = null;
    setPhase('scanning');
    setErrorMsg(null);

    try {
      const existingItems = await listItems();
      const fpMap = new Map(existingItems.map((it) => [it.fingerprint, it.id]));
      const result = await scanFilesInWorker(files, fpMap);

      if (scanCancelledRef.current) {
        await discardScanInWorker(result.report.scanId).catch(() => {});
        return;
      }

      setReport(result.report);
      setTitle(result.report.suggestedTitle);
      setAuthor(result.report.suggestedAuthor);
      setYearInput(result.report.suggestedYear ? String(result.report.suggestedYear) : '');
      setCategory(result.report.suggestedCategory);
      setOrderedTracks(result.report.readyTracks);
      setDuplicateMode('new');
      setActiveItemId(null);
      setProgress(null);
      setShowSkipped(result.report.ignoredOrUnsupported.length > 0);
      setPhase('preview');
    } catch (err) {
      if (scanCancelledRef.current) return;
      const msg = err instanceof Error ? err.message : '';
      setErrorMsg(msg && msg !== 'undefined' ? msg : 'Failed to inspect selected files.');
      setPhase('error');
    }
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

  async function handleCommitTransfer() {
    if (!report || orderedTracks.length === 0) return;
    setPhase('transferring');
    setErrorMsg(null);
    void requestPersistentStorage();
    const releaseWakeLock = await acquireScreenWakeLock();

    function completeImportReset(importedItem: LibraryItem) {
      committedResultRef.current = null;
      setReport(null);
      setActiveItemId(null);
      setDuplicateMode('new');
      setProgress(null);
      setPhase('pick');
      onImported(importedItem);
    }

    try {
      // If OPFS commit already succeeded and only IDB write failed earlier, retry saving IDB directly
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
        committedResultRef.current = null;
        setReport(null);
        setActiveItemId(null);
        setDuplicateMode('new');
        setProgress(null);
        setPhase('pick');
        onImported(updatedItem);
        return;
      }

      committedResultRef.current = { item, chapters };
      await saveItemWithChapters(item, chapters);
      committedResultRef.current = null;
      setReport(null);
      setActiveItemId(null);
      setDuplicateMode('new');
      setProgress(null);
      setPhase('pick');
      onImported(item);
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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import Audiobooks and Video Podcasts"
      className="fixed inset-0 z-50 flex items-end justify-center bg-overlay p-0 md:items-center md:p-4"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-line bg-surface pb-[env(safe-area-inset-bottom)] md:rounded-2xl md:pb-0">
        <div className="flex items-center justify-between border-b border-line px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-center gap-2.5">
            <FileArchive className="h-5 w-5 text-accent" aria-hidden="true" />
            <h2 className="text-lg font-bold">Import Audiobooks &amp; Podcasts</h2>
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
            <>
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-line bg-canvas/60 p-5 text-center sm:p-8"
              >
                <Upload className="h-8 w-8 text-accent" aria-hidden="true" />
                <p className="mt-3 text-base font-semibold">
                  Select a .zip book or audio/video files
                </p>
                <p className="mt-1 max-w-md text-xs text-text-secondary">
                  Supports .zip archives, .mp3, .m4a, .m4b, .aac, and .mp4/.webm video podcasts.
                  Everything stays offline on your device.
                </p>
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
                <button
                  type="button"
                  onClick={() => openFilePicker(false)}
                  className="mt-5 min-h-11 rounded-full bg-accent px-6 text-sm font-semibold text-on-accent transition hover:bg-accent-hover"
                >
                  Choose Files from Device
                </button>
                <button
                  type="button"
                  onClick={() => openFilePicker(true)}
                  className="mt-2 min-h-9 text-xs font-medium text-text-secondary underline-offset-2 hover:text-text-primary hover:underline"
                >
                  Browse all files (.zip / .m4b fallback)
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowPhoneTip((v) => !v)}
                className="flex min-h-11 items-center gap-2 text-xs font-medium text-text-secondary hover:text-text-primary"
              >
                <HelpCircle className="h-4 w-4 text-accent" aria-hidden="true" />
                <span>How importing works on iPhone &amp; Android</span>
              </button>

              {showPhoneTip ? (
                <div className="rounded-xl border border-line bg-canvas p-4 text-xs leading-relaxed text-text-secondary">
                  <p className="font-semibold text-text-primary">Phone Files Picker Guide</p>
                  <ul className="mt-2 list-disc space-y-1 pl-4">
                    <li>
                      <strong className="text-text-primary">iPhone / iPad:</strong> Tap{' '}
                      <em>Choose Files</em> → browse <em>Files → Downloads / iCloud Drive</em>, and
                      pick a `.zip` archive or tap <strong>Select</strong> to multi-select chapter
                      MP3s.
                    </li>
                    <li>
                      <strong className="text-text-primary">Android:</strong> Pick `.zip` or long-press
                      multiple audio/video files inside your <em>Downloads</em> folder.
                    </li>
                  </ul>
                </div>
              ) : null}
            </>
          ) : null}

          {phase === 'scanning' ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-accent" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium">
                Scanning archive &amp; verifying chapter metadata…
              </p>
            </div>
          ) : null}

          {phase === 'preview' && report ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-canvas p-3 text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-accent">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {orderedTracks.length} ready
                </span>
                <span className="text-text-secondary">·</span>
                <span className="text-text-secondary">
                  {report.ignoredOrUnsupported.length} ignored / unsupported
                </span>
                {report.ignoredOrUnsupported.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setShowSkipped((s) => !s)}
                    className="ml-auto font-medium text-warn-icon underline"
                  >
                    {showSkipped ? 'Hide skipped details' : 'Show skipped details'}
                  </button>
                ) : null}
              </div>

              {showSkipped && report.ignoredOrUnsupported.length > 0 ? (
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-warn-border bg-warn-bg p-3 text-xs">
                  {report.ignoredOrUnsupported.map((skipped) => (
                    <div key={skipped.tempId} className="flex justify-between gap-2">
                      <span className="truncate font-medium text-warn-text">{skipped.fileName}</span>
                      <span className="shrink-0 text-warn-muted">{skipped.reason}</span>
                    </div>
                  ))}
                </div>
              ) : null}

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
            </div>
          ) : null}

          {phase === 'transferring' ? (
            <div className="space-y-3 py-8 text-center">
              <Loader2 className="mx-auto h-8 w-8 animate-spin text-accent" aria-hidden="true" />
              <p className="text-sm font-semibold">
                Keep screen open while transferring chapters…
              </p>
              {progress ? (
                <>
                  <p className="text-xs text-text-secondary">
                    Chapter {progress.completedCount} of {progress.totalCount} ·{' '}
                    {progress.currentFileName}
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
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger-icon" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Import interrupted</p>
                  <p className="mt-1 text-xs text-danger-text">{errorMsg}</p>
                </div>
              </div>
              {report ? (
                <button
                  type="button"
                  onClick={() => void handleCommitTransfer()}
                  className="min-h-11 rounded-full bg-accent px-5 text-xs font-semibold text-on-accent hover:bg-accent-hover"
                >
                  Retry Remaining Chapters
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setPhase('pick')}
                  className="min-h-11 rounded-full border border-line px-4 text-xs font-medium text-text-primary hover:bg-tint"
                >
                  Try Another File
                </button>
              )}
            </div>
          ) : null}
        </div>

        {phase === 'preview' ? (
          <div className="flex items-center justify-end gap-3 border-t border-line px-5 py-4">
            <button
              type="button"
              onClick={() => void handleClose()}
              className="min-h-11 rounded-full border border-line px-5 text-sm font-medium text-text-primary hover:bg-tint-strong"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={orderedTracks.length === 0}
              onClick={() => void handleCommitTransfer()}
              className="min-h-11 rounded-full bg-accent px-6 text-sm font-semibold text-on-accent transition hover:bg-accent-hover disabled:opacity-40"
            >
              Confirm Import ({orderedTracks.length})
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
