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
/**
 * What the first use of a day counts in this suite's browser: one name of each once-a-day
 * kind. By hand from the contract's tables (docs/TALLY-CONTRACT.md § 2): Europe/Lisbon is
 * Southern Europe, and Playwright's Desktop Chrome says Windows and `Chrome/` with no `Edg`
 * (the derivation is written out in tally-kinds.spec.ts).
 */
const ONCE_A_DAY = {
  active_place__southern_europe: 1,
  active_browser__chrome: 1,
  active_engine__chromium: 1,
  active_system__windows: 1,
  active_device__desktop: 1,
} as const;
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
  // day's once-a-day names are counted once more now that sharing is on, so the day is not missing.
  expect(reports.map((r) => r.counts)).toEqual([{ page_metrics: 1, ...ONCE_A_DAY }]);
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
  expect(reports.map((r) => r.counts)).toEqual([{ page_metrics: 1, ...ONCE_A_DAY }]);
});

test('a six-region count made before the change is still shown and still sent, and the day is not counted twice', async ({ page }) => {
  // The bundle before this change counted `active_day__europe` and stamped the day. A device
  // holding that count unsent must still send it: the receiver accepts the old name for 35
  // days. The day is already stamped, so none of the new names is counted until tomorrow.
  const reports = watchReports(page);
  await seed(page, {
    'tally:croft-pwa:no-receiver:counts': JSON.stringify({
      v: 1,
      periods: { [today()]: { counted: { page_home: 1, active_day__europe: 1 }, local: {} } },
      events: [],
    }),
    'tally:croft-pwa:no-receiver:day': today(),
  });
  await page.goto('/metrics.html');
  await expect(page.locator(part('last-attempt'))).toContainText('logged to the console at');
  expect(reports.map((r) => r.counts)).toEqual([{ page_home: 1, active_day__europe: 1, page_metrics: 1 }]);
  await expect(page.locator(count('active_day__europe'))).toContainText('logged 1');
  await expect(page.locator(`[data-tally^="count:${today()}:active_"]`)).toHaveCount(1);
});

test('a six-region count left unsent from an earlier day goes out under that day, beside today\'s new names', async ({ page }) => {
  const reports = watchReports(page);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  await seed(page, {
    'tally:croft-pwa:no-receiver:counts': JSON.stringify({
      v: 1,
      periods: { [yesterday]: { counted: { page_home: 2, active_day__europe: 1 }, local: {} } },
      events: [],
    }),
    'tally:croft-pwa:no-receiver:day': yesterday,
  });
  await page.goto('/metrics.html');
  await expect(page.locator(part('next-empty'))).toHaveText('Nothing is waiting to be sent.');
  await expect(page.locator(part(`count:${yesterday}:active_day__europe`))).toContainText('logged 1');
  const byPeriod = Object.fromEntries(reports.map((r) => [r.period, r.counts]));
  expect(byPeriod).toEqual({
    [yesterday]: { page_home: 2, active_day__europe: 1 },
    [today()]: { page_metrics: 1, ...ONCE_A_DAY },
  });
});

test('the page says, above the panel, that it is about the usage receiver and not the host', async ({ page }) => {
  await page.goto('/metrics.html');
  const scope = page.locator('[data-metrics="scope"]');
  await expect(scope).toHaveText(
    'This page is about what the usage receiver gets and keeps. The host that serves these pages is separate, and sees what any web host sees.',
  );
  // Before the panel, in reading order.
  expect(await scope.evaluate((node) => {
    const panel = document.querySelector('.tally-panel');
    return panel !== null && (node.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 && !panel.contains(node);
  })).toBe(true);
});

test('the five once-a-day counters are listed last with their sentences, and the page\'s sentence sits directly under the list', async ({ page }) => {
  await page.goto('/metrics.html');
  const lines: Record<string, string> = {
    active_place: 'active_place — That the app was used on a given day, and in which of seventeen parts of the world, taken from this device\'s time zone setting (never from its address). place · expires 2027-12-31',
    active_browser: 'active_browser — That the app was used on a given day, and in which kind of browser (Chrome, Safari, Firefox, Edge or another), with no version. browser · expires 2027-12-31',
    active_engine: 'active_engine — That the app was used on a given day, and on which browser engine (Chromium, WebKit, Gecko or another), with no version. engine · expires 2027-12-31',
    active_system: 'active_system — That the app was used on a given day, and on which kind of system (Android, iOS, Windows, macOS, Linux or another), with no version. system · expires 2027-12-31',
    active_device: 'active_device — That the app was used on a given day, and whether on a phone, a tablet or a desktop. device · expires 2027-12-31',
  };
  for (const [name, text] of Object.entries(lines)) await expect(page.locator(part(`registry:${name}`))).toHaveText(text);
  await expect(page.locator(part('registry:active_day'))).toHaveCount(0);
  await expect(page.getByText('six broad regions')).toHaveCount(0);
  const listed = await page.locator('[data-tally^="registry:"]').evaluateAll((items) => items.map((li) => li.getAttribute('data-tally')));
  expect(listed.slice(-5)).toEqual(Object.keys(lines).map((name) => `registry:${name}`));

  const sentence = 'Each of these is worked out on this device and reaches the usage receiver as a single word. The receiver never reads or stores the time zone or the browser\'s full description.';
  const under = page.locator('[data-metrics="single-word"]');
  await expect(under).toHaveText(sentence);
  const directlyUnder = (): Promise<boolean> =>
    page.evaluate(() => {
      const list = document.querySelector('[data-tally="registry:active_device"]')?.parentElement;
      const notes = document.querySelectorAll('[data-metrics="single-word"]');
      return notes.length === 1 && list?.nextElementSibling === notes[0];
    });
  expect(await directlyUnder()).toBe(true);

  // The panel draws itself again on every press; the sentence is still there, once.
  await page.locator(part('sharing-toggle')).click();
  await expect(page.locator(part('sharing-state'))).toHaveText('Sharing is off because you turned it off.');
  await expect(under).toHaveText(sentence);
  expect(await directlyUnder()).toBe(true);
  await page.locator(part('clear')).click();
  await expect(page.locator(part('counts-empty'))).toBeVisible();
  await expect(under).toHaveText(sentence);
  expect(await directlyUnder()).toBe(true);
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
