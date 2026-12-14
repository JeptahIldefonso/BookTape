import { Buffer } from 'node:buffer';
import { BlobReader, BlobWriter, ZipWriter } from '@zip.js/zip.js';
import { expect, test } from '@playwright/test';

function createSilentMp3Bytes(): Uint8Array {
  // MPEG-1 Layer III 128 kbps 44.1 kHz stereo frame header (417 bytes/frame)
  const frameSize = 417;
  const frameCount = 10;
  const out = new Uint8Array(frameSize * frameCount);
  for (let i = 0; i < frameCount; i += 1) {
    const offset = i * frameSize;
    out[offset] = 0xff;
    out[offset + 1] = 0xfb;
    out[offset + 2] = 0x90;
    out[offset + 3] = 0x00;
  }
  return out;
}

async function createSampleZipBuffer(): Promise<Buffer> {
  const mp3 = createSilentMp3Bytes();
  const writer = new ZipWriter(new BlobWriter('application/zip'));
  await writer.add('OfflineTale/__MACOSX/._01_Opening.mp3', new BlobReader(new Blob([new Uint8Array([1, 2])])));
  await writer.add('OfflineTale/01_Opening.mp3', new BlobReader(new Blob([new Uint8Array(mp3)])));
  await writer.add('OfflineTale/02_Ending.mp3', new BlobReader(new Blob([new Uint8Array(mp3)])));
  const blob = await writer.close();
  return Buffer.from(await blob.arrayBuffer());
}

test.describe('Slice 5 Offline PWA Import, Playback & Export E2E', () => {
  test('imports ZIP into OPFS, survives airplane-mode reload via SW, plays & exports offline', async ({
    page,
    context,
  }) => {
    await page.goto('/');

    // Wait for production Service Worker to activate so offline reload works
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });

    const zipBuffer = await createSampleZipBuffer();

    await page.locator('button:visible', { hasText: /^Import/i }).first().click();
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: 'OfflineTale.zip',
      mimeType: 'application/zip',
      buffer: zipBuffer,
    });

    await expect(page.getByText('2 ready')).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: /Confirm Import \(2\)/i }).click();

    await expect(page.getByRole('heading', { name: 'OfflineTale' })).toBeVisible({
      timeout: 10000,
    });

    // Switch browser completely offline and reload the PWA
    await context.setOffline(true);
    await page.reload();

    await page.locator('button:visible', { hasText: /^Library$/i }).first().click();
    await expect(page.locator('main').getByText('OfflineTale').first()).toBeVisible();
    await page.locator('main').getByText('OfflineTale').first().click();

    // Short 1s clips default to Music (where Export .zip is intentionally hidden); switch to Audiobook for book .zip export
    await expect(page.getByRole('button', { name: /Export \.zip/i })).toHaveCount(0);
    await page.getByLabel('Media category').selectOption('audiobook');
    await expect(page.getByRole('button', { name: /Export \.zip/i })).toBeVisible();

    await page.getByRole('button', { name: /^Play$/i }).first().click();
    const videoEl = page.locator('video');
    await expect
      .poll(async () => videoEl.evaluate((el) => el.getAttribute('src') ?? ''), { timeout: 10000 })
      .toMatch(/^blob:/);

    const mediaError = await videoEl.evaluate((el: HTMLVideoElement) => el.error?.message ?? null);
    expect(mediaError).toBeNull();

    // Verify full book .zip export works even while offline
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Export \.zip/i }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('OfflineTale.zip');

    await context.setOffline(false);
  });
});
