import type { TrackChapter } from '../../types/media';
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
    // Reserved v2 path for hosted R2/CDN streaming
    return {
      url: chapter.source.url,
      revoke: () => {},
    };
  }

  const readOpfs = deps.readOpfs ?? readOpfsFile;
  const createUrl = deps.createObjectUrl ?? ((blob: Blob) => URL.createObjectURL(blob));
  const revokeUrl = deps.revokeObjectUrl ?? ((url: string) => URL.revokeObjectURL(url));

  const typedFile = await readOpfs(chapter.source.path, chapter.mimeType);
  // Never append #t= media fragments to Blob URLs (breaks Safari audio playback)
  const url = createUrl(typedFile);

  return {
    url,
    revoke: () => revokeUrl(url),
  };
}
