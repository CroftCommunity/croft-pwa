import { test, expect } from '@playwright/test';

test('settings shows an Update control, About, and the Croft attribution', async ({ page }) => {
  await page.goto('/settings.html');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();

  // Update control (the explicit half of "ask, don't ambush"). With the SW
  // blocked in the hermetic gate, no update is waiting, so it reads as idle.
  const update = page.locator('[data-testid="update-button"]');
  await expect(update).toBeVisible();
  await expect(update).toHaveText(/Check for updates|Update available/);

  // About + Croft attribution.
  await expect(page.getByRole('heading', { name: 'About' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Croft', exact: true }).first()).toHaveAttribute(
    'href',
    'https://croft.ing',
  );
});

test('every page carries the Croft attribution in the footer', async ({ page }) => {
  for (const path of ['/index.html', '/user-guide.html', '/reference.html', '/metrics.html']) {
    await page.goto(path);
    const attr = page.locator('[data-croft-attribution]');
    await expect(attr).toHaveAttribute('href', 'https://croft.ing');
  }
});

test('settings has a "Usage data" entry that says whether sharing is on, and why, and opens the panel', async ({ page }) => {
  await page.goto('/settings.html');
  await expect(page.getByRole('heading', { name: 'Usage data', level: 2 })).toBeVisible();
  await expect(page.locator('[data-testid="usage-state"]')).toHaveText('Sharing is on. This is the default; you can turn it off.');
  const link = page.locator('[data-testid="usage-link"]');
  await expect(link).toHaveText('See what is counted, or turn it off');
  expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await link.click();
  await expect(page.getByRole('heading', { name: 'Metrics', level: 1 })).toBeVisible();

  // The entry says the same thing as the panel after a choice is made there.
  await page.locator('[data-tally="sharing-toggle"]').click();
  await page.goto('/settings.html');
  await expect(page.locator('[data-testid="usage-state"]')).toHaveText('Sharing is off because you turned it off.');
});
