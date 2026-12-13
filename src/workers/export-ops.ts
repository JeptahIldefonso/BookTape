import { BlobReader, BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { sanitizeExportFilename } from '../lib/export/device-export';
import { getExtension } from '../lib/import/classifier';
import type { LibraryItem, PlaybackProgress, TrackChapter } from '../types/media';
import { readTypedOpfsFile, type OpfsDirHandleLike } from './opfs-ops';

export async function buildPortableBookZip(
  root: OpfsDirHandleLike,
  item: LibraryItem,
  chapters: TrackChapter[],
  progress?: PlaybackProgress | null,
): Promise<File> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
  const safeBookName = sanitizeExportFilename(item.title);
  let closed = false;

  try {
    const manifest = {
      title: item.title,
      author: item.author,
      narrator: item.narrator,
      year: item.year,
      mediaCategory: item.mediaCategory,
      completionState: item.completionState,
      progress: progress
        ? {
            chapterNumber: progress.chapterNumber,
            positionSec: progress.positionSec,
            playbackRate: progress.playbackRate,
            completedChapterIds: progress.completedChapterIds,
          }
        : null,
    };
    await writer.add('book.json', new TextReader(JSON.stringify(manifest, null, 2)), { level: 0 });

    if (item.coverSource?.kind === 'opfs') {
      try {
        const mime = item.coverMimeType ?? 'image/jpeg';
        const coverFile = await readTypedOpfsFile(root, item.coverSource.path, mime);
        const coverExt = getExtension(item.coverSource.path) || '.jpg';
        await writer.add(`cover${coverExt}`, new BlobReader(coverFile), { level: 0 });
      } catch {
        // Ignore missing optional cover file
      }
    }

    const packedPaths = new Set<string>();
    const usedEntryNames = new Set<string>();
    const ordered = [...chapters].sort((a, b) => a.chapterNumber - b.chapterNumber);

    for (const ch of ordered) {
      if (ch.source.kind !== 'opfs') continue;
      if (packedPaths.has(ch.source.path)) continue;
      packedPaths.add(ch.source.path);

      const file = await readTypedOpfsFile(root, ch.source.path, ch.mimeType);
      const ext = getExtension(ch.source.path) || '.mp3';
      const baseEntry = `${String(ch.chapterNumber).padStart(2, '0')}_${sanitizeExportFilename(ch.title)}`;
      let entryName = `${baseEntry}${ext}`;
      let suffix = 2;
      while (usedEntryNames.has(entryName.toLowerCase())) {
        entryName = `${baseEntry}_${suffix}${ext}`;
        suffix += 1;
      }
      usedEntryNames.add(entryName.toLowerCase());
      await writer.add(entryName, new BlobReader(file), { level: 0 });
    }

    const zipBlob = await writer.close();
    closed = true;
    return new File([zipBlob], `${safeBookName}.zip`, { type: 'application/zip' });
  } finally {
    if (!closed) {
      await writer.close().catch(() => {});
    }
  }
}
