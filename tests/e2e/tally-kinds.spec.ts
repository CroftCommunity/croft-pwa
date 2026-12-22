import { test, expect, type Page } from '@playwright/test';

// The further kinds of counter, on the built site (plan 2026-12-04-plan-tally-kinds-of-counter.md):
// a declared move between two pages, the once-a-day region, and the common timings. The
// gate's build has no receiver, so a report goes to the console. The suite's time
// zone is Europe/Lisbon (playwright.config.ts). Names: docs/TALLY-CONTRACT.md § 2.

const today = (): string => new Date().toISOString().slice(0, 10);
const line = (page: Page, name: string) => page.locator(`[data-tally="count:${today()}:${name}"]`);

/** How many of a name the panel shows for today, over every state (waiting, logged, not shared). */
async function total(page: Page, name: string): Promise<number> {
  if ((await line(page, name).count()) === 0) return 0;
  const text = (await line(page, name).innerText()).slice(name.length);
  return [...text.matchAll(/ (\d+)/g)].reduce((sum, m) => sum + Number(m[1]), 0);
}

const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name, exact: true }).first();

async function openMetrics(page: Page): Promise<void> {
  await nav(page, 'Metrics').click();
  await expect(page.getByRole('heading', { name: 'Metrics', level: 1 })).toBeVisible();
  await expect(page.locator('[data-tally="last-attempt"]')).toBeVisible();
}

test('a move between two declared pages is counted; a reload and an undeclared pair are not', async ({ page }) => {
  await page.goto('/index.html');
  await nav(page, 'Guide').click();
  await expect(page).toHaveURL(/user-guide\.html$/);
  await page.reload();
  await openMetrics(page);

  expect(await total(page, 'nav_home__to__guide')).toBe(1);
  expect(await total(page, 'page_guide')).toBe(2);
  // guide to metrics is not declared, so it is not recorded anywhere
  await expect(page.locator('[data-tally^="count:"][data-tally*=":nav_guide"]')).toHaveCount(0);
  await expect(page.locator('[data-tally="previous-page"]')).toContainText('"metrics"');
  await expect(page.locator('[data-tally="previous-page"]')).toContainText('never sent');
});

test('going back and forward counts the pages and no move; the next link counts', async ({ page }) => {
  await page.goto('/index.html');
  await nav(page, 'Guide').click();
  await expect(page).toHaveURL(/user-guide\.html$/);
  await page.goBack();
  await expect(page).toHaveURL(/index\.html$/);
  await page.goForward();
  await expect(page).toHaveURL(/user-guide\.html$/);
  await nav(page, 'Home').click();
  await expect(page).toHaveURL(/index\.html$/);
  await nav(page, 'Guide').click();
  await expect(page).toHaveURL(/user-guide\.html$/);
  await openMetrics(page);

  // Two links from home to the guide; the back and the forward step added pages only.
  expect(await total(page, 'nav_home__to__guide')).toBe(2);
  expect(await total(page, 'page_home')).toBe(3);
  expect(await total(page, 'page_guide')).toBe(3);
});

test('a page opened by its address, not from this site, is counted with no move', async ({ page }) => {
  await page.goto('/index.html');
  await page.goto('about:blank');
  await page.goto('/user-guide.html');
  await openMetrics(page);

  expect(await total(page, 'page_guide')).toBe(1);
  expect(await total(page, 'nav_home__to__guide')).toBe(0);
});

test('the region is counted once a day, from the time zone, and goes out in the report', async ({ page }) => {
  const reports: { counts: Record<string, number> }[] = [];
  page.on('console', (msg) => {
    const text = msg.text();
    const at = text.indexOf('{');
    if (text.startsWith('[tally] report') && at > 0) reports.push(JSON.parse(text.slice(at)) as { counts: Record<string, number> });
  });
  await page.goto('/index.html');
  await nav(page, 'Guide').click();
  await expect(page).toHaveURL(/user-guide\.html$/);
  await openMetrics(page);

  expect(await total(page, 'active_day__europe')).toBe(1);
  await expect(page.locator('[data-tally^="count:"][data-tally*=":active_day__"]')).toHaveCount(1);
  expect(reports[0]?.counts).toMatchObject({ page_home: 1, active_day__europe: 1 });
  await expect(page.locator('[data-tally="registry:active_day"]')).toContainText('six broad regions');
});

