import { test, expect, type Page } from '@playwright/test';

// The Metrics page is the library's exported panel (croft-pwa/tally), on the gate's build:
// no receiver is set, so a report goes to the console, nothing leaves the device, and the
// page says "logged" where a build with a receiver says "sent".
// Sharing is on unless the visitor chose otherwise or the browser sends the privacy signal.
// Report shape: docs/TALLY-CONTRACT.md § 1.

interface Report {
  v: number;
  app: string;
  period: string;
  ticket: string | null;
  counts: Record<string, number>;
}

const today = (): string => new Date().toISOString().slice(0, 10);
const part = (name: string): string => `[data-tally="${name}"]`;
const count = (name: string): string => part(`count:${today()}:${name}`);

/** Console lines the library's console transport wrote, parsed back into reports. */
function watchReports(page: Page): Report[] {
  const reports: Report[] = [];
  page.on('console', (msg) => {
    const text = msg.text();
    const at = text.indexOf('{');
    if (text.startsWith('[tally] report') && at > 0) reports.push(JSON.parse(text.slice(at)) as Report);
  });
  return reports;
}

/** Requests to anywhere but the test server. */
function watchOffOrigin(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (req) => {
    const host = new URL(req.url()).hostname;
    if (host && host !== 'localhost' && host !== '127.0.0.1') urls.push(req.url());
  });
  return urls;
}

/** Put values in this origin's storage before any app code has run. */
async function seed(page: Page, entries: Record<string, string>): Promise<void> {
  await page.goto('/no-such-page-for-seeding');
  await page.evaluate((all) => {
    for (const [key, value] of Object.entries(all)) localStorage.setItem(key, value);
  }, entries);
}

/** The browser asks sites not to share data (absent in Chromium, so it is put there). */
async function withPrivacySignal(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { configurable: true, get: () => true });
  });
}

