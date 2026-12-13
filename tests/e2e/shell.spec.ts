import { expect, test } from '@playwright/test';

test.describe('Slice 0 App Shell Smoke', () => {
  test('renders cleanly with zero horizontal overflow and working tab navigation', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Books on Port' })).toBeVisible();

    const overflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth;
    });
    expect(overflow).toBe(false);

    await page.locator('button:visible', { hasText: /^Library$/i }).first().click();
    await expect(page.getByRole('heading', { name: /Your Library/i })).toBeVisible();

    await page.locator('button:visible', { hasText: /^Search$/i }).first().click();
    await expect(page.getByRole('heading', { name: /Search/i })).toBeVisible();

    if (test.info().project.name === 'mobile') {
      await page.getByRole('button', { name: 'Open sidepanel', exact: true }).click();
      await expect(page.getByRole('dialog', { name: /Mobile navigation sidepanel/i })).toBeVisible();
      await page.getByRole('button', { name: 'Close sidepanel', exact: true }).click();
    }

    expect(errors).toEqual([]);
  });
});
