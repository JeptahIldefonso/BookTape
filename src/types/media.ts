export type BookSourceType = 'local_import' | 'remote_catalog';

export type CatalogProviderId = 'local' | 'librivox' | 'podcast';

export type MediaCategory =
  | 'audiobook'
  | 'music'
  | 'podcast_audio'
  | 'podcast_video'
  | 'video_knowledge';

export type CompletionState = 'not_started' | 'in_progress' | 'completed';

export type TransferState = 'pending' | 'writing' | 'verified' | 'failed';

export type LocalMediaSourceRef =
  | { kind: 'opfs'; path: string; mimeType?: string }
  | { kind: 'local'; path: string; mimeType: string };

export type MediaSourceRef =
  | LocalMediaSourceRef
  | { kind: 'remote'; url: string; mimeType?: string };

export interface LibraryItem {
  id: string;
  sourceType: BookSourceType;
  provider?: CatalogProviderId;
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
  videoId?: string;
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
  nativeUri?: string;
  originalFileName?: string;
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

export function isLocalMediaSource(source: MediaSourceRef): source is LocalMediaSourceRef {
  return source.kind === 'opfs' || source.kind === 'local';
}

export function isOpfsMediaSource(source: MediaSourceRef): source is LocalMediaSourceRef {
  return isLocalMediaSource(source);
}

export function getItemProvider(item: Pick<LibraryItem, 'provider'>): CatalogProviderId {
  return item.provider ?? 'local';
}
