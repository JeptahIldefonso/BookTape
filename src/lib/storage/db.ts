import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  CompletionState,
  LibraryItem,
  MediaCategory,
  PlaybackProgress,
  TrackChapter,
} from '../../types/media';

function normalizeLegacyItem(item: LibraryItem): LibraryItem {
  if ((item.mediaCategory as string) === 'music') {
    return { ...item, mediaCategory: 'audiobook' };
  }
  return item;
}

const DB_NAME = 'books-on-port-db';
const DB_VERSION = 1;

interface BooksOnPortDB extends DBSchema {
  items: {
    key: string;
    value: LibraryItem;
    indexes: {
      author: string;
      year: number;
      mediaCategory: MediaCategory;
      completionState: CompletionState;
      fingerprint: string;
      updatedAt: number;
    };
  };
  chapters: {
    key: string;
    value: TrackChapter;
    indexes: {
      itemId: string;
      by_item_chapter: [string, number];
    };
  };
  progress: {
    key: string;
    value: PlaybackProgress;
    indexes: {
      updatedAt: number;
    };
  };
}

let dbPromise: Promise<IDBPDatabase<BooksOnPortDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<BooksOnPortDB>> {
  if (!dbPromise) {
    dbPromise = openDB<BooksOnPortDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('items')) {
          const itemStore = db.createObjectStore('items', { keyPath: 'id' });
          itemStore.createIndex('author', 'author');
          itemStore.createIndex('year', 'year');
          itemStore.createIndex('mediaCategory', 'mediaCategory');
          itemStore.createIndex('completionState', 'completionState');
          itemStore.createIndex('fingerprint', 'fingerprint');
          itemStore.createIndex('updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('chapters')) {
          const chapterStore = db.createObjectStore('chapters', { keyPath: 'id' });
          chapterStore.createIndex('itemId', 'itemId');
          chapterStore.createIndex('by_item_chapter', ['itemId', 'chapterNumber']);
        }
        if (!db.objectStoreNames.contains('progress')) {
          const progressStore = db.createObjectStore('progress', { keyPath: 'itemId' });
          progressStore.createIndex('updatedAt', 'updatedAt');
        }
      },
    });
  }
  return dbPromise;
}

export async function resetDatabaseForTests(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    db.close();
    dbPromise = null;
  }
  await deleteDB(DB_NAME);
}

export async function listItems(): Promise<LibraryItem[]> {
  const db = await getDb();
  const items = await db.getAll('items');
  return items.map(normalizeLegacyItem).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getItem(itemId: string): Promise<LibraryItem | undefined> {
  const db = await getDb();
  const item = await db.get('items', itemId);
  return item ? normalizeLegacyItem(item) : undefined;
}

export async function findItemByFingerprint(fingerprint: string): Promise<LibraryItem | undefined> {
  const db = await getDb();
  const item = await db.getFromIndex('items', 'fingerprint', fingerprint);
  return item ? normalizeLegacyItem(item) : undefined;
}

export async function listChaptersByItem(itemId: string): Promise<TrackChapter[]> {
  const db = await getDb();
  const chapters = await db.getAllFromIndex('chapters', 'itemId', itemId);
  return chapters.sort((a, b) => a.chapterNumber - b.chapterNumber);
}

export async function saveItemWithChapters(
  item: LibraryItem,
  chapters: TrackChapter[],
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['items', 'chapters'], 'readwrite');
  await tx.objectStore('items').put(item);
  const chapterStore = tx.objectStore('chapters');
  const existingKeys = await chapterStore.index('itemId').getAllKeys(item.id);
  const nextIds = new Set(chapters.map((ch) => ch.id));
  for (const key of existingKeys) {
    if (!nextIds.has(String(key))) {
      await chapterStore.delete(key);
    }
  }
  for (const chapter of chapters) {
    await chapterStore.put(chapter);
  }
  await tx.done;
}

export async function saveItemsWithChaptersBatch(
  records: ReadonlyArray<{ item: LibraryItem; chapters: TrackChapter[] }>,
): Promise<void> {
  if (records.length === 0) return;
  const db = await getDb();
  const tx = db.transaction(['items', 'chapters'], 'readwrite');
  const itemStore = tx.objectStore('items');
  const chapterStore = tx.objectStore('chapters');
  for (const record of records) {
    await itemStore.put(record.item);
    for (const ch of record.chapters) {
      await chapterStore.put(ch);
    }
  }
  await tx.done;
}

export async function updateItem(item: LibraryItem): Promise<void> {
  const db = await getDb();
  await db.put('items', item);
}

export async function deleteItem(itemId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['items', 'chapters', 'progress'], 'readwrite');

  const chapterStore = tx.objectStore('chapters');
  const itemChapters = await chapterStore.index('itemId').getAllKeys(itemId);

  await tx.objectStore('items').delete(itemId);
  for (const chapterKey of itemChapters) {
    await chapterStore.delete(chapterKey);
  }
  await tx.objectStore('progress').delete(itemId);

  await tx.done;
}

export async function getProgress(itemId: string): Promise<PlaybackProgress | undefined> {
  const db = await getDb();
  return db.get('progress', itemId);
}

export async function listAllProgress(): Promise<PlaybackProgress[]> {
  const db = await getDb();
  const all = await db.getAll('progress');
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveProgress(progress: PlaybackProgress): Promise<void> {
  const db = await getDb();
  await db.put('progress', progress);
}

export async function deleteProgress(itemId: string): Promise<void> {
  const db = await getDb();
  await db.delete('progress', itemId);
}
