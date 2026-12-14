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

export async function resolveChapterMediaSource(
  chapter: TrackChapter,
  deps: SourceResolverDeps = {},
): Promise<ResolvedMediaSource> {
  if (chapter.source.kind === 'remote') {
    const remoteUrl = chapter.source.url;
    if (remoteUrl.includes('/_capacitor_')) {
      const response = await fetch(remoteUrl);
      if (!response.ok) {
        throw new Error(`Unable to read device file (${response.status}).`);
      }
      const rawBlob = await response.blob();
      const mimeType = chapter.source.mimeType || chapter.mimeType || rawBlob.type || 'audio/mpeg';
      const typedBlob = new Blob([rawBlob], { type: mimeType });
      const createUrl = deps.createObjectUrl ?? ((blob: Blob) => URL.createObjectURL(blob));
      const revokeUrl = deps.revokeObjectUrl ?? ((url: string) => URL.revokeObjectURL(url));
      const objectUrl = createUrl(typedBlob);
      return {
        url: objectUrl,
        revoke: () => revokeUrl(objectUrl),
      };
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
  const createUrl = deps.createObjectUrl ?? ((blob: Blob) => URL.createObjectURL(blob));
  const revokeUrl = deps.revokeObjectUrl ?? ((url: string) => URL.revokeObjectURL(url));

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
}
