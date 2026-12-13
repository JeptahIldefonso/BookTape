/// <reference lib="webworker" />

import type {
  WorkerEvent,
  WorkerRequest,
  WorkerResponse,
} from '../lib/storage/opfs-worker-protocol';
import { buildPortableBookZip } from './export-ops';
import {
  commitBatchImportsToOpfs,
  commitScannedImportToOpfs,
  scanInputFiles,
  type ScannedImportSession,
} from './import-ops';
import { configure } from '@zip.js/zip.js';
import {
  deleteOpfsDirectory,
  readTypedOpfsFile,
  writeStreamAtomicSync,
  type OpfsDirHandleLike,
} from './opfs-ops';

// media-worker already runs off the main thread; disable nested codec child workers
// which fail in bundled ES module workers across Vite/Safari/restricted CSP builds.
configure({ useWebWorkers: false });

declare const self: DedicatedWorkerGlobalScope;

const activeScans = new Map<string, { session: ScannedImportSession; verifiedIds: Set<string> }>();

async function getOpfsRoot(): Promise<OpfsDirHandleLike> {
  if (!navigator.storage?.getDirectory) {
    throw new Error('OPFS is not supported in this browser context');
  }
  return navigator.storage.getDirectory();
}

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  void handleWorkerMessage(event.data);
});

async function handleWorkerMessage(req: WorkerRequest): Promise<void> {
  try {
    if (req.type === 'SCAN_INPUT') {
      const session = await scanInputFiles(req.files, {
        existingFingerprints: new Map(req.existingFingerprints),
        relativePaths: req.relativePaths,
      });
      activeScans.set(session.report.scanId, {
        session,
        verifiedIds: new Set<string>(),
      });
      const reply: WorkerResponse = {
        id: req.id,
        ok: true,
        type: 'SCAN_INPUT',
        report: session.report,
        coverBytes: session.coverBytes,
        coverMimeType: session.coverMimeType,
        fingerprint: session.fingerprint,
      };
      self.postMessage(reply);
      return;
    }

    if (req.type === 'DISCARD_SCAN') {
      const entry = activeScans.get(req.scanId);
      if (entry) {
        activeScans.delete(req.scanId);
        await entry.session.cleanup();
      }
      const reply: WorkerResponse = {
        id: req.id,
        ok: true,
        type: 'DISCARD_SCAN',
      };
      self.postMessage(reply);
      return;
    }

    const root = await getOpfsRoot();

    if (req.type === 'COMMIT_IMPORT') {
      const entry = activeScans.get(req.scanId);
      if (!entry) {
        throw new Error('Import scan session expired or was discarded. Please select files again.');
      }

      const result = await commitScannedImportToOpfs({
        root,
        scan: entry.session,
        itemId: req.itemId,
        title: req.title,
        author: req.author,
        year: req.year,
        mediaCategory: req.mediaCategory,
        orderedTempIds: req.orderedTempIds,
        skipCoverWrite: req.skipCoverWrite,
        verifiedTrackIds: entry.verifiedIds,
        onChapterVerified: (tempId) => {
          entry.verifiedIds.add(tempId);
        },
        onProgress: (progress) => {
          const evt: WorkerEvent = {
            event: 'IMPORT_PROGRESS',
            progress: {
              scanId: req.scanId,
              ...progress,
            },
          };
          self.postMessage(evt);
        },
      });

      activeScans.delete(req.scanId);
      await entry.session.cleanup();

      const reply: WorkerResponse = {
        id: req.id,
        ok: true,
        type: 'COMMIT_IMPORT',
        item: result.item,
        chapters: result.chapters,
      };
      self.postMessage(reply);
      return;
    }

    if (req.type === 'COMMIT_IMPORT_BATCH') {
      const entry = activeScans.get(req.scanId);
      if (!entry) {
        throw new Error('Import scan session expired or was discarded. Please select files again.');
      }

      const results = await commitBatchImportsToOpfs({
        root,
        scan: entry.session,
        specs: req.specs,
        verifiedTrackIds: entry.verifiedIds,
        onChapterVerified: (tempId) => {
          entry.verifiedIds.add(tempId);
        },
        onProgress: (progress) => {
          const evt: WorkerEvent = {
            event: 'IMPORT_PROGRESS',
            progress: {
              scanId: req.scanId,
              ...progress,
            },
          };
          self.postMessage(evt);
        },
      });

      activeScans.delete(req.scanId);
      await entry.session.cleanup();

      const reply: WorkerResponse = {
        id: req.id,
        ok: true,
        type: 'COMMIT_IMPORT_BATCH',
        results,
      };
      self.postMessage(reply);
      return;
    }

    if (req.type === 'WRITE_OPFS_BLOB') {
      const bytesWritten = await writeStreamAtomicSync(
        root,
        req.path,
        req.blob.stream(),
        req.blob.size,
      );
      const reply: WorkerResponse = {
        id: req.id,
        ok: true,
        type: 'WRITE_OPFS_BLOB',
        bytesWritten,
      };
      self.postMessage(reply);
      return;
    }

    if (req.type === 'READ_OPFS_FILE') {
      const file = await readTypedOpfsFile(root, req.path, req.mimeType);
      const reply: WorkerResponse = {
        id: req.id,
        ok: true,
        type: 'READ_OPFS_FILE',
        file,
      };
      self.postMessage(reply);
      return;
    }

    if (req.type === 'DELETE_OPFS_DIR') {
      await deleteOpfsDirectory(root, req.dirPath);
      const reply: WorkerResponse = {
        id: req.id,
        ok: true,
        type: 'DELETE_OPFS_DIR',
      };
      self.postMessage(reply);
      return;
    }

    if (req.type === 'EXPORT_BOOK_ZIP') {
      const file = await buildPortableBookZip(root, req.item, req.chapters, req.progress);
      const reply: WorkerResponse = {
        id: req.id,
        ok: true,
        type: 'EXPORT_BOOK_ZIP',
        file,
      };
      self.postMessage(reply);
    }
  } catch (err) {
    const errorName = err instanceof Error ? err.name : 'WorkerError';
    const rawMsg =
      err instanceof Error
        ? err.message
        : err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
          ? err.message
          : typeof err === 'string'
            ? err
            : '';

    let errorMessage = rawMsg && rawMsg !== 'undefined' ? rawMsg : '';
    if (errorName === 'QuotaExceededError') {
      errorMessage =
        'Device storage quota exceeded (or Private/Incognito storage cap reached). Free space or exit Private mode and retry.';
    } else if (!errorMessage) {
      errorMessage =
        req.type === 'EXPORT_BOOK_ZIP'
          ? `ZIP export stopped unexpectedly (${errorName}). Ensure sufficient free device space or export individual chapters.`
          : `Transfer stopped unexpectedly (${errorName}; storage quota or Private/Incognito memory limit may have been reached). Tap Retry Remaining Chapters or exit Private mode.`;
    }

    const reply: WorkerResponse = {
      id: req.id,
      ok: false,
      errorName,
      errorMessage,
    };
    self.postMessage(reply);
  }
}
