import { expect, test } from '@playwright/test';

test.describe('Slice 0 App Shell Smoke', () => {
  test('renders global top filter bar, desktop-only sidebar, and Settings theme toggle without overflow', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Books on Port' })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'All' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Music' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Podcasts' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Audiobooks' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Switch to light mode' })).toHaveCount(0);

    const overflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth;
    });
    expect(overflow).toBe(false);

    if (test.info().project.name === 'mobile') {
      await expect(page.locator('aside[aria-label="Primary sidebar"]')).toBeHidden();
      await expect(page.locator('header[aria-label="Desktop top header"]')).toBeHidden();
      await expect(page.getByRole('button', { name: /Open sidepanel/i })).toHaveCount(0);
    } else {
      await expect(page.locator('aside[aria-label="Primary sidebar"]')).toBeVisible();
      await expect(page.locator('header[aria-label="Desktop top header"]')).toBeVisible();
      await page.getByRole('button', { name: 'Collapse sidebar' }).click();
      await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
      await page.getByRole('button', { name: 'Expand sidebar' }).click();
    }

    await page.locator('button:visible', { hasText: /^Library$/i }).first().click();
    await expect(page.getByRole('heading', { name: /Your Library/i })).toBeVisible();

    await page.locator('button:visible', { hasText: /^Search$/i }).first().click();
    await expect(page.getByRole('heading', { name: /Search/i })).toBeVisible();

    // Navigate to Settings for Dark / Light mode toggle and persistence
    await page.locator('button:visible', { hasText: /^Settings$/i }).first().click();
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.locator('button[aria-label="Switch to light mode"]:visible').first().click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(244, 243, 239)');

    const lightOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth;
    });
    expect(lightOverflow).toBe(false);

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.locator('button:visible', { hasText: /^Settings$/i }).first().click();
    await page.locator('button[aria-label="Switch to dark mode"]:visible').first().click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    expect(errors).toEqual([]);
  });
});
