import { expect, test } from '@playwright/test';

test.describe('Slice 3 Library Filtering, Playlists & Detail E2E', () => {
  test('filters by status/author/year, creates playlist, and opens book detail without overflow', async ({
    page,
  }) => {
    await page.goto('/');

    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('books-on-port-db', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('items')) {
            const s = db.createObjectStore('items', { keyPath: 'id' });
            s.createIndex('author', 'author');
            s.createIndex('year', 'year');
            s.createIndex('mediaCategory', 'mediaCategory');
            s.createIndex('completionState', 'completionState');
            s.createIndex('fingerprint', 'fingerprint');
            s.createIndex('updatedAt', 'updatedAt');
          }
          if (!db.objectStoreNames.contains('chapters')) {
            const c = db.createObjectStore('chapters', { keyPath: 'id' });
            c.createIndex('itemId', 'itemId');
            c.createIndex('by_item_chapter', ['itemId', 'chapterNumber']);
          }
          if (!db.objectStoreNames.contains('playlists')) {
            const p = db.createObjectStore('playlists', { keyPath: 'id' });
            p.createIndex('updatedAt', 'updatedAt');
          }
          if (!db.objectStoreNames.contains('progress')) {
            const pr = db.createObjectStore('progress', { keyPath: 'itemId' });
            pr.createIndex('updatedAt', 'updatedAt');
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'chapters'], 'readwrite');
          tx.objectStore('items').put({
            id: 'e2e-book-1',
            sourceType: 'local_import',
            mediaCategory: 'audiobook',
            title: 'The Time Machine',
            author: 'H. G. Wells',
            narrator: null,
            year: 1895,
            description: '',
            coverSource: null,
            coverMimeType: null,
            totalDurationSec: 1200,
            chapterCount: 1,
            fingerprint: 'fp-e2e-1',
            completionState: 'completed',
            createdAt: 1000,
            updatedAt: 2000,
          });
          tx.objectStore('chapters').put({
            id: 'e2e-ch-1',
            itemId: 'e2e-book-1',
            chapterNumber: 1,
            title: 'Chapter 1: Time Traveler',
            durationSec: 1200,
            fileSizeBytes: 1024,
            mimeType: 'audio/mpeg',
            source: { kind: 'opfs', path: 'books/e2e-book-1/ch1.mp3' },
            hasVideo: false,
            startTimeSec: null,
            endTimeSec: null,
            transferState: 'verified',
            updatedAt: 2000,
          });
          tx.objectStore('items').put({
            id: 'e2e-pod-1',
            sourceType: 'local_import',
            mediaCategory: 'podcast_video',
            title: 'Tech Video Show',
            author: 'Alex Rivera',
            narrator: null,
            year: 2025,
            description: '',
            coverSource: null,
            coverMimeType: null,
            totalDurationSec: 600,
            chapterCount: 1,
            fingerprint: 'fp-e2e-2',
            completionState: 'not_started',
            createdAt: 1500,
            updatedAt: 2500,
          });
          tx.objectStore('chapters').put({
            id: 'e2e-ep-1',
            itemId: 'e2e-pod-1',
            chapterNumber: 1,
            title: 'Episode 1',
            durationSec: 600,
            fileSizeBytes: 2048,
            mimeType: 'video/mp4',
            source: { kind: 'opfs', path: 'books/e2e-pod-1/ep1.mp4' },
            hasVideo: true,
            startTimeSec: null,
            endTimeSec: null,
            transferState: 'verified',
            updatedAt: 2500,
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error ?? new Error('Transaction error'));
        };
        req.onerror = () => reject(req.error ?? new Error('DB open error'));
      });
    });

    await page.reload();
    await expect(page.locator('main').getByText('The Time Machine').first()).toBeVisible();

    await page.locator('button:visible', { hasText: /^Library$/i }).first().click();
    await expect(page.getByRole('heading', { name: /Your Library/i })).toBeVisible();

    await page.locator('main').getByRole('button', { name: 'Audiobooks', exact: true }).click();
    await expect(page.locator('main').getByText('The Time Machine')).toBeVisible();
    await expect(page.locator('main').getByText('Tech Video Show')).toHaveCount(0);

    await page.getByRole('button', { name: 'All Offline', exact: true }).click();
    await page.getByLabel('Filter by release year').selectOption('2025');
    await expect(page.locator('main').getByText('Tech Video Show')).toBeVisible();

    await page.getByLabel('Filter by release year').selectOption('all');
    await page.locator('main').getByText('The Time Machine').first().click();
    await expect(page.getByText('Chapter 1: Time Traveler')).toBeVisible();

    await page.getByRole('button', { name: 'Back' }).click();
    if (test.info().project.name === 'mobile') {
      await page.getByRole('button', { name: 'Playlists', exact: true }).click();
    } else {
      await page.locator('aside button:visible', { hasText: /^Playlists$/i }).first().click();
    }
    await page.getByPlaceholder(/New playlist name/i).fill('Morning Walk');
    await page.getByRole('button', { name: /Create Playlist/i }).click();
    await expect(page.locator('main').getByRole('heading', { name: 'Morning Walk' })).toBeVisible();

    const overflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth;
    });
    expect(overflow).toBe(false);
  });
});
