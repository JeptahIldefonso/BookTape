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
      ok: false;
      errorName: string;
      errorMessage: string;
    };
