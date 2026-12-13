import type { WorkerRequest, WorkerResponse } from './opfs-worker-protocol';

interface PendingCall {
  resolve: (res: Extract<WorkerResponse, { ok: true }>) => void;
  reject: (err: Error) => void;
}

let workerInstance: Worker | null = null;
const pendingCalls = new Map<string, PendingCall>();

function getMediaWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('../../workers/media-worker.ts', import.meta.url), {
      type: 'module',
    });
    workerInstance.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      const res = event.data;
      const pending = pendingCalls.get(res.id);
      if (!pending) return;
      pendingCalls.delete(res.id);

      if (res.ok) {
        pending.resolve(res);
      } else {
        const err = new Error(res.errorMessage);
        err.name = res.errorName;
        pending.reject(err);
      }
    });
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
    id: crypto.randomUUID(),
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
    id: crypto.randomUUID(),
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
    id: crypto.randomUUID(),
    type: 'DELETE_OPFS_DIR',
    dirPath,
  });
  if (res.type !== 'DELETE_OPFS_DIR') {
    throw new Error(`Unexpected worker response: ${res.type}`);
  }
}
