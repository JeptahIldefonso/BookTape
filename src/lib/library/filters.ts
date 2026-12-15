import type { LibraryItem, PlaybackProgress, TrackChapter } from '../../types/media';

export type CategoryFilter = 'all' | 'music' | 'podcasts' | 'audiobook' | 'video_knowledge';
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

export interface ChapterProgressDetail {
  chapterId: string;
  isDone: boolean;
  elapsedSec: number;
  remainingSec: number;
  fraction: number;
}

export interface BookProgressSummary {
  isCompleted: boolean;
  overallFraction: number;
  overallPct: number;
  listenedSec: number;
  remainingSec: number;
  totalDurationSec: number;
  completedChaptersCount: number;
  totalChapters: number;
  continueChapter: TrackChapter | null;
  continueOffsetSec: number;
  continueRemainingSec: number;
  byChapterId: Map<string, ChapterProgressDetail>;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function computeBookProgressSummary(
  item: LibraryItem,
  chapters: ReadonlyArray<TrackChapter>,
  progress: PlaybackProgress | undefined,
  liveState?: { chapterId: string; elapsedSec: number } | null,
): BookProgressSummary {
  const isCompleted = item.completionState === 'completed';
  const doneSet = new Set<string>(progress?.completedChapterIds ?? []);
  const byChapterId = new Map<string, ChapterProgressDetail>();

  let totalDurationSec = 0;
  let listenedSec = 0;
  let completedChaptersCount = 0;

  for (const ch of chapters) {
    const chDuration = Math.max(0, ch.durationSec);
    totalDurationSec += chDuration;

    const isDone = isCompleted || doneSet.has(ch.id);
    if (isDone) {
      completedChaptersCount += 1;
    }

    let elapsedSec = 0;
    if (isDone) {
      elapsedSec = chDuration;
    } else if (liveState && liveState.chapterId === ch.id) {
      elapsedSec = clamp(liveState.elapsedSec, 0, chDuration);
    } else if (progress && progress.chapterId === ch.id) {
      const localOffset =
        ch.startTimeSec !== null ? progress.positionSec - ch.startTimeSec : progress.positionSec;
      elapsedSec = clamp(localOffset, 0, chDuration);
    }

    const fraction = chDuration > 0 ? clamp(elapsedSec / chDuration, 0, 1) : isDone ? 1 : 0;
    listenedSec += elapsedSec;

    byChapterId.set(ch.id, {
      chapterId: ch.id,
      isDone,
      elapsedSec,
      remainingSec: Math.max(0, chDuration - elapsedSec),
      fraction,
    });
  }

  const effectiveTotal = totalDurationSec > 0 ? totalDurationSec : Math.max(0, item.totalDurationSec);
  const clampedListened = isCompleted
    ? effectiveTotal
    : clamp(listenedSec, 0, effectiveTotal);
  const remainingSec = Math.max(0, effectiveTotal - clampedListened);
  const overallFraction = isCompleted
    ? 1
    : effectiveTotal > 0
      ? clamp(clampedListened / effectiveTotal, 0, 1)
      : 0;

  let continueChapter: TrackChapter | null = null;
  let continueOffsetSec = 0;
  let continueRemainingSec = 0;

  if (!isCompleted && chapters.length > 0) {
    const liveChapter = liveState ? chapters.find((c) => c.id === liveState.chapterId) : undefined;
    const savedChapter = progress ? chapters.find((c) => c.id === progress.chapterId) : undefined;
    const savedDetail = savedChapter ? byChapterId.get(savedChapter.id) : undefined;

    if (liveChapter) {
      continueChapter = liveChapter;
    } else if (savedChapter && savedDetail && !savedDetail.isDone) {
      continueChapter = savedChapter;
    } else {
      continueChapter =
        chapters.find((c) => !(byChapterId.get(c.id)?.isDone ?? false)) ?? chapters[0] ?? null;
    }

    if (continueChapter) {
      const detail = byChapterId.get(continueChapter.id);
      continueOffsetSec = detail?.elapsedSec ?? 0;
      continueRemainingSec = detail?.remainingSec ?? Math.max(0, continueChapter.durationSec);
    }
  }

  return {
    isCompleted,
    overallFraction,
    overallPct: Math.round(overallFraction * 100),
    listenedSec: clampedListened,
    remainingSec,
    totalDurationSec: effectiveTotal,
    completedChaptersCount,
    totalChapters: chapters.length,
    continueChapter,
    continueOffsetSec,
    continueRemainingSec,
    byChapterId,
  };
}

export function computeItemFraction(
  item: LibraryItem,
  chapters: ReadonlyArray<TrackChapter>,
  progress: PlaybackProgress | undefined,
): number {
  return computeBookProgressSummary(item, chapters, progress).overallFraction;
}

export function filterLibraryItems(
  items: ReadonlyArray<LibraryItem>,
  progressByItem: ReadonlyMap<string, PlaybackProgress>,
  chaptersByItem: ReadonlyMap<string, ReadonlyArray<TrackChapter>>,
  filter: LibraryFilterState,
): LibraryItem[] {
  const q = filter.query.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (filter.category === 'video_knowledge') {
      if (
        item.mediaCategory !== 'video_knowledge' &&
        !item.fingerprint.startsWith('discover:official-match:')
      ) {
        return false;
      }
    }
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
