export type BookSourceType = 'local_import' | 'remote_catalog'; // 'remote_catalog' reserved for v2

export type MediaCategory = 'audiobook' | 'music' | 'podcast_audio' | 'podcast_video';

export type CompletionState = 'not_started' | 'in_progress' | 'completed';

export type TransferState = 'pending' | 'writing' | 'verified' | 'failed';

export type MediaSourceRef =
  | { kind: 'opfs'; path: string }
  | { kind: 'remote'; url: string };

export interface LibraryItem {
  id: string;
  sourceType: BookSourceType;
  mediaCategory: MediaCategory;
  title: string;
  author: string;
  narrator: string | null;
  year: number | null;
  description: string;
  coverSource: MediaSourceRef | null;
  coverMimeType: string | null;
  totalDurationSec: number;
  chapterCount: number;
  fingerprint: string;
  completionState: CompletionState;
  createdAt: number;
  updatedAt: number;
}

export interface TrackChapter {
  id: string;
  itemId: string;
  chapterNumber: number;
  title: string;
  durationSec: number;
  fileSizeBytes: number;
  mimeType: string;
  source: MediaSourceRef;
  hasVideo: boolean;
  startTimeSec: number | null;
  endTimeSec: number | null;
  transferState: TransferState;
  updatedAt: number;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  chapterIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface PlaybackProgress {
  itemId: string;
  chapterId: string;
  chapterNumber: number;
  positionSec: number;
  playbackRate: number;
  completedChapterIds: string[];
  updatedAt: number;
}

export type ScannedEntryStatus =
  | 'ready'
  | 'cover_image'
  | 'ignored_junk'
  | 'unsupported_format'
  | 'corrupt_or_empty';

export interface ScannedImportEntry {
  tempId: string;
  originalPath: string;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  status: ScannedEntryStatus;
  reason: string | null;
  detectedDiscNumber: number | null;
  detectedTrackNumber: number | null;
  detectedTitle: string | null;
  detectedAuthor?: string | null;
  detectedAlbum?: string | null;
  detectedYear?: number | null;
  detectedDurationSec: number | null;
  hasVideo: boolean;
  sourceGroupId?: string;
  isFromZip?: boolean;
}

export interface ImportGroupSummary {
  groupId: string;
  title: string;
  author: string;
  year: number | null;
  mediaCategory: MediaCategory;
  trackTempIds: string[];
  isFromZip: boolean;
  duplicateItemId: string | null;
  fingerprint: string;
}

export interface ImportScanReport {
  scanId: string;
  suggestedTitle: string;
  suggestedAuthor: string;
  suggestedYear: number | null;
  suggestedCategory: MediaCategory;
  coverPreviewBlobUrl: string | null;
  totalEntriesScanned: number;
  readyTracks: ScannedImportEntry[];
  ignoredOrUnsupported: ScannedImportEntry[];
  duplicateItemId: string | null;
  groups: ImportGroupSummary[];
  recommendedMode: 'single' | 'split';
}

export function isOpfsMediaSource(
  source: MediaSourceRef,
): source is { kind: 'opfs'; path: string } {
  return source.kind === 'opfs';
}
