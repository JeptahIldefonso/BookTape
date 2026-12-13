import { describe, expect, it } from 'vitest';
import {
  deleteOpfsDirectory,
  readTypedOpfsFile,
  sanitizeOpfsPath,
  writeStreamAtomicSync,
  type OpfsDirHandleLike,
  type OpfsFileHandleLike,
  type OpfsSyncHandleLike,
} from '../../src/workers/opfs-ops';

function createMemoryOpfs(options: { supportsMove?: boolean; failAtByte?: number } = {}) {
  const files = new Map<string, Uint8Array>();

  function makeFileHandle(fullPath: string): OpfsFileHandleLike {
    const fileHandle: OpfsFileHandleLike = {
      name: fullPath.split('/').pop() ?? fullPath,
      getFile(): Promise<File> {
        const bytes = files.get(fullPath) ?? new Uint8Array(0);
        // Simulate Safari returning empty string MIME type on OPFS files
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        return Promise.resolve(
          new File([copy], fullPath.split('/').pop() ?? 'file', { type: '' }),
        );
      },
      createSyncAccessHandle(): Promise<OpfsSyncHandleLike> {
        let buffer = new Uint8Array(0);
        let closed = false;
        let writtenTotal = 0;

        const handle: OpfsSyncHandleLike = {
          write(data: AllowSharedBufferSource, writeOpts?: { at?: number }): number {
            if (closed) throw new Error('Handle closed');
            const view =
              data instanceof Uint8Array
                ? data
                : ArrayBuffer.isView(data)
                  ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
                  : new Uint8Array(data);
            writtenTotal += view.byteLength;
            if (options.failAtByte !== undefined && writtenTotal >= options.failAtByte) {
              const err = new Error('Simulated disk quota full');
              err.name = 'QuotaExceededError';
              throw err;
            }
            const at = writeOpts?.at ?? 0;
            const nextLen = Math.max(buffer.byteLength, at + view.byteLength);
            const next = new Uint8Array(nextLen);
            next.set(buffer);
            next.set(view, at);
            buffer = next;
            return view.byteLength;
          },
          flush(): void {
            files.set(fullPath, new Uint8Array(buffer));
          },
          close(): void {
            closed = true;
            files.set(fullPath, new Uint8Array(buffer));
          },
          truncate(newSize: number): void {
            buffer = buffer.slice(0, newSize);
          },
        };
        return Promise.resolve(handle);
      },
    };

    if (options.supportsMove !== false) {
      fileHandle.move = (newName: string): Promise<void> => {
        const existing = files.get(fullPath) ?? new Uint8Array(0);
        const dirPrefix = fullPath.includes('/')
          ? fullPath.slice(0, fullPath.lastIndexOf('/') + 1)
          : '';
        files.delete(fullPath);
        files.set(`${dirPrefix}${newName}`, existing);
        return Promise.resolve();
      };
    }

    return fileHandle;
  }

  function makeDirHandle(prefix: string): OpfsDirHandleLike {
    return {
      getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<OpfsDirHandleLike> {
        void opts;
        const nextPrefix = prefix ? `${prefix}/${name}` : name;
        return Promise.resolve(makeDirHandle(nextPrefix));
      },
      getFileHandle(name: string, opts?: { create?: boolean }): Promise<OpfsFileHandleLike> {
        const fullPath = prefix ? `${prefix}/${name}` : name;
        if (!opts?.create && !files.has(fullPath)) {
          const err = new Error('Not found');
          err.name = 'NotFoundError';
          return Promise.reject(err);
        }
        return Promise.resolve(makeFileHandle(fullPath));
      },
      removeEntry(name: string, opts?: { recursive?: boolean }): Promise<void> {
        const target = prefix ? `${prefix}/${name}` : name;
        if (opts?.recursive) {
          for (const key of [...files.keys()]) {
            if (key === target || key.startsWith(`${target}/`)) {
              files.delete(key);
            }
          }
          return Promise.resolve();
        }
        files.delete(target);
        return Promise.resolve();
      },
    };
  }

  return { root: makeDirHandle(''), files };
}

describe('OPFS worker atomic ops', () => {
  it('sanitizes relative paths and blocks traversal', () => {
    expect(sanitizeOpfsPath('books/b1/ch1.mp3')).toEqual(['books', 'b1', 'ch1.mp3']);
    expect(() => sanitizeOpfsPath('../escape.mp3')).toThrow();
    expect(() => sanitizeOpfsPath('/abs/path.mp3')).toThrow();
    expect(() => sanitizeOpfsPath('')).toThrow();
  });

  it('writes stream via .part and moves atomically when move() exists', async () => {
    const { root, files } = createMemoryOpfs({ supportsMove: true });
    const payload = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(payload.slice(0, 3));
        controller.enqueue(payload.slice(3));
        controller.close();
      },
    });

    const bytes = await writeStreamAtomicSync(root, 'books/b1/ch1.mp3', stream, payload.byteLength);
    expect(bytes).toBe(6);
    expect(files.has('books/b1/ch1.mp3.part')).toBe(false);
    expect(Array.from(files.get('books/b1/ch1.mp3') ?? [])).toEqual([1, 2, 3, 4, 5, 6]);

    const typedFile = await readTypedOpfsFile(root, 'books/b1/ch1.mp3', 'audio/mpeg');
    expect(typedFile.type).toBe('audio/mpeg');
    expect(typedFile.size).toBe(6);
  });

  it('cleans up incomplete file on QuotaExceededError without leaving corrupt output', async () => {
    const { root, files } = createMemoryOpfs({ supportsMove: false, failAtByte: 4 });
    const payload = new Uint8Array([10, 20, 30, 40, 50]);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(payload);
        controller.close();
      },
    });

    await expect(
      writeStreamAtomicSync(root, 'books/b1/ch1.mp3', stream, payload.byteLength),
    ).rejects.toThrow(/quota/i);

    expect(files.has('books/b1/ch1.mp3')).toBe(false);
    expect(files.has('books/b1/ch1.mp3.part')).toBe(false);
  });

  it('removes an item folder recursively', async () => {
    const { root, files } = createMemoryOpfs();
    files.set('books/b1/ch1.mp3', new Uint8Array([1, 2]));
    files.set('books/b1/cover.jpg', new Uint8Array([3, 4]));
    files.set('books/b2/ch1.mp3', new Uint8Array([5, 6]));

    await deleteOpfsDirectory(root, 'books/b1');

    expect(files.has('books/b1/ch1.mp3')).toBe(false);
    expect(files.has('books/b1/cover.jpg')).toBe(false);
    expect(files.has('books/b2/ch1.mp3')).toBe(true);
  });
});
