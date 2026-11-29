// The two transports and the rule that turns a reply into what the client does next.
// Expected actions come from the hand-written `client_action_for_status` table and from
// docs/TALLY-CONTRACT.md § 4; the receiver is the fixture-driven fake.
import { describe, it, expect, vi } from 'vitest';
import { actionForStatus, consoleTransport, httpTransport, type Report } from 'croft-pwa/tally';
import { createFakeReceiver } from './tally-fake-receiver';
import { loadFixtures, loadRegistries } from './tally-fixtures';

const fx = loadFixtures();
const registries = loadRegistries(fx);
const TODAY = '2026-11-29';
const ENDPOINT = 'https://tally.test/v1/report';

const report = (over: Partial<Report> = {}): Report => ({
  v: 2,
  app: 'example',
  period: TODAY,
  ticket: 'A'.repeat(22),
  counts: { page_home: 2 },
  ...over,
});

const setup = () => {
  const receiver = createFakeReceiver({ registries, today: () => TODAY });
  return { receiver, send: httpTransport({ endpoint: ENDPOINT, fetch: receiver.fetch }) };
};

describe('actionForStatus follows the contract table', () => {
  const table = fx.client_cases['client_action_for_status'] as [number | string, string][];
  const statuses = table.filter((row): row is [number, string] => typeof row[0] === 'number');
  it('has the rows the contract was accepted with', () => {
    expect(statuses.length).toBe(8);
  });
  it.each(statuses)('%i → %s', (status, action) => {
    expect(actionForStatus(status)).toBe(action);
  });
  it.each([301, 302, 401, 404, 405, 418, 201, 204])('%i is not a verdict of the receiver: keep and retry', (status) => {
    expect(actionForStatus(status)).toBe('keep-and-retry');
  });
});

