// M0 D7 + D5 probe (tally roadmap). NOT production code. Questions: which timing
// entries can a page read per engine; is navigator.globalPrivacyControl exposed;
// what does resolvedOptions().timeZone return.
// Usage: node d7-timing-and-signal.mjs <abs playwright index.mjs> <url of a built page>
const { chromium, webkit, firefox } = await import(process.argv[2]);
const url = process.argv[3];
const out = {};
for (const [engine, launcher] of [['chromium', chromium], ['webkit', webkit], ['firefox', firefox]]) {
  const browser = await launcher.launch();
  out[engine] = { version: browser.version(), zones: {} };
  const p = await (await browser.newContext()).newPage();
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForTimeout(1500);
  out[engine].page = await p.evaluate(async () => {
    const nav = performance.getEntriesByType('navigation')[0];
    const lcp = await new Promise((resolve) => {
      if (!PerformanceObserver.supportedEntryTypes?.includes('largest-contentful-paint')) return resolve('unsupported');
      let last = null;
      const o = new PerformanceObserver((l) => { for (const e of l.getEntries()) last = Math.round(e.startTime); });
      o.observe({ type: 'largest-contentful-paint', buffered: true });
      setTimeout(() => { o.disconnect(); resolve(last ?? 'supported, no entry'); }, 500);
    });
    return {
      supportedEntryTypes: PerformanceObserver.supportedEntryTypes ?? null,
      navigation: nav ? { responseStart: Math.round(nav.responseStart), domContentLoadedEventEnd: Math.round(nav.domContentLoadedEventEnd), loadEventEnd: Math.round(nav.loadEventEnd), type: nav.type } : 'no navigation entry',
      paint: performance.getEntriesByType('paint').map((e) => ({ name: e.name, t: Math.round(e.startTime) })),
      lcp,
      gpcProperty: 'globalPrivacyControl' in navigator, gpcValue: navigator.globalPrivacyControl ?? null,
      dnt: navigator.doNotTrack ?? null,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  });
  for (const tz of ['UTC', 'Etc/UTC', 'Europe/Berlin', 'America/Sao_Paulo', 'Arctic/Longyearbyen', 'Asia/Calcutta', 'US/Pacific', 'GMT']) {
    const ctx = await browser.newContext({ timezoneId: tz }).catch((e) => ({ err: String(e).slice(0, 80) }));
    if (ctx.err) { out[engine].zones[tz] = 'context refused: ' + ctx.err; continue; }
    const q = await ctx.newPage(); await q.goto(url);
    out[engine].zones[tz] = await q.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    await ctx.close();
  }
  await browser.close();
}
console.log(JSON.stringify(out, null, 2));