/**
 * A browser that exposes no timing entries, which records no timings (docs/TALLY-CONTRACT.md
 * § 2). The common timings land a moment after a page loads, so with them a report's exact
 * contents, and whether anything is waiting, would depend on that moment. These tests are
 * about sharing and sending; the timings have their own (tally-kinds.spec.ts).
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'PerformanceObserver', { configurable: true, value: undefined });
    performance.getEntriesByType = () => [];
  });
});

const stored = (page: Page): Promise<Record<string, string>> => page.evaluate(() => ({ ...localStorage }));

async function nextReports(page: Page): Promise<Report[]> {
  return JSON.parse(await page.locator(part('next-report')).innerText()) as Report[];
}

test('a first visit is counted and shared by default, and the page says so', async ({ page }) => {
  const reports = watchReports(page);
  const offOrigin = watchOffOrigin(page);
  await page.goto('/metrics.html');
  await expect(page.getByRole('heading', { name: 'Metrics', level: 1 })).toBeVisible();

  await expect(page.locator(part('sharing-state'))).toHaveText('Sharing is on. This is the default; you can turn it off.');
  await expect(page.locator(part('last-attempt'))).toContainText('logged to the console at');
  await expect(page.locator(count('page_metrics'))).toContainText('logged 1');
  expect(reports).toHaveLength(1);
  expect(Object.keys(reports[0] ?? {}).sort()).toEqual(['app', 'counts', 'period', 'ticket', 'v']);
  expect(reports[0]).toMatchObject({ v: 2, app: 'croft-pwa', period: today(), counts: { page_metrics: 1 } });
  expect(reports[0]?.ticket).toMatch(/^[A-Za-z0-9_-]{22}$/);

  // The disclosure names every counter with its plain-language line, and where a report goes.
  await expect(page.locator(part('registry:page_home'))).toContainText('That the home screen was opened');
  await expect(page.locator(part('registry:page_metrics'))).toContainText('That the metrics screen was opened');
  await expect(page.locator(part('send-now'))).toHaveText('Send now (to the console: no receiver is configured)');
  await expect(page.getByText('Here no request is made at all.')).toBeVisible();
  // No choice was made, so none is stored.
  expect(Object.keys(await stored(page))).not.toContain('tally:croft-pwa:no-receiver:sharing');
  expect(offOrigin).toEqual([]);
});

test('with the browser\'s privacy signal, a first visit is counted but not shared, and the page says why', async ({ page }) => {
  const reports = watchReports(page);
  await withPrivacySignal(page);
  await page.goto('/metrics.html');
  await expect(page.locator(part('sharing-state'))).toContainText('Global Privacy Control');
  await expect(page.locator(count('page_metrics'))).toContainText('not shared 1');
  await expect(page.locator(part('next-empty'))).toHaveText('Sharing is off: nothing will be sent.');
  await page.locator(part('send-now')).click();
  await expect(page.locator(part('next-empty'))).toBeVisible();
  expect(reports).toEqual([]);
});

test('the visitor\'s own choice beats the privacy signal, and lasts', async ({ page }) => {
  const reports = watchReports(page);
  await withPrivacySignal(page);
  await page.goto('/metrics.html');
  await page.locator(part('sharing-toggle')).click();
  await expect(page.locator(part('sharing-state'))).toHaveText('Sharing is on because you turned it on.');
  await page.reload();
  await expect(page.locator(part('sharing-state'))).toHaveText('Sharing is on because you turned it on.');
  await expect(page.locator(part('last-attempt'))).toContainText('logged to the console at');
  // Only the visit made after choosing: the first was counted while sharing was off. The
  // day's region is counted once more now that sharing is on, so the day is not missing.
  expect(reports.map((r) => r.counts)).toEqual([{ page_metrics: 1, active_day__europe: 1 }]);
  await expect(page.locator(count('page_metrics'))).toContainText('not shared 1');
});

test('a second report carries only what was counted since the first', async ({ page }) => {
  const reports = watchReports(page);
  const offOrigin = watchOffOrigin(page);
  await page.goto('/metrics.html');
  await expect(page.locator(part('last-attempt'))).toContainText('logged to the console at');
  await expect(page.locator(part('next-empty'))).toHaveText('Nothing is waiting to be sent.');
  expect(reports).toHaveLength(1);

  // Second load inside five minutes: one more visit is waiting, and the page shows the exact
  // report that will carry it — 1, not the running total of 2.
  await page.reload();
  await expect(page.locator(part('next-report'))).toBeVisible();
  expect(await nextReports(page)).toEqual([{ v: 2, app: 'croft-pwa', period: today(), ticket: null, counts: { page_metrics: 1 } }]);
  expect(await page.locator(part('next-report')).innerText()).not.toMatch(/device|session/i);
  expect(reports).toHaveLength(1);

  // The user's own button sends it now.
  await page.locator(part('send-now')).click();
  await expect(page.locator(part('next-empty'))).toHaveText('Nothing is waiting to be sent.');
  expect(reports).toHaveLength(2);
  expect(reports[1]?.counts).toEqual({ page_metrics: 1 });
  expect(reports[1]?.ticket).not.toBe(reports[0]?.ticket);
  await expect(page.locator(count('page_metrics'))).toContainText('logged 2');
  expect(offOrigin).toEqual([]);
});

test('turning sharing off means nothing counted so far is ever sent, and the choice lasts', async ({ page }) => {
  const reports = watchReports(page);
  await page.goto('/metrics.html'); // counted and sent
  await expect(page.locator(part('last-attempt'))).toContainText('logged to the console at');
  await page.reload(); // one more, waiting
  await expect(page.locator(part('next-report'))).toBeVisible();

  await page.locator(part('sharing-toggle')).click();
  await expect(page.locator(part('sharing-state'))).toHaveText('Sharing is off because you turned it off.');
  await expect(page.locator(part('next-empty'))).toHaveText('Sharing is off: nothing will be sent.');
  await page.reload(); // counted while off
  await expect(page.locator(part('sharing-state'))).toHaveText('Sharing is off because you turned it off.');

  await page.locator(part('sharing-toggle')).click();
  await expect(page.locator(part('next-empty'))).toHaveText('Nothing is waiting to be sent.');
  await page.locator(part('send-now')).click();
  await expect(page.locator(count('page_metrics'))).toContainText('logged 1');
  await expect(page.locator(count('page_metrics'))).toContainText('not shared 2');
  expect(reports).toHaveLength(1);
});

test('counts waiting when the privacy signal appears are withdrawn, not sent', async ({ page }) => {
  const reports = watchReports(page);
  await page.goto('/metrics.html'); // counted and sent
  await expect(page.locator(part('last-attempt'))).toContainText('logged to the console at');
  await page.reload(); // one more, waiting
  await expect(page.locator(part('next-report'))).toBeVisible();

  await withPrivacySignal(page);
  await page.reload();
  await expect(page.locator(part('sharing-state'))).toContainText('Global Privacy Control');
  await expect(page.locator(part('next-empty'))).toHaveText('Sharing is off: nothing will be sent.');
  await expect(page.locator(count('page_metrics'))).toContainText('logged 1');
  await expect(page.locator(count('page_metrics'))).toContainText('not shared 2');
  expect(reports).toHaveLength(1);
});

test('what was counted before sharing became the default stays on the device', async ({ page }) => {
  // The released code recorded with sharing off: everything it stored is under `local`.
  const reports = watchReports(page);
  await seed(page, {
    'tally:croft-pwa:no-receiver:counts': JSON.stringify({ v: 1, periods: { [today()]: { counted: {}, local: { page_home: 3 } } }, events: [] }),
  });
  await page.goto('/metrics.html');
  await expect(page.locator(part('last-attempt'))).toContainText('logged to the console at');
  await expect(page.locator(count('page_home'))).toContainText('not shared 3');
  await expect(page.locator(count('page_home'))).not.toContainText('logged');
  expect(reports.map((r) => r.counts)).toEqual([{ page_metrics: 1, active_day__europe: 1 }]);
});

for (const [oldValue, sentence] of [
  ['off', 'Sharing is off because you turned it off.'],
  ['on', 'Sharing is on because you turned it on.'],
] as const) {
  test(`a choice made with the old switch (${oldValue}) is kept as the visitor's own`, async ({ page }) => {
    await seed(page, { 'croft-measure-consent': oldValue });
    await page.goto('/metrics.html');
    await expect(page.locator(part('sharing-state'))).toHaveText(sentence);
    const after = await stored(page);
    expect(after['tally:croft-pwa:no-receiver:sharing']).toBe(oldValue);
    expect(Object.keys(after)).not.toContain('croft-measure-consent');
  });
}

test('an old "off" is honoured on whichever page is opened first: the visit is local and nothing is sent', async ({ page }) => {
  const reports = watchReports(page);
  await seed(page, { 'croft-measure-consent': 'off' });
  await page.goto('/index.html');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.goto('/metrics.html');
  await expect(page.locator(count('page_home'))).toContainText('not shared 1');
  await expect(page.locator(count('page_home'))).not.toContainText('logged');
  expect(reports).toEqual([]);
});

test('clear empties the page and what it stored, and keeps the sharing choice', async ({ page }) => {
  await page.goto('/metrics.html');
  await page.locator(part('sharing-toggle')).click();
  await page.locator(part('sharing-toggle')).click();
  await expect(page.locator(count('page_metrics'))).toBeVisible();
  await page.locator(part('clear')).click();
  await expect(page.locator(part('counts-empty'))).toHaveText('Nothing counted yet.');
  await expect(page.locator(part('event'))).toHaveCount(0);
  await expect(page.locator(part('last-attempt'))).toHaveText('No report has been made yet.');
  const after = await stored(page);
  expect(Object.keys(after).filter((key) => key.startsWith('tally:')).sort()).toEqual(['tally:croft-pwa:no-receiver:sharing']);
  expect(after['tally:croft-pwa:no-receiver:sharing']).toBe('on');
});

test('the trial\'s old keys are removed, and no device or session identifier is stored', async ({ page }) => {
  await seed(page, {
    'croft-measure-state': '{"period":"2026-07","counts":{"page_home":9},"events":[]}',
    'croft-measure-device': 'dev-123',
    'croft-measure-lastflush': '{}',
  });
  await page.evaluate(() => sessionStorage.setItem('croft-measure-session', 'sess-456'));
  await page.goto('/metrics.html');
  await expect(page.getByRole('heading', { name: 'Metrics', level: 1 })).toBeVisible();
  const kept = await page.evaluate(() => ({
    local: Object.keys(localStorage).sort(),
    session: Object.keys(sessionStorage).sort(),
    all: JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
  }));
  expect(kept.local.filter((k) => k.startsWith('croft-measure'))).toEqual([]);
  expect(kept.session.filter((k) => k.startsWith('croft-measure'))).toEqual([]);
  expect(kept.local).toContain('tally:croft-pwa:no-receiver:counts');
  expect(kept.all).not.toMatch(/dev-123|sess-456|deviceId|sessionId/);
  // The old running total was not carried over.
  await expect(page.locator(count('page_home'))).toHaveCount(0);
});

test('every button in the panel is at least 44px tall, at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/metrics.html');
  const heights = await page.locator('.tally-panel button').evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().height));
  expect(heights.length).toBeGreaterThanOrEqual(3);
  expect(heights.filter((h) => h < 44)).toEqual([]);
});
