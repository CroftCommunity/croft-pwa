import { test, expect, type Page } from '@playwright/test';

// A PR preview is served inside the published site, on the same origin. This suite serves
// the two builds that way (playwright.config.ts): the receiver-addressed build at the root,
// the default no-receiver build under /pr-preview/pr-1/. It is the one gated test of a
// build shaped like the published one: its stored keys are the ones visitors' browsers
// already hold, and its report carries only what was counted on it.

const RECEIVER = 'http://127.0.0.1:8788/v1/report';
const PREVIEW = '/pr-preview/pr-1';

interface Posted {
  readonly app: string;
  readonly counts: Record<string, number>;
}

/** Stand in for the receiver: accept every report and keep what was posted. */
async function receiver(page: Page): Promise<Posted[]> {
  const posted: Posted[] = [];
  await page.route(RECEIVER, async (route) => {
    posted.push(JSON.parse(route.request().postData() ?? '{}') as Posted);
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"ok":true}' });
  });
  return posted;
}

const keys = (page: Page, where: 'localStorage' | 'sessionStorage'): Promise<string[]> =>
  page.evaluate((w) => Object.keys(w === 'localStorage' ? localStorage : sessionStorage).filter((k) => k.startsWith('tally:')).sort(), where);

test('a visit to the preview is never sent by the published build, and each keeps its own keys', async ({ page }) => {
  const posted = await receiver(page);

  // Two visits to the preview's home page, then one to the published site's.
  await page.goto(`${PREVIEW}/index.html`);
  await page.goto(`${PREVIEW}/user-guide.html`);
  await page.goto(`${PREVIEW}/index.html`);
  expect(posted).toEqual([]);

  await page.goto('/index.html');
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]?.app).toBe('croft-pwa');
  expect(posted[0]?.counts['page_home']).toBe(1);
  expect(posted[0]?.counts['page_guide']).toBeUndefined();
  // Arriving from the preview is not a move inside the published site.
  expect(Object.keys(posted[0]?.counts ?? {}).filter((name) => name.startsWith('nav_'))).toEqual([]);

  const local = await keys(page, 'localStorage');
  // The published build: the keys every earlier version used.
  expect(local).toContain('tally:croft-pwa:counts');
  expect(local).toContain('tally:croft-pwa:sends');
  expect(local).toContain('tally:croft-pwa:day');
  // The preview: its own.
  expect(local).toContain('tally:croft-pwa:no-receiver:counts');
  expect(local).toContain('tally:croft-pwa:no-receiver:day');
  expect(local.filter((k) => !k.startsWith('tally:croft-pwa:no-receiver:') && !['tally:croft-pwa:counts', 'tally:croft-pwa:sends', 'tally:croft-pwa:day'].includes(k))).toEqual([]);
  expect(await keys(page, 'sessionStorage')).toEqual(['tally:croft-pwa:no-receiver:previous', 'tally:croft-pwa:previous']);
});

test('turning sharing off on the preview leaves the published site sharing', async ({ page }) => {
  const posted = await receiver(page);
  await page.goto(`${PREVIEW}/metrics.html`);
  await page.locator('[data-tally="sharing-toggle"]').click();
  expect(await page.evaluate(() => localStorage.getItem('tally:croft-pwa:no-receiver:sharing'))).toBe('off');
  expect(await page.evaluate(() => localStorage.getItem('tally:croft-pwa:sharing'))).toBeNull();

  await page.goto('/metrics.html');
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]?.counts['page_metrics']).toBe(1);
});

test('coming back from a preview counts the page on the published site, and no move', async ({ page, baseURL }) => {
  const posted = await receiver(page);
  await page.goto('/index.html');
  await expect.poll(() => posted.length).toBe(1);
  await page.goto(`${PREVIEW}/user-guide.html`);
  // Back on the published site, arriving from the preview (as a link there would bring
  // the visitor). The published site still remembers home, and home to the guide is a
  // declared move, but this visit did not come from home.
  await page.goto('/user-guide.html', { referer: `${baseURL}${PREVIEW}/user-guide.html` });
  expect(await page.evaluate(() => document.referrer)).toContain(`${PREVIEW}/`);
  await page.goto('/metrics.html');
  await page.locator('[data-tally="send-now"]').click();
  await expect.poll(() => posted.length).toBe(2);
  expect(posted[1]?.counts['page_guide']).toBe(1);
  expect(Object.keys(posted[1]?.counts ?? {}).filter((name) => name.startsWith('nav_'))).toEqual([]);
});

test('a link inside the published site is still a move', async ({ page, baseURL }) => {
  const posted = await receiver(page);
  await page.goto('/index.html');
  await expect.poll(() => posted.length).toBe(1);
  await page.goto('/user-guide.html', { referer: `${baseURL}/index.html` });
  await page.goto('/metrics.html');
  await page.locator('[data-tally="send-now"]').click();
  await expect.poll(() => posted.length).toBe(2);
  expect(posted[1]?.counts['nav_home__to__guide']).toBe(1);
});

test('the published build says "sent"; the preview, which only writes to the console, says "logged"', async ({ page }) => {
  const posted = await receiver(page);
  const day = new Date().toISOString().slice(0, 10);
  const count = `[data-tally="count:${day}:page_metrics"]`;
  const last = '[data-tally="last-attempt"]';

  await page.goto('/metrics.html');
  await expect.poll(() => posted.length).toBe(1);
  await expect(page.locator(last)).toHaveText(new RegExp(`^Last report: ${day}, sent \\d{4}-\\d\\d-\\d\\dT[\\d:.]+Z\\.$`));
  await expect(page.locator(count)).toContainText('sent 1');
  await expect(page.locator('.tally-panel')).not.toContainText('logged');

  await page.goto(`${PREVIEW}/metrics.html`);
  await expect(page.locator(last)).toHaveText(new RegExp(`^Last report: ${day}, logged to the console at \\d{4}-\\d\\d-\\d\\dT[\\d:.]+Z\\.$`));
  await expect(page.locator(count)).toContainText('logged 1');
  await expect(page.locator(count)).not.toContainText('sent');
  expect(posted).toHaveLength(1);
});
