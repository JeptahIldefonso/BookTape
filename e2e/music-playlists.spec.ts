import { expect, test, type Page } from '@playwright/test';

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth > document.documentElement.clientWidth;
  });
  expect(overflow).toBe(false);
}

test.describe('Music, Playlists & Detail E2E', () => {
  test('filters via global tabs, opens detail, shows all music, and creates, fills, and opens a playlist without overflow', async ({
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
          tx.objectStore('items').put({
            id: 'e2e-music-1',
            sourceType: 'local_import',
            mediaCategory: 'music',
            title: 'Midnight Album',
            author: 'Synth Artist',
            narrator: null,
            year: 2021,
            description: '',
            coverSource: null,
            coverMimeType: null,
            totalDurationSec: 240,
            chapterCount: 1,
            fingerprint: 'fp-e2e-3',
            completionState: 'not_started',
            createdAt: 1200,
            updatedAt: 2200,
          });
          tx.objectStore('chapters').put({
            id: 'e2e-song-1',
            itemId: 'e2e-music-1',
            chapterNumber: 1,
            title: 'Midnight City',
            durationSec: 240,
            fileSizeBytes: 1024,
            mimeType: 'audio/mpeg',
            source: { kind: 'opfs', path: 'books/e2e-music-1/ch1.mp3' },
            hasVideo: false,
            startTimeSec: null,
            endTimeSec: null,
            transferState: 'verified',
            updatedAt: 2200,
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

    await page.getByRole('tab', { name: 'Audiobooks' }).click();
    await expect(page.locator('main').getByText('The Time Machine').first()).toBeVisible();
    await expect(page.locator('main').getByText('Tech Video Show')).toHaveCount(0);

    await page.getByRole('tab', { name: 'All' }).click();
    if (test.info().project.name === 'mobile') {
      await page.locator('button:visible', { hasText: /^Search$/i }).first().click();
    } else {
      await page.getByLabel('Global desktop search').click();
    }
    await page.locator('main').getByRole('button', { name: '2025', exact: true }).click();
    await expect(page.locator('main').getByText('Tech Video Show')).toBeVisible();
    await expect(page.locator('main').getByText('The Time Machine')).toHaveCount(0);

    await page.locator('button:visible', { hasText: /^Home$/i }).first().click();
    await page.locator('main').getByText('The Time Machine').first().click();
    await expect(page.getByText('Chapter 1: Time Traveler')).toBeVisible();
    await page.getByRole('button', { name: 'Back' }).click();

    // Current Music flow: Home -> Music tab -> Imported Music / Show All Music -> Playlists -> Create Playlist
    await page.getByRole('tab', { name: 'Music' }).click();
    await expect(page.locator('main').getByRole('heading', { name: 'Imported Music' })).toBeVisible();
    await page.getByRole('button', { name: /Show All Music \(1\)/i }).click();
    await expect(page.getByRole('region', { name: 'All Music' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play All Music' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.getByRole('button', { name: 'Back to Music' }).click();

    await expect(page.locator('main').getByRole('heading', { name: 'Playlists' })).toBeVisible();
    await page.getByRole('button', { name: /Create Playlist/i }).click();
    await page.getByLabel('New playlist name').fill('Morning Walk');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.locator('main').getByRole('heading', { name: 'Morning Walk' })).toBeVisible();

    // Add a track to the newly opened playlist and verify it lands in the track list
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByPlaceholder('Filter library tracks…').fill('Midnight City');
    await page.getByRole('button', { name: '+ Add', exact: true }).click();
    await page.getByRole('button', { name: 'Done Adding' }).click();
    await expect(
      page.getByRole('button', { name: 'Remove Midnight City from playlist' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play Morning Walk' })).toBeVisible();

    // Re-open the playlist from Home -> Music -> Playlists card
    await page.locator('button:visible', { hasText: /^Home$/i }).first().click();
    await page.getByRole('tab', { name: 'Music' }).click();
    await expect(page.locator('main').getByText('Morning Walk')).toBeVisible();
    await page.locator('main').getByText('Morning Walk', { exact: true }).click();
    await expect(page.locator('main').getByRole('heading', { name: 'Morning Walk' })).toBeVisible();

    await expectNoHorizontalOverflow(page);
  });
});
