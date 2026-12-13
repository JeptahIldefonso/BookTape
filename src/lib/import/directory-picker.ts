interface FileSystemFileHandleLike {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
}

interface FileSystemDirHandleLike {
  kind: 'directory';
  name: string;
  values: () => AsyncIterable<FileSystemFileHandleLike | FileSystemDirHandleLike>;
}

interface WindowWithDirectoryPicker extends Window {
  showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirHandleLike>;
}

const MAX_DIRECTORY_DEPTH = 12;

export function supportsNativeDirectoryPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as WindowWithDirectoryPicker).showDirectoryPicker === 'function'
  );
}

/**
 * Recursively collects all readable files inside a user-picked folder while preserving
 * relative subfolder paths for natural ordering and title/author inference.
 */
export async function pickDirectoryFilesNative(): Promise<{
  files: File[];
  relativePaths: string[];
} | null> {
  if (!supportsNativeDirectoryPicker()) return null;
  const picker = (window as WindowWithDirectoryPicker).showDirectoryPicker!;
  const rootDir = await picker({ mode: 'read' });

  const files: File[] = [];
  const relativePaths: string[] = [];

  async function walk(dir: FileSystemDirHandleLike, prefix: string, depth: number): Promise<void> {
    if (depth > MAX_DIRECTORY_DEPTH) return;
    for await (const entry of dir.values()) {
      const nextPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.kind === 'file') {
        try {
          const file = await entry.getFile();
          files.push(file);
          relativePaths.push(nextPath);
        } catch {
          // Skip unreadable OS-protected files while continuing directory scan
        }
      } else if (entry.kind === 'directory' && !entry.name.startsWith('.')) {
        await walk(entry, nextPath, depth + 1);
      }
    }
  }

  await walk(rootDir, rootDir.name, 0);
  return { files, relativePaths };
}
