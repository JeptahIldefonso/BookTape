export interface OpfsSyncHandleLike {
  write(data: AllowSharedBufferSource, options?: { at?: number }): number;
  flush(): void;
  close(): void;
  truncate(newSize: number): void;
}

export interface OpfsFileHandleLike {
  name: string;
  getFile(): Promise<File>;
  createSyncAccessHandle(): Promise<OpfsSyncHandleLike>;
  move?: (newName: string) => Promise<void>;
}

export interface OpfsDirHandleLike {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<OpfsDirHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandleLike>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
}

export function sanitizeOpfsPath(rawPath: string): string[] {
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.startsWith('\\')) {
    throw new Error(`Invalid OPFS path: "${rawPath}"`);
  }
  const parts = trimmed.split('/').filter(Boolean);
  if (parts.length === 0) {
    throw new Error(`Empty OPFS path: "${rawPath}"`);
  }
  for (const part of parts) {
    if (part === '.' || part === '..' || part.includes('\\')) {
      throw new Error(`Unsafe OPFS path segment: "${part}"`);
    }
  }
  return parts;
}

async function resolveParentDir(
  root: OpfsDirHandleLike,
  segments: string[],
  create: boolean,
): Promise<{ dir: OpfsDirHandleLike; fileName: string }> {
  const fileName = segments[segments.length - 1];
  if (!fileName) {
    throw new Error('Missing OPFS filename');
  }
  let dir = root;
  for (const segment of segments.slice(0, -1)) {
    dir = await dir.getDirectoryHandle(segment, { create });
  }
  return { dir, fileName };
}

async function removeQuietly(dir: OpfsDirHandleLike, entryName: string): Promise<void> {
  try {
    await dir.removeEntry(entryName);
  } catch {
    // Ignore missing temp files during cleanup
  }
}

const MAX_OPFS_WRITE_BYTES = 1.5 * 1024 * 1024 * 1024;

export async function writeStreamAtomicSync(
  root: OpfsDirHandleLike,
  finalPath: string,
  stream: ReadableStream<Uint8Array>,
  expectedBytes: number,
  onProgress?: (bytesWritten: number) => void,
): Promise<number> {
  if (expectedBytes > MAX_OPFS_WRITE_BYTES) {
    throw new Error(`Stream size ${expectedBytes}B exceeds 1.5 GiB OPFS safety ceiling.`);
  }

  const segments = sanitizeOpfsPath(finalPath);
  const { dir, fileName } = await resolveParentDir(root, segments, true);

  // Use .part + move() where supported; on WebKit lacking move(), write finalName cleanly and delete on failure to avoid doubling disk usage.
  const probeHandle = await dir.getFileHandle(`${fileName}.part`, { create: true });
  const canMove = typeof probeHandle.move === 'function';
  let activeName = `${fileName}.part`;
  let fileHandle = probeHandle;

  if (!canMove) {
    await removeQuietly(dir, `${fileName}.part`);
    activeName = fileName;
    fileHandle = await dir.getFileHandle(fileName, { create: true });
  }

  let access: OpfsSyncHandleLike | null = null;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let offset = 0;

  try {
    access = await fileHandle.createSyncAccessHandle();
    reader = stream.getReader();
    access.truncate(0);

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength === 0) continue;
      if (offset + value.byteLength > expectedBytes || offset + value.byteLength > MAX_OPFS_WRITE_BYTES) {
        throw new Error(`Stream exceeded declared size (${expectedBytes}B) for ${finalPath}`);
      }
      const written = access.write(value, { at: offset });
      offset += written;
      onProgress?.(offset);
    }

    if (offset !== expectedBytes) {
      throw new Error(`Incomplete write for ${finalPath}: expected ${expectedBytes}B, got ${offset}B`);
    }

    access.flush();
    access.close();
    access = null;

    if (canMove && fileHandle.move) {
      await removeQuietly(dir, fileName);
      await fileHandle.move(fileName);
    }
    return offset;
  } catch (err) {
    if (reader) {
      await reader.cancel().catch(() => {});
    }
    if (access) {
      try {
        access.close();
      } catch {
        // Handle may already be closed
      }
    }
    await removeQuietly(dir, activeName);
    throw err;
  } finally {
    reader?.releaseLock();
  }
}

export async function readTypedOpfsFile(
  root: OpfsDirHandleLike,
  path: string,
  mimeType: string,
): Promise<File> {
  const segments = sanitizeOpfsPath(path);
  const { dir, fileName } = await resolveParentDir(root, segments, false);
  const handle = await dir.getFileHandle(fileName, { create: false });
  const file = await handle.getFile();

  // Safari OPFS files often return empty MIME type (`""`), which causes <audio> load errors unless re-tagged.
  if (file.type === mimeType) {
    return file;
  }
  const typedBlob = file.slice(0, file.size, mimeType);
  return new File([typedBlob], fileName, { type: mimeType, lastModified: file.lastModified });
}

export async function deleteOpfsDirectory(root: OpfsDirHandleLike, dirPath: string): Promise<void> {
  const segments = sanitizeOpfsPath(dirPath);
  const targetName = segments[segments.length - 1];
  if (!targetName) return;

  try {
    let dir = root;
    for (const segment of segments.slice(0, -1)) {
      dir = await dir.getDirectoryHandle(segment, { create: false });
    }
    await dir.removeEntry(targetName, { recursive: true });
  } catch (err) {
    if (err instanceof Error && err.name === 'NotFoundError') {
      return;
    }
    throw err;
  }
}
