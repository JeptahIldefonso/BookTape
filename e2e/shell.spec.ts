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
    await expect(page).toHaveTitle('BookTape');
    await expect(page.getByRole('heading', { name: 'BookTape' })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'All' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Music' })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Podcasts' })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Audiobooks' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Video Knowledge' })).toBeVisible();
    await expect(page.locator('button:visible', { hasText: /^Playlists$/i })).toHaveCount(0);
    if (test.info().project.name === 'mobile') {
      await expect(page.getByRole('button', { name: 'Switch to light mode' })).toHaveCount(0);
    } else {
      await expect(
        page.locator('header[aria-label="Desktop top header"] button[aria-label="Switch to light mode"]'),
      ).toBeVisible();
    }

    const overflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth;
    });
    expect(overflow).toBe(false);

    if (test.info().project.name === 'mobile') {
      await expect(page.locator('aside[aria-label="Primary sidebar"]')).toBeHidden();
      await expect(page.locator('header[aria-label="Desktop top header"]')).toBeHidden();
      await expect(page.getByRole('button', { name: /Open sidepanel/i })).toHaveCount(0);
    } else {
      const sidebar = page.locator('aside[aria-label="Primary sidebar"]');
      await expect(sidebar).toBeVisible();
      await expect(page.locator('header[aria-label="Desktop top header"]')).toBeVisible();
      // Hover-to-expand rail grows smoothly from 64px to 240px on pointer hover
      const collapsedBox = await sidebar.boundingBox();
      expect(collapsedBox?.width).toBeLessThan(80);
      await sidebar.hover();
      await expect
        .poll(async () => (await sidebar.boundingBox())?.width ?? 0)
        .toBeGreaterThan(200);
      await page.mouse.move(600, 100);
    }

    await expect(page.locator('button:visible', { hasText: /^Library$/i })).toHaveCount(0);

    if (test.info().project.name === 'mobile') {
      await page.locator('button:visible', { hasText: /^Search$/i }).first().click();
    } else {
      await page.getByLabel('Global desktop search').click();
    }
    await expect(page.getByRole('heading', { name: /Search/i })).toBeVisible();

    // Navigate to Settings for Dark / Light mode toggle and persistence
    await page.locator('button:visible', { hasText: /^Settings$/i }).first().click();
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.locator('button[aria-label="Switch to light mode"]:visible').first().click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(244, 242, 236)');
    await expect(page.getByRole('heading', { name: 'Appearance' })).toHaveCSS(
      'color',
      'rgb(23, 23, 22)',
    );
    await expect(page.getByRole('tab', { name: 'All' })).toHaveCSS(
      'background-color',
      'rgb(23, 23, 22)',
    );

    const lightOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth;
    });
    expect(lightOverflow).toBe(false);

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.locator('button:visible', { hasText: /^Settings$/i }).first().click();
    await page.locator('button[aria-label="Switch to dark mode"]:visible').first().click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // Verify 320px ultra-compact phone viewport fits top filter bar, 5 bottom nav items, and Import sheet without horizontal overflow
    await page.setViewportSize({ width: 320, height: 568 });
    await page.locator('button:visible', { hasText: /^Home$/i }).first().click();
    const smallPhoneOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(smallPhoneOverflow).toBe(false);

    // Ensure Import modal opens cleanly without clipping on compact phones
    await page.getByRole('button', { name: /Import Local ZIP|Import Files/i }).first().click();
    await expect(page.getByRole('dialog', { name: /Import Media/i })).toBeVisible();
    await page.getByRole('button', { name: 'Close import modal' }).click();

    expect(errors).toEqual([]);
  });
});
