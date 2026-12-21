// The build setting that says where reports go (TALLY_ENDPOINT), and what the page does
// with it. Unset means the console and nothing leaves the device; that stays the default.
// Both halves are the library's, so every app reads and acts on the setting the same way.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { destinationFor, readTallyEndpoint } from 'croft-pwa/tally';

describe('the TALLY_ENDPOINT build setting', () => {
  it('is no receiver when unset or empty', () => {
    expect(readTallyEndpoint(undefined)).toEqual({ endpoint: '', origin: '' });
    expect(readTallyEndpoint('')).toEqual({ endpoint: '', origin: '' });
  });

  it('gives the address and the origin the page must be allowed to reach', () => {
    expect(readTallyEndpoint('https://tally.example/v1/report')).toEqual({
      endpoint: 'https://tally.example/v1/report',
      origin: 'https://tally.example',
    });
  });

  it('allows plain http only for a receiver on this machine', () => {
    expect(readTallyEndpoint('http://127.0.0.1:8787/v1/report').origin).toBe('http://127.0.0.1:8787');
    expect(readTallyEndpoint('http://localhost:8787/v1/report').origin).toBe('http://localhost:8787');
    expect(() => readTallyEndpoint('http://tally.example/v1/report')).toThrow(/https/);
  });

  it.each([
    ['not a url', /TALLY_ENDPOINT/],
    ['ftp://tally.example/v1/report', /https/],
    ['https://tally.example/', /\/v1\/report/],
    ['https://tally.example/v1/report/', /\/v1\/report/],
    ['https://tally.example/v1/report?x=1', /query/],
    ['https://tally.example/v1/report#x', /query/],
    ['https://user:pw@tally.example/v1/report', /credentials/],
    ['https://user@tally.example/v1/report', /credentials/],
    ['https://:pw@tally.example/v1/report', /credentials/],
    ['https://tally.example/v1/report?', /query/],
    ['https://tally.example/v1/report#', /query/],
    ['ftp://localhost/v1/report', /https/],
    ['ws://127.0.0.1:8787/v1/report', /https/],
    ['http://localhost.example/v1/report', /https/],
  ])('refuses %s', (value, why) => {
    expect(() => readTallyEndpoint(value)).toThrow(why);
  });
});

describe('where this build sends reports', () => {
  afterEach(() => vi.unstubAllGlobals());

  const report = { v: 2, app: 'croft-pwa', period: '2026-11-30', ticket: 'AAAAAAAAAAAAAAAAAAAAAA', counts: { page_home: 1 } } as const;

  it('with no endpoint writes to the console, makes no request, and says so', async () => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    const lines: string[] = [];
    const destination = destinationFor('', (line) => lines.push(line));
    expect(destination.label).toBe('the console: no receiver is configured');
    expect(await destination.transport(report)).toEqual({ action: 'mark-sent' });
    expect(lines).toHaveLength(1);
    expect(fetched).not.toHaveBeenCalled();
    expect(destination.requestNote).toBe('Here no request is made at all.');
    expect(destination.delivers).toBe(false);
  });

  it('with an endpoint posts there, writes nothing to the console, and names the host', async () => {
    const fetched = vi.fn<(url: string) => Promise<Response>>(() => Promise.resolve(new Response('{"ok":true}', { status: 200 })));
    vi.stubGlobal('fetch', fetched);
    const lines: string[] = [];
    const destination = destinationFor('http://127.0.0.1:8787/v1/report', (line) => lines.push(line));
    expect(destination.label).toBe('127.0.0.1:8787');
    expect(await destination.transport(report)).toEqual({ action: 'mark-sent' });
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(fetched.mock.calls[0]?.[0]).toBe('http://127.0.0.1:8787/v1/report');
    expect(lines).toEqual([]);
    expect(destination.requestNote).toBe('Here a report is one request to 127.0.0.1:8787, and nothing else is sent with it.');
    expect(destination.delivers).toBe(true);
  });
});
