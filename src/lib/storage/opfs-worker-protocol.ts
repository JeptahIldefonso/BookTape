import type {
  ImportScanReport,
  LibraryItem,
  MediaCategory,
  PlaybackProgress,
  TrackChapter,
} from '../../types/media';

export interface ImportProgressInfo {
  scanId: string;
  completedCount: number;
  totalCount: number;
  currentFileName: string;
  bytesWritten: number;
  totalBytes: number;
}

export interface BatchCommitSpec {
  itemId: string;
  title: string;
  author: string;
  year: number | null;
  mediaCategory: MediaCategory;
  orderedTempIds: string[];
  fingerprint: string;
}

export type WorkerRequest =
  | {
      id: string;
      type: 'WRITE_OPFS_BLOB';
      path: string;
      blob: Blob;
    }
  | {
      id: string;
      type: 'READ_OPFS_FILE';
      path: string;
      mimeType: string;
    }
  | {
      id: string;
      type: 'DELETE_OPFS_DIR';
      dirPath: string;
    }
  | {
      id: string;
      type: 'SCAN_INPUT';
      files: File[];
      relativePaths?: string[];
      existingFingerprints: Array<[string, string]>;
    }
  | {
      id: string;
      type: 'COMMIT_IMPORT';
      scanId: string;
      itemId: string;
      title: string;
      author: string;
      year: number | null;
      mediaCategory: MediaCategory;
      orderedTempIds: string[];
      skipCoverWrite?: boolean;
    }
  | {
      id: string;
      type: 'COMMIT_IMPORT_BATCH';
      scanId: string;
      specs: BatchCommitSpec[];
    }
  | {
      id: string;
      type: 'DISCARD_SCAN';
      scanId: string;
    }
  | {
      id: string;
      type: 'EXPORT_BOOK_ZIP';
      item: LibraryItem;
      chapters: TrackChapter[];
      progress?: PlaybackProgress | null;
    };

export type WorkerEvent = {
  event: 'IMPORT_PROGRESS';
  progress: ImportProgressInfo;
};

export type WorkerResponse =
  | {
      id: string;
      ok: true;
      type: 'WRITE_OPFS_BLOB';
      bytesWritten: number;
    }
  | {
      id: string;
      ok: true;
      type: 'READ_OPFS_FILE';
      file: File;
    }
  | {
      id: string;
      ok: true;
      type: 'DELETE_OPFS_DIR';
    }
  | {
      id: string;
      ok: true;
      type: 'SCAN_INPUT';
      report: ImportScanReport;
      coverBytes: Uint8Array | null;
      coverMimeType: string | null;
      fingerprint: string;
    }
  | {
      id: string;
      ok: true;
      type: 'COMMIT_IMPORT';
      item: LibraryItem;
      chapters: TrackChapter[];
    }
  | {
      id: string;
      ok: true;
      type: 'COMMIT_IMPORT_BATCH';
      results: Array<{ item: LibraryItem; chapters: TrackChapter[] }>;
    }
  | {
      id: string;
      ok: true;
      type: 'DISCARD_SCAN';
    }
  | {
      id: string;
      ok: true;
      type: 'EXPORT_BOOK_ZIP';
      file: File;
    }
  | {
      id: string;
      ok: false;
      errorName: string;
      errorMessage: string;
    };