test('the site still reports only the names it reported before contract version 3', async ({ page }) => {
  // The library can now count a place and what the browser is, for an app that declares
  // them. This site does not declare them yet (the receiver must know them first), so what
  // it sends must not change: of the once-a-day names, the region and nothing else.
  const reports: { counts: Record<string, number> }[] = [];
  page.on('console', (msg) => {
    const text = msg.text();
    const at = text.indexOf('{');
    if (text.startsWith('[tally] report') && at > 0) reports.push(JSON.parse(text.slice(at)) as { counts: Record<string, number> });
  });
  await page.goto('/index.html');
  await nav(page, 'Guide').click();
  await expect(page).toHaveURL(/user-guide\.html$/);
  await openMetrics(page);
  await page.locator('[data-tally="send-now"]').click();
  await expect(page.locator('[data-tally="next-empty"]')).toBeVisible();

  const names = reports.flatMap((report) => Object.keys(report.counts));
  expect(names.length).toBeGreaterThan(3);
  expect(names.filter((name) => name.startsWith('active_'))).toEqual(['active_day__europe']);
  const before = /^(page_(home|guide|metrics)|nav_home__to__guide|active_day__europe|time_(load|fcp|lcp)__(le_(250|500|1000|2000|4000|8000)|gt_8000))$/;
  expect(names.filter((name) => !before.test(name))).toEqual([]);
  // Nothing of the new kinds is counted on the device either, or listed as counted.
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(stored).not.toMatch(/active_(place|browser|engine|system|device)/);
  await expect(page.locator('[data-tally^="registry:active_"]')).toHaveCount(1);
  await expect(page.locator('[data-tally="registry:active_day"]')).toBeVisible();
});

test.describe('in a time zone the table does not list', () => {
  test.use({ timezoneId: 'UTC' });
  test('the region is other', async ({ page }) => {
    await page.goto('/metrics.html');
    await expect(page.locator('[data-tally="last-attempt"]')).toBeVisible();
    expect(await total(page, 'active_day__other')).toBe(1);
  });
});

test('load and first-paint timings are counted in one bucket each, and only declared names are ever reported', async ({ page }) => {
  const names = new Set<string>();
  page.on('console', (msg) => {
    const text = msg.text();
    const at = text.indexOf('{');
    if (!text.startsWith('[tally] report') || at < 0) return;
    for (const name of Object.keys((JSON.parse(text.slice(at)) as { counts: Record<string, number> }).counts)) names.add(name);
  });
  await page.goto('/index.html');
  // The timings arrive after the page has loaded and painted.
  await page.waitForFunction(() => {
    const stored = localStorage.getItem('tally:croft-pwa:no-receiver:counts') ?? '';
    return stored.includes('time_load__') && stored.includes('time_fcp__');
  });
  await openMetrics(page);

  for (const timing of ['time_load', 'time_fcp']) {
    const lines = page.locator(`[data-tally^="count:${today()}:${timing}__"]`);
    await expect(lines).toHaveCount(1);
    await expect(lines).toHaveAttribute('data-tally', /__(le_250|le_500|le_1000|le_2000|le_4000|le_8000|gt_8000)$/);
    await expect(lines).toContainText(/ 1$/);
  }
  await page.locator('[data-tally="send-now"]').click();
  await expect(page.locator('[data-tally="next-empty"]')).toBeVisible();
  const allowed = /^(page_[a-z_]+|feature_theme_toggle|nav_home__to__(guide|standards)|active_day__europe|time_(load|fcp|lcp)__(le_(250|500|1000|2000|4000|8000)|gt_8000))$/;
  expect([...names].filter((name) => !allowed.test(name))).toEqual([]);
  expect([...names].some((name) => name.startsWith('time_load__'))).toBe(true);
});
