import { useLibraryStore } from '../../stores/library-store';
import type { LibraryItem, TrackChapter } from '../../types/media';

interface DeleteNativeBridge {
  hasNativeDeleteBridge?: () => boolean;
  deleteDeviceMedia?: (requestId: string, urisJson: string) => void;
}

interface NativeDeleteResultPayload {
  requestId: string;
  ok: boolean;
  cancelled?: boolean;
  message?: string;
}

type DeleteBridgeWindow = Window & {
  BookTapeNative?: DeleteNativeBridge;
  __onBookTapeNativeDelete?: (payloadJson: string) => void;
};

let deleteSeq = 1;
const pendingDeleteRequests = new Map<
  string,
  { resolve: (res: NativeDeleteResultPayload) => void }
>();

function ensureDeleteCallbackRegistered(win: DeleteBridgeWindow): void {
  if (win.__onBookTapeNativeDelete) return;
  win.__onBookTapeNativeDelete = (payloadJson: string) => {
    try {
      const parsed = JSON.parse(payloadJson) as NativeDeleteResultPayload;
      const entry = pendingDeleteRequests.get(parsed.requestId);
      if (!entry) return;
      pendingDeleteRequests.delete(parsed.requestId);
      entry.resolve(parsed);
    } catch {
      // Ignore malformed delete callback payload
    }
  };
}

export function hasNativeDeviceDeleteBridge(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = (window as DeleteBridgeWindow).BookTapeNative;
  try {
    return Boolean(bridge?.hasNativeDeleteBridge?.());
  } catch {
    return false;
  }
}

function isDeviceStorageUrl(rawUrl: string): boolean {
  return (
    rawUrl.startsWith('content://') ||
    rawUrl.includes('/_capacitor_content_/') ||
    rawUrl.includes('/_capacitor_file_/')
  );
}

export function extractDeviceDeleteTargets(chapters: ReadonlyArray<TrackChapter>): string[] {
  const targets = new Set<string>();
  for (const ch of chapters) {
    if (ch.nativeUri && isDeviceStorageUrl(ch.nativeUri)) {
      targets.add(ch.nativeUri);
      continue;
    }
    if (ch.source.kind === 'remote' && isDeviceStorageUrl(ch.source.url)) {
      targets.add(ch.source.url);
    }
  }
  return Array.from(targets);
}

export async function deleteNativeDeviceFiles(targets: ReadonlyArray<string>): Promise<void> {
  if (targets.length === 0) return;

  const win = typeof window !== 'undefined' ? (window as DeleteBridgeWindow) : undefined;
  const bridge = win?.BookTapeNative;
  if (!win || !bridge?.deleteDeviceMedia || !hasNativeDeviceDeleteBridge()) {
    throw new Error(
      'Unable to delete this phone file here because native Android storage delete access is unavailable.',
    );
  }

  ensureDeleteCallbackRegistered(win);
  const requestId = `del_${deleteSeq++}`;

  const result = await new Promise<NativeDeleteResultPayload>((resolve) => {
    pendingDeleteRequests.set(requestId, { resolve });
    try {
      bridge.deleteDeviceMedia?.(requestId, JSON.stringify(targets));
    } catch (err) {
      pendingDeleteRequests.delete(requestId);
      resolve({
        requestId,
        ok: false,
        message: err instanceof Error ? err.message : 'Native device delete failed.',
      });
    }
  });

  if (!result.ok) {
    throw new Error(
      result.message ||
        (result.cancelled
          ? 'Permission to delete file from phone storage was denied.'
          : 'Unable to delete file from phone storage.'),
    );
  }
}

export async function deleteBookAndPhysicalFiles(
  item: LibraryItem,
  chapters: ReadonlyArray<TrackChapter>,
): Promise<void> {
  const targets = extractDeviceDeleteTargets(chapters);
  if (targets.length > 0) {
    await deleteNativeDeviceFiles(targets);
  }
  await useLibraryStore.getState().removeItem(item.id);
}
