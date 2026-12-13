/// <reference lib="webworker" />

import type {
  WorkerRequest,
  WorkerResponse,
} from '../lib/storage/opfs-worker-protocol';
import {
  deleteOpfsDirectory,
  readTypedOpfsFile,
  writeStreamAtomicSync,
  type OpfsDirHandleLike,
} from './opfs-ops';

declare const self: DedicatedWorkerGlobalScope;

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
    const root = await getOpfsRoot();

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
    }
  } catch (err) {
    const errorName = err instanceof Error ? err.name : 'WorkerError';
    const errorMessage = err instanceof Error ? err.message : String(err);
    const reply: WorkerResponse = {
      id: req.id,
      ok: false,
      errorName,
      errorMessage,
    };
    self.postMessage(reply);
  }
}
