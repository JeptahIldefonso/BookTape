# 03 — Data Contracts, Import/Export Pipelines & State Machines

> **Single Source of Truth:** All TypeScript interfaces below live in `src/types/media.ts` and are shared across the React UI, IndexedDB repositories, and Dedicated Web Worker.

## 1. Canonical Domain Types (`src/types/media.ts`)

```typescript
export type BookSourceType = 'local_import' | 'remote_catalog'; // 'remote_catalog' reserved for v2

export type MediaCategory = 'audiobook' | 'podcast_audio' | 'podcast_video';

export type CompletionState = 'not_started' | 'in_progress' | 'completed';

export type TransferState = 'pending' | 'writing' | 'verified' | 'failed';

export type MediaSourceRef =
  | { kind: 'opfs'; path: string }     // MUST keep real extension: `books/${itemId}/${id}.mp3`
  | { kind: 'remote'; url: string };   // Reserved for v2 remote catalog (R2/CDN)

export interface LibraryItem {
  id: string;
  sourceType: BookSourceType;
  mediaCategory: MediaCategory;
  title: string;
  author: string;
  narrator: string | null;
  year: number | null;
  description: string;
  coverSource: MediaSourceRef | null;  // e.g. { kind: 'opfs', path: `books/${id}/cover.jpg` }
  coverMimeType: string | null;        // Standardized on 'image/jpeg' in v1
  totalDurationSec: number;
  chapterCount: number;
  fingerprint: string;                 // Used for duplicate detection on re-import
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
  mimeType: string;                    // e.g. 'audio/mpeg', 'audio/mp4', 'video/mp4'
  source: MediaSourceRef;
  hasVideo: boolean;
  startTimeSec: number | null;         // Non-null only for virtual markers inside a single .m4b
  endTimeSec: number | null;
  transferState: TransferState;
  updatedAt: number;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  chapterIds: string[];         // Ordered chapter/episode IDs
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
  | 'ignored_junk'              // e.g. __MACOSX/, .DS_Store, ._*, .txt, .nfo
  | 'unsupported_format'        // e.g. .ogg (pre-18.4 iOS), .aax (DRM)
  | 'corrupt_or_empty';

export interface ScannedImportEntry {
  tempId: string;
  originalPath: string;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  status: ScannedEntryStatus;
  reason: string | null;
  detectedTrackNumber: number | null;
  detectedTitle: string | null;
  detectedDurationSec: number | null;
  hasVideo: boolean;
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
  duplicateItemId: string | null; // Existing LibraryItem if fingerprint matches
}
```

## 2. IndexedDB Stores (`idb`)

| Object Store | Key Path | Indexes |
| :--- | :--- | :--- |
| **`items`** | `id` | `author`, `year`, `mediaCategory`, `completionState`, `fingerprint`, `updatedAt` |
| **`chapters`** | `id` | `itemId`, `[itemId+chapterNumber]` |
| **`playlists`** | `id` | `updatedAt` |
| **`progress`** | `itemId` | `updatedAt` |

## 3. Dedicated Web Worker OPFS Contract (`src/workers/media-worker.ts`)

All `.zip` streaming and OPFS writes happen strictly inside the Worker using `FileSystemFileHandle.createSyncAccessHandle()` (never `createWritable()`):

- **`SCAN_INPUT`** `(files: File[]) -> ImportScanReport`  
  Streams ZIP central directories lazily via `@zip.js/zip.js` `BlobReader` (zero full-ZIP RAM buffer, enforcing a per-entry `uncompressedSize` zip-bomb limit). Extracts ID3/MP4 tags via `music-metadata` `parseBlob()` (`duration: false` first, fallback `duration: true` when header duration is absent; `includeChapters: true` for `.m4b`), resizes cover art via `OffscreenCanvas` to `image/jpeg` (`0.82`), filters junk, detects duplicates, and sorts naturally.
- **`COMMIT_IMPORT`** `(scanId, editedMetadata, orderedTrackIds, mergeTargetItemId?) -> ProgressEvents -> { item, chapters }`  
  Streams each approved file to `books/{itemId}/{chapterId}.{ext}.part`, flushes & closes `SyncAccessHandle`, verifies `writtenBytes === expectedSize`, renames/commits to final extensioned `source.path`, and cleans `.part` on abort/error.
- **`READ_OPFS_FILE`** `(path, mimeType) -> File`  
  Reads the OPFS file and returns `file.slice(0, file.size, mimeType)` so Safari receives a valid MIME-typed `Blob` URL (never append `#t=` fragments).
- **`EXPORT_BOOK_ZIP`** `(itemId) -> Streamed Zip Blob / File`  
  Uses `@zip.js/zip.js` `ZipWriter` (verifying `level: 0` store-mode options against installed `.d.ts` types) to pack chapters, cover, and a portable `book.json` manifest (title, author, year, completion, progress) for clean re-import on another device.
- **`DELETE_ITEM_FILES`** `(itemId) -> void`  
  Recursively removes `books/{itemId}/` from OPFS cleanly.

## 4. Zero-Drop Import & Media Playback State Machines

### Atomic Import & Verification Pipeline

```mermaid
stateDiagram-v2
    [*] --> Scanning
    Scanning --> PreviewReady: All entries classified (ready + skipped disclosed)
    PreviewReady --> Transferring: User confirms order & metadata
    Transferring --> Verifying: Chapter written via SyncAccessHandle
    Verifying --> Transferring: Next chapter (bytes match & duration valid)
    Transferring --> FailedChapter: QuotaExceededError or screen lock abort
    FailedChapter --> Transferring: User retries failed chapter (skips verified ones)
    Verifying --> Ready: All chapters verified -> commit to IndexedDB
```

### Media Source Resolution (v1 Local + v2 Future Slot)

```mermaid
flowchart LR
    Play["Play Chapter / Video Request"] --> CheckSrc{"chapter.source.kind?"}
    CheckSrc -->|opfs| ReadWorker["Read OPFS File + re-tag MIME type"]
    ReadWorker --> BlobURL["Create ObjectURL & mount on persistent audio/video element"]
    CheckSrc -.->|remote v2 reserved| RemoteAdapter["Stream R2 / remote URL or cache to OPFS"]
```
