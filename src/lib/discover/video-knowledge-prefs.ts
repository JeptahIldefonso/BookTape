import type { VideoKnowledgeSortId } from './types';

export type VideoKnowledgeLayoutMode = 'grid' | 'list';

export interface VideoKnowledgeDisplayPrefs {
  sort: VideoKnowledgeSortId;
  layout: VideoKnowledgeLayoutMode;
}

const SORT_STORAGE_KEY = 'booktape:vk:sort';
const LAYOUT_STORAGE_KEY = 'booktape:vk:layout';
export const VK_PREFS_EVENT = 'booktape:vk-prefs-changed';

export const VIDEO_KNOWLEDGE_SORT_OPTIONS: ReadonlyArray<{
  id: VideoKnowledgeSortId;
  label: string;
}> = [
  { id: 'recommended', label: 'Recommended (Algorithm)' },
  { id: 'newest', label: 'Newest' },
  { id: 'longest', label: 'Longest' },
  { id: 'most_audio_friendly', label: 'Most Audio-Friendly' },
];

const VALID_SORTS = new Set<VideoKnowledgeSortId>([
  'recommended',
  'newest',
  'longest',
  'most_audio_friendly',
]);

export function getVideoKnowledgePrefs(): VideoKnowledgeDisplayPrefs {
  const defaults: VideoKnowledgeDisplayPrefs = { sort: 'recommended', layout: 'grid' };
  if (typeof window === 'undefined') return defaults;
  try {
    const rawSort = window.localStorage.getItem(SORT_STORAGE_KEY) as VideoKnowledgeSortId | null;
    const rawLayout = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
    return {
      sort: rawSort && VALID_SORTS.has(rawSort) ? rawSort : 'recommended',
      layout: rawLayout === 'list' ? 'list' : 'grid',
    };
  } catch {
    return defaults;
  }
}

export function saveVideoKnowledgePrefs(
  patch: Partial<VideoKnowledgeDisplayPrefs>,
): VideoKnowledgeDisplayPrefs {
  const current = getVideoKnowledgePrefs();
  const next: VideoKnowledgeDisplayPrefs = {
    sort: patch.sort && VALID_SORTS.has(patch.sort) ? patch.sort : current.sort,
    layout: patch.layout === 'list' || patch.layout === 'grid' ? patch.layout : current.layout,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SORT_STORAGE_KEY, next.sort);
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, next.layout);
      window.dispatchEvent(new CustomEvent(VK_PREFS_EVENT, { detail: next }));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }
  return next;
}
