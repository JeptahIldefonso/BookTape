import type { LibraryItem, PlaybackProgress, TrackChapter } from '../../types/media';

export type CategoryFilter = 'all' | 'music' | 'podcasts' | 'audiobook';
export type ProgressFilter = 'all' | 'continue' | 'in_progress' | 'completed' | 'not_started';

export interface LibraryFilterState {
  category: CategoryFilter;
  progress: ProgressFilter;
  author: string; // 'all' or author name
  year: number | 'all';
  query: string;
}

export function formatTimestamp(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationHuman(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  if (mins > 0) return `${mins}m`;
  return `${safe}s`;
}

export function formatBytesHuman(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function getAvailableAuthors(items: ReadonlyArray<LibraryItem>): string[] {
  const set = new Set<string>();
  for (const item of items) {
    if (item.author.trim()) set.add(item.author.trim());
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function getAvailableYears(items: ReadonlyArray<LibraryItem>): number[] {
  const set = new Set<number>();
  for (const item of items) {
    if (item.year !== null) set.add(item.year);
  }
  return Array.from(set).sort((a, b) => b - a);
}

export function computeItemFraction(
  item: LibraryItem,
  chapters: ReadonlyArray<TrackChapter>,
  progress: PlaybackProgress | undefined,
): number {
  if (item.completionState === 'completed') return 1;
  if (!progress || item.totalDurationSec <= 0) return 0;

  let listenedSec = 0;
  for (const ch of chapters) {
    if (ch.chapterNumber < progress.chapterNumber) {
      listenedSec += ch.durationSec;
    } else if (ch.id === progress.chapterId) {
      const localOffset = ch.startTimeSec !== null ? progress.positionSec - ch.startTimeSec : progress.positionSec;
      listenedSec += Math.max(0, Math.min(ch.durationSec, localOffset));
    }
  }
  return Math.max(0, Math.min(1, listenedSec / item.totalDurationSec));
}

export function filterLibraryItems(
  items: ReadonlyArray<LibraryItem>,
  progressByItem: ReadonlyMap<string, PlaybackProgress>,
  chaptersByItem: ReadonlyMap<string, ReadonlyArray<TrackChapter>>,
  filter: LibraryFilterState,
): LibraryItem[] {
  const q = filter.query.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (filter.category === 'music' && item.mediaCategory !== 'music') {
      return false;
    }
    if (filter.category === 'audiobook' && item.mediaCategory !== 'audiobook') {
      return false;
    }
    if (
      filter.category === 'podcasts' &&
      item.mediaCategory !== 'podcast_audio' &&
      item.mediaCategory !== 'podcast_video'
    ) {
      return false;
    }

    if (filter.progress === 'continue') {
      const prog = progressByItem.get(item.id);
      if (!prog || item.completionState === 'completed') return false;
    } else if (filter.progress !== 'all' && item.completionState !== filter.progress) {
      return false;
    }

    if (filter.author !== 'all' && item.author.trim() !== filter.author) {
      return false;
    }

    if (filter.year !== 'all' && item.year !== filter.year) {
      return false;
    }

    if (q) {
      const matchesMeta =
        item.title.toLowerCase().includes(q) ||
        item.author.toLowerCase().includes(q) ||
        (item.narrator?.toLowerCase().includes(q) ?? false) ||
        (item.year !== null && String(item.year).includes(q));

      if (matchesMeta) return true;

      const chapters = chaptersByItem.get(item.id) ?? [];
      return chapters.some((ch) => ch.title.toLowerCase().includes(q));
    }

    return true;
  });

  if (filter.progress === 'continue') {
    return filtered.sort((a, b) => {
      const aTime = progressByItem.get(a.id)?.updatedAt ?? 0;
      const bTime = progressByItem.get(b.id)?.updatedAt ?? 0;
      return bTime - aTime;
    });
  }

  return filtered;
}
