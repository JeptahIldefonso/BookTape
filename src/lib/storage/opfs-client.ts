import type {
  ImportScanReport,
  LibraryItem,
  MediaCategory,
  PlaybackProgress,
  TrackChapter,
} from '../../types/media';
import { createSafeId } from './id';
import type {
  BatchCommitSpec,
  ImportProgressInfo,
  WorkerEvent,
  WorkerRequest,
  WorkerResponse,
} from './opfs-worker-protocol';

interface PendingCall {
  resolve: (res: Extract<WorkerResponse, { ok: true }>) => void;
  reject: (err: Error) => void;
}

let workerInstance: Worker | null = null;
const pendingCalls = new Map<string, PendingCall>();
const progressListeners = new Map<string, (progress: ImportProgressInfo) => void>();

function isWorkerEvent(data: WorkerResponse | WorkerEvent): data is WorkerEvent {
  return 'event' in data;
}

function failAllPending(reason: string): void {
  for (const [id, pending] of pendingCalls.entries()) {
    pendingCalls.delete(id);
    pending.reject(new Error(reason));
  }
  progressListeners.clear();
  workerInstance = null;
}

function getMediaWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('../../workers/media-worker.ts', import.meta.url), {
      type: 'module',
    });
    workerInstance.addEventListener('error', (event: ErrorEvent) => {
      failAllPending(event.message || 'Media worker crashed unexpectedly.');
    });
    workerInstance.addEventListener('messageerror', () => {
      failAllPending('Media worker failed to deserialize response.');
    });
    workerInstance.addEventListener(
      'message',
      (event: MessageEvent<WorkerResponse | WorkerEvent>) => {
        const msg = event.data;
        if (isWorkerEvent(msg)) {
          if (msg.event === 'IMPORT_PROGRESS') {
            progressListeners.get(msg.progress.scanId)?.(msg.progress);
          }
          return;
        }

        const pending = pendingCalls.get(msg.id);
        if (!pending) return;
        pendingCalls.delete(msg.id);

        if (msg.ok) {
          pending.resolve(msg);
        } else {
          const err = new Error(msg.errorMessage);
          err.name = msg.errorName;
          pending.reject(err);
        }
      },
    );
  }
  return workerInstance;
}

function callWorker(req: WorkerRequest): Promise<Extract<WorkerResponse, { ok: true }>> {
  const worker = getMediaWorker();
  return new Promise((resolve, reject) => {
    pendingCalls.set(req.id, { resolve, reject });
    worker.postMessage(req);
  });
}

export async function writeOpfsBlob(path: string, blob: Blob): Promise<number> {
  const res = await callWorker({
    id: createSafeId(),
    type: 'WRITE_OPFS_BLOB',
    path,
    blob,
  });
  if (res.type !== 'WRITE_OPFS_BLOB') {
    throw new Error(`Unexpected worker response: ${res.type}`);
  }
  return res.bytesWritten;
}

export async function readOpfsFile(path: string, mimeType: string): Promise<File> {
  const res = await callWorker({
    id: createSafeId(),
    type: 'READ_OPFS_FILE',
    path,
    mimeType,
  });
  if (res.type !== 'READ_OPFS_FILE') {
    throw new Error(`Unexpected worker response: ${res.type}`);
  }
  return res.file;
}

export async function deleteOpfsDir(dirPath: string): Promise<void> {
  const res = await callWorker({
    id: createSafeId(),
    type: 'DELETE_OPFS_DIR',
    dirPath,
  });
  if (res.type !== 'DELETE_OPFS_DIR') {
    throw new Error(`Unexpected worker response: ${res.type}`);
  }
}

export async function scanFilesInWorker(
  files: File[],
  existingFingerprints: Map<string, string>,
  relativePaths?: string[],
): Promise<{
  report: ImportScanReport;
  coverBytes: Uint8Array | null;
  coverMimeType: string | null;
  fingerprint: string;
}> {
  const res = await callWorker({
    id: createSafeId(),
    type: 'SCAN_INPUT',
    files,
    relativePaths,
    existingFingerprints: Array.from(existingFingerprints.entries()),
  });
  if (res.type !== 'SCAN_INPUT') {
    throw new Error(`Unexpected worker response: ${res.type}`);
  }

  let coverPreviewBlobUrl: string | null = null;
  if (res.coverBytes && res.coverMimeType) {
    const copy = new Uint8Array(res.coverBytes.byteLength);
    copy.set(res.coverBytes);
    coverPreviewBlobUrl = URL.createObjectURL(new Blob([copy], { type: res.coverMimeType }));
  }

  return {
    report: { ...res.report, coverPreviewBlobUrl },
    coverBytes: res.coverBytes,
    coverMimeType: res.coverMimeType,
    fingerprint: res.fingerprint,
  };
}

export async function commitImportInWorker(params: {
  scanId: string;
  itemId: string;
  title: string;
  author: string;
  year: number | null;
  mediaCategory: MediaCategory;
  orderedTempIds: string[];
  skipCoverWrite?: boolean;
  onProgress?: (progress: ImportProgressInfo) => void;
}): Promise<{ item: LibraryItem; chapters: TrackChapter[] }> {
  if (params.onProgress) {
    progressListeners.set(params.scanId, params.onProgress);
  }
  try {
    const res = await callWorker({
      id: createSafeId(),
      type: 'COMMIT_IMPORT',
      scanId: params.scanId,
      itemId: params.itemId,
      title: params.title,
      author: params.author,
      year: params.year,
      mediaCategory: params.mediaCategory,
      orderedTempIds: params.orderedTempIds,
      skipCoverWrite: params.skipCoverWrite,
    });
    if (res.type !== 'COMMIT_IMPORT') {
      throw new Error(`Unexpected worker response: ${res.type}`);
    }
    return { item: res.item, chapters: res.chapters };
  } finally {
    progressListeners.delete(params.scanId);
  }
}

export async function commitBatchImportInWorker(params: {
  scanId: string;
  specs: BatchCommitSpec[];
  onProgress?: (progress: ImportProgressInfo) => void;
}): Promise<Array<{ item: LibraryItem; chapters: TrackChapter[] }>> {
  if (params.onProgress) {
    progressListeners.set(params.scanId, params.onProgress);
  }
  try {
    const res = await callWorker({
      id: createSafeId(),
      type: 'COMMIT_IMPORT_BATCH',
      scanId: params.scanId,
      specs: params.specs,
    });
    if (res.type !== 'COMMIT_IMPORT_BATCH') {
      throw new Error(`Unexpected worker response: ${res.type}`);
    }
    return res.results;
  } finally {
    progressListeners.delete(params.scanId);
  }
}

export async function discardScanInWorker(scanId: string): Promise<void> {
  await callWorker({
    id: createSafeId(),
    type: 'DISCARD_SCAN',
    scanId,
  });
}

export async function exportBookZipInWorker(
  item: LibraryItem,
  chapters: TrackChapter[],
  progress?: PlaybackProgress | null,
): Promise<File> {
  const res = await callWorker({
    id: createSafeId(),
    type: 'EXPORT_BOOK_ZIP',
    item,
    chapters,
    progress,
  });
  if (res.type !== 'EXPORT_BOOK_ZIP') {
    throw new Error(`Unexpected worker response: ${res.type}`);
  }
  return res.file;
}
