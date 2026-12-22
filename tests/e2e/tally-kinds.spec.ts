import { test, expect, type Page } from '@playwright/test';

// The further kinds of counter, on the built site (plan 2026-12-04-plan-tally-kinds-of-counter.md):
// a declared move between two pages, the once-a-day counts, and the common timings. The
// gate's build has no receiver, so a report goes to the console. Names: docs/TALLY-CONTRACT.md § 2.
//
// The five once-a-day names this browser must count, worked out by hand from the contract's
// tables (never by calling the library's own functions):
// - the suite's time zone is Europe/Lisbon (playwright.config.ts); Portugal is in the United
//   Nations' Southern Europe;
// - both projects are Playwright's "Desktop Chrome", whose string is "Mozilla/5.0 (Windows
//   NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/<version>
//   Safari/537.36": no `Edg`, so `Chrome/` makes the browser chrome; not iOS and no
//   `Firefox/`, so `Chrome/` makes the engine chromium; no `Android` or iPhone, so `Windows`
//   makes the system windows; none of the phone or tablet rows, so the device is desktop.
const ONCE_A_DAY = [
  'active_place__southern_europe',
  'active_browser__chrome',
  'active_engine__chromium',
  'active_system__windows',
  'active_device__desktop',
] as const;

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

test('the browser says of itself what the hand-derived names assume', async ({ page }) => {
  await page.goto('/index.html');
  const self = await page.evaluate(() => ({ zone: Intl.DateTimeFormat().resolvedOptions().timeZone, agent: navigator.userAgent }));
  expect(self.zone).toBe('Europe/Lisbon');
  expect(self.agent).toMatch(/^Mozilla\/5\.0 \(Windows NT 10\.0; Win64; x64\) AppleWebKit\/537\.36 \(KHTML, like Gecko\) Chrome\/[\d.]+ Safari\/537\.36$/);
});

test('the first use of a day counts one name of each of the five kinds, and they go out in the report', async ({ page }) => {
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

  for (const name of ONCE_A_DAY) expect(await total(page, name), name).toBe(1);
  // Exactly one name of each kind, and three pages later still one: once a day.
  for (const kind of ['place', 'browser', 'engine', 'system', 'device']) {
    await expect(page.locator(`[data-tally^="count:"][data-tally*=":active_${kind}__"]`)).toHaveCount(1);
  }
  await expect(page.locator('[data-tally^="count:"][data-tally*=":active_"]')).toHaveCount(5);
  // The first report of the day carries all five beside the page that caused them.
  // (A timing may or may not have landed in time to ride with it.)
  expect(reports[0]?.counts).toMatchObject({ page_home: 1, ...Object.fromEntries(ONCE_A_DAY.map((name) => [name, 1])) });
  expect(Object.keys(reports[0]?.counts ?? {}).filter((name) => name.startsWith('active_')).sort()).toEqual([...ONCE_A_DAY].sort());
});

test('the site reports the five new once-a-day names and no six-region name', async ({ page }) => {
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
  expect(names.filter((name) => name.startsWith('active_')).sort()).toEqual([...ONCE_A_DAY].sort());
  const known = /^(page_(home|guide|metrics)|nav_home__to__guide|active_(place__southern_europe|browser__chrome|engine__chromium|system__windows|device__desktop)|time_(load|fcp|lcp)__(le_(250|500|1000|2000|4000|8000)|gt_8000))$/;
  expect(names.filter((name) => !known.test(name))).toEqual([]);
  // The six-region count is not made on the device either, or listed as counted.
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(stored).not.toContain('active_day');
  await expect(page.locator('[data-tally="registry:active_day"]')).toHaveCount(0);
  await expect(page.locator('[data-tally^="registry:active_"]')).toHaveCount(5);
});

test.describe('in a time zone the table does not list', () => {
  test.use({ timezoneId: 'UTC' });
  test('the place is other, and what the browser is does not change', async ({ page }) => {
    await page.goto('/metrics.html');
    await expect(page.locator('[data-tally="last-attempt"]')).toBeVisible();
    expect(await total(page, 'active_place__other')).toBe(1);
    await expect(page.locator('[data-tally^="count:"][data-tally*=":active_place__"]')).toHaveCount(1);
    for (const name of ONCE_A_DAY.slice(1)) expect(await total(page, name), name).toBe(1);
  });
});

test.describe('in a time zone of another part of the world', () => {
  test.use({ timezoneId: 'Asia/Tokyo' });
  test('the place is eastern_asia', async ({ page }) => {
    await page.goto('/metrics.html');
    await expect(page.locator('[data-tally="last-attempt"]')).toBeVisible();
    expect(await total(page, 'active_place__eastern_asia')).toBe(1);
    await expect(page.locator('[data-tally^="count:"][data-tally*=":active_place__"]')).toHaveCount(1);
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
  const allowed = /^(page_[a-z_]+|feature_theme_toggle|nav_home__to__(guide|standards)|active_(place__southern_europe|browser__chrome|engine__chromium|system__windows|device__desktop)|time_(load|fcp|lcp)__(le_(250|500|1000|2000|4000|8000)|gt_8000))$/;
  expect([...names].filter((name) => !allowed.test(name))).toEqual([]);
  expect([...names].some((name) => name.startsWith('time_load__'))).toBe(true);
});
