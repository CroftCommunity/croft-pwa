// M0 D2 probe (tally roadmap, discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md).
// NOT production code. Question: can a page POST a text/plain report to a different
// origin and READ the reply, and what must the receiver answer for that to work?
// Usage: node d2-cross-origin-send.mjs <abs path to a playwright index.mjs>
import { createServer } from 'node:http';
const { chromium, webkit, firefox } = await import(process.argv[2]);

const PAGE_PORT = 4801, RX_PORT = 4802;
const pageOrigin = `http://127.0.0.1:${PAGE_PORT}`;
let seen = [];
const page = createServer((_q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<!doctype html><title>p</title>'); }).listen(PAGE_PORT, '127.0.0.1');
const rx = createServer((q, r) => {
  let body = '';
  q.on('data', (c) => (body += c));
  q.on('end', () => {
    const mode = new URL(q.url, 'http://x').searchParams.get('mode');
    seen.push({ method: q.method, mode, ct: q.headers['content-type'] ?? null, origin: q.headers.origin ?? null,
      referer: q.headers.referer ?? null, cookie: q.headers.cookie ?? null, ua: !!q.headers['user-agent'], body });
    const h = { 'content-type': 'text/plain' };
    if (mode !== 'nocors') h['access-control-allow-origin'] = pageOrigin;
    if (q.method === 'OPTIONS') { h['access-control-allow-methods'] = 'POST'; h['access-control-allow-headers'] = 'content-type'; }
    r.writeHead(q.method === 'OPTIONS' ? 204 : 200, h); r.end(q.method === 'OPTIONS' ? '' : 'ack');
  });
}).listen(RX_PORT, '127.0.0.1');

const cases = [
  { name: 'text/plain, receiver sends NO allow-origin', mode: 'nocors', ct: 'text/plain' },
  { name: 'text/plain, receiver sends allow-origin', mode: 'cors', ct: 'text/plain' },
  { name: 'application/json, receiver sends allow-origin', mode: 'cors', ct: 'application/json' },
  { name: 'text/plain + keepalive, allow-origin', mode: 'cors', ct: 'text/plain', keepalive: true },
  { name: 'text/plain, referrerPolicy no-referrer, credentials omit', mode: 'cors', ct: 'text/plain', lean: true },
];
const out = {};
for (const [engine, launcher] of [['chromium', chromium], ['webkit', webkit], ['firefox', firefox]]) {
  const browser = await launcher.launch();
  const p = await (await browser.newContext()).newPage();
  await p.goto(pageOrigin + '/');
  out[engine] = { version: browser.version(), cases: [] };
  for (const c of cases) {
    seen = [];
    const result = await p.evaluate(async ({ url, c }) => {
      try {
        const init = { method: 'POST', headers: { 'content-type': c.ct }, body: '{"v":2}' };
        if (c.keepalive) init.keepalive = true;
        if (c.lean) { init.referrerPolicy = 'no-referrer'; init.credentials = 'omit'; }
        const res = await fetch(url, init);
        return { readable: true, status: res.status, text: await res.text() };
      } catch (e) { return { readable: false, error: String(e) }; }
    }, { url: `http://127.0.0.1:${RX_PORT}/v1/report?mode=${c.mode}`, c });
    out[engine].cases.push({ case: c.name, page: result,
      receiverSaw: seen.map((s) => ({ method: s.method, ct: s.ct, origin: s.origin, referer: s.referer, cookie: s.cookie, ua: s.ua, bodyArrived: s.body.length > 0 })) });
  }
  await browser.close();
}
page.close(); rx.close();
console.log(JSON.stringify(out, null, 2));
