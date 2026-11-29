import { test, expect, type Page } from '@playwright/test';

// The Metrics page on the croft-pwa/tally library, console transport: nothing leaves the
// device, and the page shows exactly what would. Report shape: docs/TALLY-CONTRACT.md § 1.

interface Report {
  v: number;
  app: string;
  period: string;
  ticket: string | null;
  counts: Record<string, number>;
}

const today = (): string => new Date().toISOString().slice(0, 10);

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

async function nextReports(page: Page): Promise<Report[]> {
  return JSON.parse(await page.locator('[data-testid="next-report"]').innerText()) as Report[];
}

async function turnSharingOn(page: Page): Promise<void> {
  const toggle = page.locator('[data-testid="consent-toggle"]');
  await expect(toggle).toHaveText(/Sharing: off/);
  await toggle.click();
  await expect(toggle).toHaveText(/Sharing: on/);
}

test('with sharing off the page counts locally, lists what is counted, and has nothing to send', async ({ page }) => {
  const reports = watchReports(page);
  await page.goto('/metrics.html');
  await expect(page.getByRole('heading', { name: 'Metrics', level: 1 })).toBeVisible();

  // Visiting the page counts page_metrics on this device, marked as not shared.
  const row = page.locator('[data-count="page_metrics"]');
  await expect(row).toBeVisible();
  await expect(row).toContainText('not shared 1');

  // The disclosure list names every counter with its plain-language line.
  await expect(page.locator('.measure-list', { hasText: 'page_home' }).first()).toBeVisible();
  await expect(page.getByText('That the metrics screen was opened')).toBeVisible();

  await expect(page.locator('[data-testid="next-empty"]')).toContainText('Sharing is off');
  await expect(page.locator('[data-testid="next-report"]')).toHaveCount(0);
  await page.locator('[data-testid="flush-now"]').click();
  await expect(page.locator('[data-testid="next-empty"]')).toBeVisible();
  expect(reports).toEqual([]);
});

test('sharing is opt-in, persists, and defaults off', async ({ page }) => {
  await page.goto('/metrics.html');
  await turnSharingOn(page);
  await page.reload();
  await expect(page.locator('[data-testid="consent-toggle"]')).toHaveText(/Sharing: on/);
});

test('a second report carries only what was counted since the first', async ({ page }) => {
  const reports = watchReports(page);
  const offOrigin: string[] = [];
  page.on('request', (req) => {
    const host = new URL(req.url()).hostname;
    if (host && host !== 'localhost' && host !== '127.0.0.1') offOrigin.push(req.url());
  });

  await page.goto('/metrics.html');
  await turnSharingOn(page);

  // First load with sharing on: the visit is counted and sent at once (to the console).
  await page.reload();
  await expect(page.locator('[data-testid="last-attempt"]')).toContainText('sent');
  await expect(page.locator('[data-testid="next-empty"]')).toContainText('Nothing is waiting');
  expect(reports).toHaveLength(1);
  const first = reports[0];
  expect(Object.keys(first ?? {}).sort()).toEqual(['app', 'counts', 'period', 'ticket', 'v']);
  expect(first).toMatchObject({ v: 2, app: 'croft-pwa', period: today(), counts: { page_metrics: 1 } });
  expect(first?.ticket).toMatch(/^[A-Za-z0-9_-]{22}$/);
  await expect(page.locator('[data-count="page_metrics"]')).toContainText('sent 1');

  // Second load inside five minutes: one more visit is waiting, and the page shows the exact
  // report that will carry it — 1, not the running total of 2.
  await page.reload();
  await expect(page.locator('[data-testid="next-report"]')).toBeVisible();
  const waiting = await nextReports(page);
  expect(waiting).toEqual([{ v: 2, app: 'croft-pwa', period: today(), ticket: null, counts: { page_metrics: 1 } }]);
  const preview = await page.locator('[data-testid="next-report"]').innerText();
  expect(preview).not.toMatch(/device|session/i);
  expect(reports).toHaveLength(1);

  // The user's own button sends it now.
  await page.locator('[data-testid="flush-now"]').click();
  await expect(page.locator('[data-testid="next-empty"]')).toContainText('Nothing is waiting');
  expect(reports).toHaveLength(2);
  expect(reports[1]?.counts).toEqual({ page_metrics: 1 });
  expect(reports[1]?.ticket).not.toBe(first?.ticket);
  await expect(page.locator('[data-count="page_metrics"]')).toContainText('sent 2');

  expect(offOrigin).toEqual([]);
});

test('turning sharing off means nothing counted so far is ever sent', async ({ page }) => {
  const reports = watchReports(page);
  await page.goto('/metrics.html');
  await turnSharingOn(page);
  await page.reload(); // counted and sent
  await expect(page.locator('[data-testid="last-attempt"]')).toContainText('sent');
  await page.reload(); // one more, waiting
  await expect(page.locator('[data-testid="next-report"]')).toBeVisible();

  const toggle = page.locator('[data-testid="consent-toggle"]');
  await toggle.click();
  await expect(toggle).toHaveText(/Sharing: off/);
  await expect(page.locator('[data-testid="next-empty"]')).toContainText('Sharing is off');
  await toggle.click();
  await expect(toggle).toHaveText(/Sharing: on/);
  await expect(page.locator('[data-testid="next-empty"]')).toContainText('Nothing is waiting');
  await page.locator('[data-testid="flush-now"]').click();
  await expect(page.locator('[data-count="page_metrics"]')).toContainText('sent 1');
  await expect(page.locator('[data-count="page_metrics"]')).toContainText('not shared 2');
  expect(reports).toHaveLength(1);
});

test('the trial\'s old keys are removed, and no device or session identifier is stored', async ({ page }) => {
  await page.goto('/metrics.html');
  await page.evaluate(() => {
    localStorage.setItem('croft-measure-state', '{"period":"2026-07","counts":{"page_home":9},"events":[]}');
    localStorage.setItem('croft-measure-device', 'dev-123');
    localStorage.setItem('croft-measure-lastflush', '{}');
    localStorage.setItem('croft-measure-consent', 'on');
    sessionStorage.setItem('croft-measure-session', 'sess-456');
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Metrics', level: 1 })).toBeVisible();
  const stored = await page.evaluate(() => ({
    local: Object.keys(localStorage).sort(),
    session: Object.keys(sessionStorage).sort(),
    all: JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
  }));
  expect(stored.local.filter((k) => /croft-measure-(state|device|lastflush)/.test(k))).toEqual([]);
  expect(stored.session.filter((k) => k.startsWith('croft-measure'))).toEqual([]);
  // The sharing choice is the one thing kept.
  expect(stored.local).toContain('croft-measure-consent');
  expect(stored.local).toContain('tally:croft-pwa:counts');
  expect(stored.all).not.toMatch(/dev-123|sess-456|deviceId|sessionId/);
  // The old running total was not carried over.
  await expect(page.locator('[data-count="page_home"]')).toHaveCount(0);
});