describe('httpTransport posts exactly as the contract says', () => {
  it('sends one text/plain POST of the report, with no referrer, cookies or cache', async () => {
    const { receiver, send } = setup();
    await send(report());
    expect(receiver.requests).toHaveLength(1);
    const { url, init } = receiver.requests[0] ?? { url: '', init: {} };
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('content-type')).toBe('text/plain');
    expect(init.referrerPolicy).toBe('no-referrer');
    expect(init.credentials).toBe('omit');
    expect(init.cache).toBe('no-store');
    expect(JSON.parse(init.body as string)).toEqual(report());
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('an added report is marked sent, and the receiver holds its counts', async () => {
    const { receiver, send } = setup();
    expect(await send(report())).toEqual({ action: 'mark-sent' });
    expect(receiver.total('example', TODAY, 'page_home')).toBe(2);
  });

  it('a repeated ticket is marked sent and added once', async () => {
    const { receiver, send } = setup();
    await send(report());
    expect(await send(report())).toEqual({ action: 'mark-sent' });
    expect(receiver.total('example', TODAY, 'page_home')).toBe(2);
  });

  it('a report with dropped names is still never retried, and says which names were not added', async () => {
    const { send } = setup();
    expect(await send(report({ counts: { page_old: 1 } }))).toEqual({
      action: 'mark-sent',
      dropped: { undeclared: [], expired: ['page_old'] },
    });
    const mixed = await send(report({ ticket: 'B'.repeat(22), counts: { page_home: 1, page_new: 2 } }));
    expect(mixed).toEqual({ action: 'mark-sent', dropped: { undeclared: ['page_new'], expired: [] } });
  });

  it('a discarded report (the app\'s accept switch is off) is never retried and says so', async () => {
    const { receiver, send } = setup();
    receiver.faults.accept = false;
    expect(await send(report())).toEqual({ action: 'mark-sent', discarded: true });
    expect(receiver.total('example', TODAY, 'page_home')).toBe(0);
  });

  it('a request that is never answered is abandoned after the timeout and kept', async () => {
    const hang = ((_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('timed out', 'TimeoutError')));
      })) as typeof fetch;
    const send = httpTransport({ endpoint: ENDPOINT, fetch: hang, timeoutMs: 20 });
    expect(await send(report())).toEqual({ action: 'keep-and-retry', reason: 'no reply' });
  });

  it.each([
    [{ period: '2026-10-24' }, 'too_old'],
    [{ app: 'nosuchapp' }, 'unknown_app'],
    [{ ticket: 'short' }, 'ticket'],
    [{ counts: { page_home: 1001 } }, 'count_or_name'],
  ])('a refusal for good (%j) is dropped with the receiver\'s reason %s', async (over, reason) => {
    const { send } = setup();
    expect(await send(report(over))).toEqual({ action: 'drop-and-show', reason });
  });

  it('a wrong origin is refused for good', async () => {
    const receiver = createFakeReceiver({ registries, today: () => TODAY, origin: 'https://elsewhere.test' });
    const send = httpTransport({ endpoint: ENDPOINT, fetch: receiver.fetch });
    expect(await send(report())).toEqual({ action: 'drop-and-show', reason: 'origin' });
  });

  it.each([429, 500, 502, 503])('status %i keeps the report for a later try', async (status) => {
    const { receiver, send } = setup();
    receiver.faults.status = status;
    expect(await send(report())).toEqual({ action: 'keep-and-retry', reason: `status ${status}` });
  });

  it('no receiver, a lost request and a lost reply all keep the report', async () => {
    for (const fault of ['down', 'loseRequest', 'loseReply'] as const) {
      const { receiver, send } = setup();
      receiver.faults[fault] = true;
      expect(await send(report()), fault).toEqual({ action: 'keep-and-retry', reason: 'no reply' });
    }
  });

  it('a reply that is not the receiver\'s JSON is not a verdict, whatever its status', async () => {
    // A captive portal answers 200 or 403 with its own page. Neither may mark a report sent
    // or destroy it.
    const { receiver, send } = setup();
    receiver.faults.body = '<html>Sign in to the hotel Wi-Fi</html>';
    expect(await send(report())).toEqual({ action: 'keep-and-retry', reason: 'unreadable reply' });
    const refused = await send(report({ ticket: 'short' }));
    expect(refused).toEqual({ action: 'keep-and-retry', reason: 'unreadable reply' });
  });

  it('a JSON reply whose ok does not match its status is not a verdict', async () => {
    const { receiver, send } = setup();
    receiver.faults.body = '{"ok":false,"reason":"too_old"}';
    expect(await send(report())).toEqual({ action: 'keep-and-retry', reason: 'unreadable reply' });
    receiver.faults.body = '{"ok":true}';
    expect(await send(report({ ticket: 'short' }))).toEqual({ action: 'keep-and-retry', reason: 'unreadable reply' });
    receiver.faults.body = '[]';
    expect(await send(report())).toEqual({ action: 'keep-and-retry', reason: 'unreadable reply' });
    for (const body of ['null', '42', '"ok"']) {
      receiver.faults.body = body;
      expect(await send(report()), body).toEqual({ action: 'keep-and-retry', reason: 'unreadable reply' });
      expect(await send(report({ ticket: 'short' })), body).toEqual({ action: 'keep-and-retry', reason: 'unreadable reply' });
    }
    // A refusal must say ok:false AND give its reason; either alone is not the receiver's verdict.
    receiver.faults.body = '{"ok":false}';
    expect(await send(report({ ticket: 'short' }))).toEqual({ action: 'keep-and-retry', reason: 'unreadable reply' });
    receiver.faults.body = '{"ok":true,"reason":"ticket"}';
    expect(await send(report({ ticket: 'short' }))).toEqual({ action: 'keep-and-retry', reason: 'unreadable reply' });
    receiver.faults.body = '{"ok":false,"reason":7}';
    expect(await send(report({ ticket: 'short' }))).toEqual({ action: 'keep-and-retry', reason: 'unreadable reply' });
  });

  it('reads only names out of a dropped list, whatever else a reply puts there', async () => {
    const { receiver, send } = setup();
    receiver.faults.body = '{"ok":true,"added":0,"dropped":{"undeclared":["page_x",7,null,{"a":1}],"expired":"page_old"}}';
    expect(await send(report())).toEqual({ action: 'mark-sent', dropped: { undeclared: ['page_x'], expired: [] } });
  });
});

describe('consoleTransport sends nothing and says so', () => {
  it('writes one [tally] line with the exact report and acknowledges', async () => {
    const lines: unknown[][] = [];
    const send = consoleTransport((...args) => lines.push(args));
    expect(await send(report())).toEqual({ action: 'mark-sent' });
    expect(lines).toHaveLength(1);
    expect(String(lines[0]?.[0])).toContain('[tally]');
    expect(String(lines[0]?.[0])).toContain('nothing leaves this device');
    expect(lines[0]?.[1]).toEqual(report());
  });

  it('writes to the console when given no writer', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      await consoleTransport()(report());
      expect(info).toHaveBeenCalledTimes(1);
      expect(info.mock.calls[0]?.[0]).toContain('[tally]');
      expect(info.mock.calls[0]?.[1]).toEqual(report());
    } finally {
      info.mockRestore();
    }
  });
});
