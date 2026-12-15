import { Capacitor } from '@capacitor/core';
import { isLocalMediaSource, type TrackChapter } from '../../types/media';
import { readOpfsFile } from '../storage/opfs-client';

export interface ResolvedMediaSource {
  url: string;
  revoke: () => void;
}

export interface SourceResolverDeps {
  readOpfs?: (path: string, mimeType: string) => Promise<File>;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
}

interface MaterializeBridge {
  materializeDeviceMedia?: (requestId: string, urlOrUri: string, fileName: string) => void;
}

type WindowWithMaterialize = Window & {
  BookTapeNative?: MaterializeBridge;
  __onBookTapeDeviceMediaResolved?: (payloadJson: string) => void;
};

interface PendingMaterialize {
  resolve: (value: { filePath: string; mimeType: string }) => void;
  reject: (err: Error) => void;
}

const pendingMaterializeMap = new Map<string, PendingMaterialize>();
let materializeCounter = 0;

function ensureMaterializeListener(): void {
  if (typeof window === 'undefined') return;
  const win: WindowWithMaterialize = window;
  if (win.__onBookTapeDeviceMediaResolved) return;
  win.__onBookTapeDeviceMediaResolved = (payloadJson: string) => {
    try {
      const parsed = JSON.parse(payloadJson) as {
        requestId?: string;
        ok?: boolean;
        filePath?: string;
        mimeType?: string;
        error?: string;
      };
      if (!parsed.requestId) return;
      const pending = pendingMaterializeMap.get(parsed.requestId);
      if (!pending) return;
      pendingMaterializeMap.delete(parsed.requestId);
      if (parsed.ok && parsed.filePath) {
        pending.resolve({
          filePath: parsed.filePath,
          mimeType: parsed.mimeType || 'audio/mpeg',
        });
      } else {
        pending.reject(new Error(parsed.error || 'File unavailable offline.'));
      }
    } catch {
      // Ignore malformed native payload
    }
  };
}

async function materializeDeviceMediaViaNative(
  urlOrUri: string,
  fileName: string,
): Promise<{ filePath: string; mimeType: string } | null> {
  if (typeof window === 'undefined') return null;
  const win: WindowWithMaterialize = window;
  const materialize = win.BookTapeNative?.materializeDeviceMedia;
  if (!materialize) return null;

  ensureMaterializeListener();
  const requestId = `mat_${Date.now()}_${++materializeCounter}`;

  return new Promise<{ filePath: string; mimeType: string }>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingMaterializeMap.delete(requestId);
      reject(new Error('File unavailable offline.'));
    }, 20_000);

    pendingMaterializeMap.set(requestId, {
      resolve: (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      },
    });

    try {
      materialize(requestId, urlOrUri, fileName);
    } catch {
      clearTimeout(timer);
      pendingMaterializeMap.delete(requestId);
      reject(new Error('File unavailable offline.'));
    }
  });
}

export async function resolveChapterMediaSource(
  chapter: TrackChapter,
  deps: SourceResolverDeps = {},
): Promise<ResolvedMediaSource> {
  const createUrl = deps.createObjectUrl ?? ((blob: Blob) => URL.createObjectURL(blob));
  const revokeUrl = deps.revokeObjectUrl ?? ((url: string) => URL.revokeObjectURL(url));

  if (chapter.source.kind === 'remote') {
    const remoteUrl = chapter.source.url;
    if (remoteUrl.includes('/_capacitor_') || remoteUrl.startsWith('content://')) {
      let response: Response | null = null;
      if (remoteUrl.includes('/_capacitor_')) {
        try {
          response = await fetch(remoteUrl);
        } catch {
          response = null;
        }
      }

      if (response && response.ok) {
        const rawBlob = await response.blob();
        const mimeType = chapter.source.mimeType || chapter.mimeType || rawBlob.type || 'audio/mpeg';
        const typedBlob = new Blob([rawBlob], { type: mimeType });
        const objectUrl = createUrl(typedBlob);
        return {
          url: objectUrl,
          revoke: () => revokeUrl(objectUrl),
        };
      }

      // Fallback for Capacitor _capacitor_content_ URLs without extensions (which return 404 in WebViewLocalServer)
      const materialized = await materializeDeviceMediaViaNative(remoteUrl, chapter.title);
      if (materialized) {
        const convertedUrl = Capacitor.convertFileSrc(materialized.filePath);
        const fallbackRes = await fetch(convertedUrl);
        if (fallbackRes.ok) {
          const rawBlob = await fallbackRes.blob();
          const mimeType =
            chapter.source.mimeType ||
            chapter.mimeType ||
            materialized.mimeType ||
            rawBlob.type ||
            'audio/mpeg';
          const typedBlob = new Blob([rawBlob], { type: mimeType });
          const objectUrl = createUrl(typedBlob);
          return {
            url: objectUrl,
            revoke: () => revokeUrl(objectUrl),
          };
        }
      }

      throw new Error('File unavailable offline.');
    }

    if (!remoteUrl.startsWith('https://')) {
      throw new Error('Only HTTPS remote media streams are allowed.');
    }

    return {
      url: remoteUrl,
      revoke: () => {},
    };
  }

  if (!isLocalMediaSource(chapter.source)) {
    throw new Error('Unsupported chapter media source.');
  }

  const readOpfs = deps.readOpfs ?? readOpfsFile;
  try {
    const typedFile = await readOpfs(
      chapter.source.path,
      chapter.source.mimeType || chapter.mimeType,
    );
    // Never append #t= media fragments to Blob URLs (breaks Safari audio playback)
    const url = createUrl(typedFile);

    return {
      url,
      revoke: () => revokeUrl(url),
    };
  } catch {
    throw new Error('File unavailable offline.');
  }
}
