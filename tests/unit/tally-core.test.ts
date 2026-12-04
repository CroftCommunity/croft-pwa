// createTally through the package export, against the fixture-driven fake receiver. These are
// the behaviours the roadmap names for the client: only the difference is sent; two tabs lose
// nothing and re-send nothing; a lost reply is retried and added once; a receiver that is down
// loses nothing; counts either side of UTC midnight go under their own day; sharing off sends
// nothing, then or later.
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  createTally,
  httpTransport,
  consoleTransport,
  randomTicket,
  webLock,
  TICKET_RE,
  type LockPort,
  type StoragePort,
  type Tally,
  type TallyRegistry,
  type Transport,
} from 'croft-pwa/tally';
import { createFakeReceiver, type FakeReceiver } from './tally-fake-receiver';
import { loadFixtures, loadRegistries } from './tally-fixtures';

const registries = loadRegistries(loadFixtures());
const registryOf = (app: string): TallyRegistry => {
  const found = registries[app];
  if (found === undefined) throw new Error(`the fixtures hold no registry for ${app}`);
  return found;
};
/**
 * These tests are about counting and sending. The once-a-day region counter would add a
 * name to every first report; it has its own tests (tally-kinds-core.test.ts).
 */
const withoutRegion = (registry: TallyRegistry): TallyRegistry => ({
  ...registry,
  metrics: Object.fromEntries(Object.entries(registry.metrics).filter(([, meta]) => meta.type !== 'region')),
});
const example = withoutRegion(registryOf('example'));
const ENDPOINT = 'https://tally.test/v1/report';
const MIN = 60_000;
const DAY = 86_400_000;
const NOON = Date.UTC(2026, 10, 29, 12);
const D = '2026-11-29';

interface MemoryStorage extends StoragePort {
  readonly data: Map<string, string>;
  failWrites: boolean;
  failReads: boolean;
  ignoreWrites: boolean;
  /** Return this text, once, for the next read of this key (a tab's stale view). */
  staleOnce: Map<string, string | null>;
}

function memoryStorage(): MemoryStorage {
  const data = new Map<string, string>();
  const storage: MemoryStorage = {
    data,
    failWrites: false,
    failReads: false,
    ignoreWrites: false,
    staleOnce: new Map(),
    getItem(key) {
      if (storage.failReads) throw new Error('storage is blocked');
      if (storage.staleOnce.has(key)) {
        const stale = storage.staleOnce.get(key) ?? null;
        storage.staleOnce.delete(key);
        return stale;
      }
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      if (storage.failWrites) throw new Error('quota exceeded');
      if (!storage.ignoreWrites) data.set(key, value);
    },
    removeItem(key) {
      data.delete(key);
    },
  };
  return storage;
}

/** One lock shared by every simulated tab, like the browser's. */
function sharedLock(): LockPort {
  const held = new Set<string>();
  return async (name, run) => {
    if (held.has(name)) return 'busy';
    held.add(name);
    try {
      return await run();
    } finally {
      held.delete(name);
    }
  };
}

interface World {
  clock: { now: number };
  sharing: { on: boolean };
  storage: MemoryStorage;
  receiver: FakeReceiver;
  lock: LockPort;
  logs: string[];
  tab(transport?: Transport): Tally;
}

function world(registry: TallyRegistry = example): World {
  const clock = { now: NOON };
  const sharing = { on: true };
  const storage = memoryStorage();
  const lock = sharedLock();
  const logs: string[] = [];
  const today = (): string => new Date(clock.now).toISOString().slice(0, 10);
  const receiver = createFakeReceiver({ registries, today });
  let n = 0;
  const tab = (transport: Transport = httpTransport({ endpoint: ENDPOINT, fetch: receiver.fetch })): Tally =>
    createTally({
      registry,
      storage,
      transport,
      sharing: () => sharing.on,
      now: () => clock.now,
      lock,
      page: () => '/test',
      makeTicket: () => `T${String((n += 1)).padStart(21, '0')}`,
      log: {
        debug: (line) => logs.push(`debug ${line}`),
        info: (line) => logs.push(`info ${line}`),
        warn: (line) => logs.push(`warn ${line}`),
      },
    });
  return { clock, sharing, storage, receiver, lock, logs, tab };
}

const bodies = (receiver: FakeReceiver): { period: string; ticket: string; counts: Record<string, number> }[] =>
  receiver.requests.map((r) => JSON.parse(r.init.body as string) as { period: string; ticket: string; counts: Record<string, number> });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('importing the package does no work', () => {
  it('touches no storage, clock or document at import', async () => {
    vi.resetModules();
    const boom = (what: string) => () => {
      throw new Error(`${what} touched at import`);
    };
    for (const name of ['localStorage', 'sessionStorage', 'document']) {
      Object.defineProperty(globalThis, name, { configurable: true, get: boom(name) });
    }
    vi.spyOn(Date, 'now').mockImplementation(boom('Date.now'));
    try {
      const m = await import('croft-pwa/tally');
      expect(typeof m.createTally).toBe('function');
    } finally {
      for (const name of ['localStorage', 'sessionStorage', 'document']) {
        Reflect.deleteProperty(globalThis, name);
      }
    }
  });
});

describe('only the difference is sent', () => {
  it('record, flush, record, flush: the second report carries what was counted since', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    t.record('page_home');
    t.record('page_recipe');
    await t.flush();
    w.clock.now += 5 * MIN;
    t.record('page_home');
    await t.flush();
    expect(bodies(w.receiver).map((b) => b.counts)).toEqual([{ page_home: 2, page_recipe: 1 }, { page_home: 1 }]);
    expect(w.receiver.total('example', D, 'page_home')).toBe(3);
    expect(w.receiver.total('example', D, 'page_recipe')).toBe(1);
    expect(new Set(bodies(w.receiver).map((b) => b.ticket)).size).toBe(2);
  });

  it('nothing counted means nothing posted', async () => {
    const w = world();
    await w.tab().flush();
    expect(w.receiver.requests).toHaveLength(0);
  });

  it('every report is exactly {v, app, period, ticket, counts}', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    await t.flush();
    const sent = JSON.parse(w.receiver.requests[0]?.init.body as string) as Record<string, unknown>;
    expect(Object.keys(sent).sort()).toEqual(['app', 'counts', 'period', 'ticket', 'v']);
    expect(sent).toMatchObject({ v: 2, app: 'example', period: D, counts: { page_home: 1 } });
  });

  it('makes a fresh random ticket for each report when none is supplied', async () => {
    const w = world();
    const t = createTally({
      registry: example,
      storage: w.storage,
      transport: httpTransport({ endpoint: ENDPOINT, fetch: w.receiver.fetch }),
      sharing: () => true,
      now: () => w.clock.now,
      lock: w.lock,
    });
    t.record('page_home');
    await t.flush();
    w.clock.now += 5 * MIN;
    t.record('page_home');
    await t.flush();
    const [a, b] = bodies(w.receiver).map((x) => x.ticket);
    expect(a).toMatch(TICKET_RE);
    expect(b).toMatch(TICKET_RE);
    expect(a).not.toBe(b);
  });
});

describe('two tabs on one device', () => {
  it('recording and flushing in turn lose nothing and re-send nothing', async () => {
    const w = world();
    const a = w.tab();
    const b = w.tab();
    a.record('page_home');
    b.record('page_home');
    await a.flush();
    b.record('page_recipe');
    a.record('page_home');
    w.clock.now += 5 * MIN;
    await b.flush();
    w.clock.now += 5 * MIN;
    await a.flush();
    expect(w.receiver.total('example', D, 'page_home')).toBe(3);
    expect(w.receiver.total('example', D, 'page_recipe')).toBe(1);
    expect(bodies(w.receiver).map((x) => x.counts)).toEqual([{ page_home: 2 }, { page_recipe: 1, page_home: 1 }]);
  });

  it('flushing at the same moment: one sends, the other stands aside', async () => {
    const w = world();
    const a = w.tab();
    const b = w.tab();
    a.record('page_home');
    a.record('page_home');
    const [ra, rb] = await Promise.all([a.flush(), b.flush()]);
    expect([ra, rb].sort()).toEqual(['busy', 'done']);
    expect(w.receiver.requests).toHaveLength(1);
    expect(w.receiver.total('example', D, 'page_home')).toBe(2);
  });

  it('a count recorded in one tab while the other has a report in flight is not lost and not doubled', async () => {
    const w = world();
    const a = w.tab();
    const b = w.tab();
    a.record('page_home');
    w.receiver.faults.loseReply = true;
    await a.flush(); // added by the receiver; the reply never came
    b.record('page_home');
    w.receiver.faults.loseReply = false;
    await b.flush(); // retries the same report
    w.clock.now += 5 * MIN;
    await a.flush();
    expect(w.receiver.total('example', D, 'page_home')).toBe(2);
    const sent = bodies(w.receiver);
    expect(sent[0]?.ticket).toBe(sent[1]?.ticket);
    expect(sent[1]?.counts).toEqual({ page_home: 1 });
    expect(sent[2]?.counts).toEqual({ page_home: 1 });
  });

  it('a tab acting on a stale view of the counts cannot disturb a report in flight', async () => {
    const w = world();
    const a = w.tab();
    const b = w.tab();
    a.record('page_home');
    a.record('page_home');
    const staleCounts = w.storage.data.get('tally:example:counts') ?? null;
    a.record('page_home');
    w.receiver.faults.loseReply = true;
    await a.flush(); // 3 are in flight, and were added
    w.storage.staleOnce.set('tally:example:counts', staleCounts);
    b.record('page_home'); // writes 2 + 1 = 3 over the real 3: one increment is lost
    w.receiver.faults.loseReply = false;
    await a.flush();
    w.clock.now += 5 * MIN;
    await a.flush();
    // The admitted loss is an under-count, never a second copy of the flight.
    expect(w.receiver.total('example', D, 'page_home')).toBe(3);
    expect(new Set(bodies(w.receiver).map((x) => x.ticket)).size).toBe(1);
  });
});

describe('when the network or the receiver fails', () => {
  it('a lost reply is retried with the same ticket and body, and added once', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    w.receiver.faults.loseReply = true;
    await t.flush();
    expect(t.view().last).toMatchObject({ outcome: 'waiting', reason: 'no reply' });
    w.receiver.faults.loseReply = false;
    await t.flush();
    const [first, second] = w.receiver.requests.map((r) => r.init.body);
    expect(second).toBe(first);
    expect(w.receiver.total('example', D, 'page_home')).toBe(1);
    expect(t.view().last).toMatchObject({ outcome: 'sent' });
  });

  it('with the receiver down, counts stay and go up when it returns', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    w.receiver.faults.down = true;
    await t.flush();
    t.record('page_home');
    await t.flush();
    expect(w.receiver.total('example', D, 'page_home')).toBe(0);
    w.receiver.faults.down = false;
    await t.flush(); // the first report, exactly as first made
    expect(w.receiver.total('example', D, 'page_home')).toBe(1);
    w.clock.now += 5 * MIN; // today's next report waits five minutes after a confirmed send
    await t.flush(); // then what was counted since
    expect(w.receiver.total('example', D, 'page_home')).toBe(2);
  });

  it('asks a failing receiver once per flush, however many days are waiting, oldest first', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    w.clock.now += DAY;
    t.record('page_home');
    w.clock.now += DAY;
    t.record('page_home');
    w.receiver.faults.status = 503;
    await t.flush();
    expect(bodies(w.receiver).map((b) => b.period)).toEqual(['2026-11-29']);
    w.receiver.faults.status = null;
    await t.flush();
    expect(bodies(w.receiver).map((b) => b.period)).toEqual(['2026-11-29', '2026-11-29', '2026-11-30', '2026-12-01']);
  });

  it('a refusal for good is not retried, and the page can say how many and why', async () => {
    const w = world();
    const elsewhere = createFakeReceiver({ registries, today: () => D, origin: 'https://elsewhere.test' });
    const t = w.tab(httpTransport({ endpoint: ENDPOINT, fetch: elsewhere.fetch }));
    t.record('page_home');
    t.record('page_home');
    await t.flush();
    await t.flush();
    expect(elsewhere.requests).toHaveLength(1);
    const today = t.view().periods.find((p) => p.period === D);
    expect(today).toEqual({ period: D, waiting: {}, inFlight: {}, refused: { page_home: 2 }, why: { origin: 2 }, sent: {}, local: {} });
    expect(t.view().last).toMatchObject({ outcome: 'refused', reason: 'origin' });
    expect(w.logs.some((l) => l.startsWith('warn') && l.includes('origin'))).toBe(true);
  });

  it('names the receiver dropped are shown as not added; the rest as sent', async () => {
    // page_old is declared and expired on the receiver's side only.
    const lenient: TallyRegistry = {
      ...example,
      metrics: { ...example.metrics, page_old: { type: 'page', expires: '2027-12-31' } },
    };
    const w = world(lenient);
    const t = w.tab();
    t.record('page_old');
    t.record('page_home');
    await t.flush();
    expect(t.view().periods[0]).toMatchObject({ sent: { page_home: 1 }, refused: { page_old: 1 }, why: { expired: 1 } });
    await t.flush();
    expect(w.receiver.requests).toHaveLength(1);
  });

  it('a transport that throws is treated as no answer', async () => {
    const w = world();
    const t = w.tab(() => Promise.reject(new Error('boom')));
    t.record('page_home');
    expect(await t.flush()).toBe('done');
    expect(t.view().periods[0]?.inFlight).toEqual({ page_home: 1 });
    expect(t.view().last).toEqual({ at: NOON, period: D, outcome: 'waiting', reason: 'transport error' });
  });

  it('one flush at a time in a tab; a second call while one runs stands aside, and the next proceeds', async () => {
    const w = world();
    const releases: (() => void)[] = [];
    const slow: Transport = () =>
      new Promise((resolve) => {
        releases.push(() => resolve({ action: 'keep-and-retry', reason: 'no reply' }));
      });
    const t = w.tab(slow);
    t.record('page_home');
    const first = t.flush();
    await vi.waitFor(() => expect(releases).toHaveLength(1));
    expect(await t.flush()).toBe('busy');
    releases[0]?.();
    expect(await first).toBe('done');
    const again = t.flush();
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases[1]?.();
    expect(await again).toBe('done');
  });
});

describe('time', () => {
  it('a count at 23:59:59 UTC and one at 00:00:00 are sent under two days', async () => {
    const w = world();
    const t = w.tab();
    w.clock.now = Date.UTC(2026, 10, 29, 23, 59, 59, 999);
    t.record('page_home');
    w.clock.now = Date.UTC(2026, 10, 30, 0, 0, 0, 0);
    t.record('page_home');
    t.record('page_home');
    await t.flush();
    expect(bodies(w.receiver).map((b) => [b.period, b.counts])).toEqual([
      ['2026-11-29', { page_home: 1 }],
      ['2026-11-30', { page_home: 2 }],
    ]);
  });

  it('holds today for five minutes after a confirmed send, but not an older day, and flushNow skips the wait', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    await t.flush();
    t.record('page_home');
    w.clock.now += 5 * MIN - 1;
    await t.flush();
    expect(w.receiver.requests).toHaveLength(1);
    await t.flushNow();
    expect(w.receiver.requests).toHaveLength(2);
    t.record('page_home');
    w.clock.now += 1;
    await t.flush();
    expect(w.receiver.requests).toHaveLength(2);
    w.clock.now += 5 * MIN;
    await t.flush();
    expect(w.receiver.requests).toHaveLength(3);
    // An older day is never held.
    t.record('page_home');
    w.clock.now = Date.UTC(2026, 10, 30, 0, 0, 1);
    t.record('page_home');
    await t.flush();
    expect(bodies(w.receiver).slice(3).map((b) => b.period)).toEqual(['2026-11-29', '2026-11-30']);
  });

  it('counts under the week or month when that is the app\'s grain', async () => {
    for (const [app, period] of [['exweek', '2026-W48'], ['exmonth', '2026-11']] as const) {
      const w = world(withoutRegion(registryOf(app)));
      const t = w.tab();
      t.record('page_home');
      await t.flush();
      expect(bodies(w.receiver)[0]?.period, app).toBe(period);
      expect(w.receiver.total(app, period, 'page_home'), app).toBe(1);
    }
  });

  it('drops a period past the look-back unsent and says how many', async () => {
    const w = world();
    const t = w.tab();
    w.receiver.faults.down = true;
    t.record('page_home');
    t.record('page_home');
    await t.flush();
    w.clock.now += 35 * DAY;
    await t.flush();
    expect(t.view().lost, '35 days').toBe(0);
    w.clock.now += DAY;
    await t.flush();
    expect(t.view().lost, '36 days').toBe(2);
    expect(t.view().periods).toEqual([]);
  });

  it('a flush with nothing old to remove does not rewrite the counts', async () => {
    // Every write of the counts is a chance to overwrite another tab's; none is made idly.
    const w = world();
    const t = w.tab();
    t.record('page_home');
    await t.flushNow();
    const write = vi.spyOn(w.storage, 'setItem');
    await t.flush();
    expect(write.mock.calls.filter(([key]) => key === 'tally:example:counts')).toEqual([]);
  });

  it('removes a period past the look-back that was sent in full, and counts nothing as lost', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    await t.flushNow();
    expect(t.view().periods).toHaveLength(1);
    w.clock.now += 36 * DAY;
    await t.flush();
    expect(t.view().periods).toEqual([]);
    expect(t.view().lost).toBe(0);
    expect(w.logs.filter((line) => line.includes('dropped'))).toEqual([]);
  });

  it('counts withdrawn by sharing going off are not "dropped unsent" when their period ages out', async () => {
    // They were not lost: the visitor's sharing was off, so they were never going to be sent.
    const w = world();
    const t = w.tab();
    w.receiver.faults.down = true;
    t.record('page_home');
    t.record('page_home');
    await t.flush();
    w.sharing.on = false;
    w.clock.now += 36 * DAY;
    await t.flush();
    expect(t.view().lost).toBe(0);
    expect(t.view().periods).toEqual([]);
  });

  it('holds a day that is still in the future (a clock that was set back) instead of having it refused', async () => {
    const w = world();
    const t = w.tab();
    w.clock.now = NOON + 3 * DAY;
    t.record('page_home');
    w.clock.now = NOON; // the clock is corrected backwards
    await t.flush();
    expect(w.receiver.requests).toHaveLength(0);
    w.clock.now = NOON + 2 * DAY; // that day is now "tomorrow": allowed
    await t.flush();
    expect(w.receiver.total('example', '2026-12-02', 'page_home')).toBe(1);
  });
});

describe('sharing', () => {
  it('off: counts locally, posts nothing, and never sends those counts after it is turned on', async () => {
    const w = world();
    const t = w.tab();
    w.sharing.on = false;
    t.record('page_home');
    t.record('page_home');
    await t.flush();
    await t.flushNow();
    expect(w.receiver.requests).toHaveLength(0);
    expect(t.view().periods[0]?.local).toEqual({ page_home: 2 });
    expect(t.view().periods[0]?.waiting).toEqual({});
    w.sharing.on = true;
    t.record('page_recipe');
    await t.flush();
    expect(bodies(w.receiver).map((b) => b.counts)).toEqual([{ page_recipe: 1 }]);
  });

  it('turning it off marks what was waiting and in flight as never to be sent', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    w.receiver.faults.down = true;
    await t.flush(); // a report is in flight, unanswered
    t.record('page_home');
    w.sharing.on = false;
    t.stopSharing();
    w.receiver.faults.down = false;
    w.sharing.on = true;
    await t.flush();
    expect(w.receiver.requests).toHaveLength(0);
    expect(t.view().periods).toEqual([{ period: D, local: { page_home: 2 }, waiting: {}, inFlight: {}, sent: {}, refused: {}, why: {} }]);
  });
});

describe('what may be recorded', () => {
  it('ignores a name that is not declared, is expired, or is not a page or feature', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_nope');
    t.record('page_old'); // expired 2026-06-30
    t.record('time_fcp'); // a timing: increment 1.4
    t.record('active_day');
    await t.flush();
    expect(w.receiver.requests).toHaveLength(0);
    expect(t.view().periods).toEqual([]);
    expect(w.logs.filter((l) => l.startsWith('debug') && l.includes('not recorded')).length).toBe(4);
  });

  it('a registry written as const lets the compiler refuse an undeclared name or a timing', () => {
    const w = world();
    const t = createTally({
      registry: {
        v: 1,
        app: 'example',
        origins: ['https://example.test'],
        grain: 'day',
        metrics: {
          page_home: { type: 'page', expires: '2027-12-31' },
          feature_theme: { type: 'feature', expires: '2027-12-31' },
          time_fcp: { type: 'timing', expires: '2027-12-31' },
        },
      },
      storage: w.storage,
      transport: consoleTransport(() => undefined),
      sharing: () => true,
      now: () => w.clock.now,
      lock: w.lock,
    });
    t.record('page_home');
    t.record('feature_theme');
    // @ts-expect-error a timing is not recordable by name
    t.record('time_fcp');
    // @ts-expect-error not declared
    t.record('page_nope');
    expect(t.view().periods[0]?.waiting).toEqual({ page_home: 1, feature_theme: 1 });
  });

  it('records a name on its expiry day and not the day after', () => {
    const w = world();
    const t = w.tab();
    w.clock.now = Date.UTC(2026, 5, 30, 23);
    t.record('page_old');
    w.clock.now = Date.UTC(2026, 6, 1, 0);
    t.record('page_old');
    expect(t.view().periods.map((p) => [p.period, p.waiting])).toEqual([['2026-06-30', { page_old: 1 }]]);
  });
});

describe('when storage does not work', () => {
  it('never throws into the page, still shows counts for this page, and sends nothing', async () => {
    for (const mode of ['failWrites', 'failReads'] as const) {
      const w = world();
      w.storage[mode] = true;
      const t = w.tab();
      expect(() => t.record('page_home'), mode).not.toThrow();
      t.record('page_home');
      expect(t.view().storage, mode).toBe('unavailable');
      expect(t.view().periods[0]?.waiting, mode).toEqual({ page_home: 2 });
      expect(t.view().next, mode).toEqual([]);
      expect(await t.flush(), mode).toBe('idle');
      expect(w.receiver.requests, mode).toHaveLength(0);
    }
  });

  it('a store that already holds counts but stops taking writes is not re-sent on every page load', async () => {
    const w = world();
    w.tab().record('page_home');
    w.storage.failWrites = true;
    for (let load = 0; load < 3; load += 1) await w.tab().flush();
    expect(w.receiver.requests).toHaveLength(0);
  });

  it('a store that silently ignores writes is caught by reading the report back before posting', async () => {
    const w = world();
    w.tab().record('page_home');
    w.clock.now += DAY;
    w.tab().record('page_home'); // two days are waiting
    w.storage.ignoreWrites = true;
    for (let load = 0; load < 3; load += 1) expect(await w.tab().flush()).toBe('done');
    expect(w.receiver.requests).toHaveLength(0);
    // One warning per flush: the round stops at the first report that could not be stored.
    expect(w.logs).toEqual(Array.from({ length: 3 }, () => 'warn not sending: the report could not be stored first'));
  });

  it('the same holds when earlier reports were stored and sent', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    await t.flush();
    t.record('page_home');
    w.clock.now += 5 * MIN;
    w.storage.ignoreWrites = true;
    expect(await t.flush()).toBe('done');
    expect(w.receiver.requests).toHaveLength(1);
  });

  it('shows a period the send record knows even if the counts were cleared from under it', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    await t.flush();
    w.storage.data.delete('tally:example:counts');
    expect(t.view().periods).toEqual([{ period: D, sent: { page_home: 1 }, waiting: {}, inFlight: {}, refused: {}, why: {}, local: {} }]);
  });

  it('a transport that refuses without a reason is logged and shown as refused', async () => {
    const w = world();
    const t = w.tab(() => Promise.resolve({ action: 'drop-and-show' }));
    t.record('page_home');
    await t.flush();
    expect(w.logs).toEqual(['warn report for 2026-11-29 refused: refused']);
    expect(t.view().periods[0]?.why).toEqual({ refused: 1 });
  });
});

describe('the view a page may show', () => {
  it('shows the exact next report, then nothing waiting once sent', async () => {
    const w = world();
    const t = w.tab(consoleTransport(() => undefined));
    t.record('page_home');
    const before = t.view();
    expect(before).toMatchObject({ app: 'example', today: D, sharing: true, storage: 'ok', lost: 0, last: null });
    expect(before.next).toEqual([{ v: 2, app: 'example', period: D, ticket: null, counts: { page_home: 1 } }]);
    expect(before.events).toEqual([{ name: 'page_home', at: NOON, page: '/test' }]);
    await t.flush();
    const after = t.view();
    expect(after.next).toEqual([]);
    expect(after.periods).toEqual([{ period: D, sent: { page_home: 1 }, waiting: {}, inFlight: {}, refused: {}, why: {}, local: {} }]);
    expect(after.last).toEqual({ at: NOON, period: D, outcome: 'sent' });
  });

  it('shows a report in flight with the ticket it will be retried under', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    w.receiver.faults.down = true;
    await t.flush();
    const next = t.view().next;
    expect(next).toHaveLength(1);
    expect(next[0]?.ticket).toMatch(TICKET_RE);
    expect(next[0]?.counts).toEqual({ page_home: 1 });
  });

  it('lists periods once each, oldest first, and the next reports even inside the five minutes', async () => {
    const w = world();
    const t = w.tab();
    w.clock.now = NOON + DAY;
    t.record('page_home');
    w.clock.now = NOON - DAY;
    t.record('page_home');
    w.clock.now = NOON;
    t.record('page_home');
    w.clock.now = NOON + DAY;
    await t.flush();
    expect(t.view().periods.map((p) => p.period)).toEqual(['2026-11-28', '2026-11-29', '2026-11-30']);
    t.record('page_recipe');
    expect(t.view().next).toEqual([{ v: 2, app: 'example', period: '2026-11-30', ticket: null, counts: { page_recipe: 1 } }]);
  });

  it('does not offer as next a day that has not started', () => {
    const w = world();
    const t = w.tab();
    w.clock.now = NOON + 3 * DAY;
    t.record('page_home');
    w.clock.now = NOON;
    expect(t.view().next).toEqual([]);
  });


  it('with sharing off there is nothing next', () => {
    const w = world();
    w.sharing.on = false;
    const t = w.tab();
    t.record('page_home');
    expect(t.view().next).toEqual([]);
    expect(t.view().sharing).toBe(false);
  });
});

describe('what is stored and logged', () => {
  it('uses exactly two keys, named for the app', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    await t.flush();
    expect([...w.storage.data.keys()].sort()).toEqual(['tally:example:counts', 'tally:example:sends']);
  });

  it('takes the send lock under the app\'s name', async () => {
    const names: string[] = [];
    const w = world();
    const t = createTally({
      registry: example,
      storage: w.storage,
      transport: consoleTransport(() => undefined),
      sharing: () => true,
      now: () => w.clock.now,
      lock: (name, run) => {
        names.push(name);
        return run();
      },
    });
    t.record('page_home');
    await t.flush();
    expect(names).toEqual(['tally:example']);
  });

  it('where the browser has no lock, a tab still runs one flush at a time', async () => {
    const w = world();
    const releases: (() => void)[] = [];
    const t = createTally({
      registry: example,
      storage: w.storage,
      transport: () => new Promise((resolve) => releases.push(() => resolve({ action: 'mark-sent' }))),
      sharing: () => true,
      now: () => w.clock.now,
      lock: (_name, run) => run(),
    });
    t.record('page_home');
    const first = t.flush();
    await vi.waitFor(() => expect(releases).toHaveLength(1));
    expect(await t.flush()).toBe('busy');
    expect(releases).toHaveLength(1);
    releases[0]?.();
    expect(await first).toBe('done');
    expect(await t.flush()).toBe('done');
  });

  it('a lock that fails does not throw into the page: the flush is abandoned and says so', async () => {
    const w = world();
    const t = createTally({
      registry: example,
      storage: w.storage,
      transport: consoleTransport(() => undefined),
      sharing: () => true,
      now: () => w.clock.now,
      lock: () => Promise.reject(new Error('locks unavailable')),
      log: { debug: () => undefined, info: () => undefined, warn: (line) => w.logs.push(`warn ${line}`) },
    });
    t.record('page_home');
    expect(await t.flush()).toBe('idle');
    expect(w.logs).toEqual(['warn flush failed']);
    expect(await t.flush()).toBe('idle'); // and the tab is not left "busy"
  });

  it('a page label that throws does not throw into the page', () => {
    const w = world();
    const t = createTally({
      registry: example,
      storage: w.storage,
      transport: consoleTransport(() => undefined),
      sharing: () => true,
      now: () => w.clock.now,
      lock: w.lock,
      page: () => {
        throw new Error('no location');
      },
      log: { debug: () => undefined, info: () => undefined, warn: (line) => w.logs.push(`warn ${line}`) },
    });
    expect(() => t.record('page_home')).not.toThrow();
    expect(w.logs).toEqual(['warn record failed']);
  });

  it('logs a send at debug, a refusal as a warning, and a dropped period at info; nothing else', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    w.receiver.faults.down = true;
    await t.flush();
    w.receiver.faults.down = false;
    await t.flush();
    expect(w.logs).toEqual([
      'debug report for 2026-11-29: keep-and-retry (no reply)',
      'debug report for 2026-11-29: mark-sent',
    ]);
    w.logs.length = 0;
    t.record('page_home');
    t.record('page_home');
    w.receiver.faults.down = true;
    await t.flushNow();
    w.clock.now += 36 * DAY;
    await t.flush();
    expect(w.logs).toEqual([
      'debug report for 2026-11-29: keep-and-retry (no reply)',
      'info dropped 2 counts unsent: their period is more than 35 days old',
    ]);
  });

  it('a name that breaks the contract\'s grammar is caught before anything is posted', async () => {
    const odd: TallyRegistry = { ...example, metrics: { ...example.metrics, Page_Bad: { type: 'page', expires: '2027-12-31' } } };
    const w = world(odd);
    const t = w.tab();
    t.record('Page_Bad');
    await t.flush();
    expect(w.receiver.requests).toHaveLength(0);
    expect(t.view().periods[0]?.why).toEqual({ count_or_name: 1 });
    expect(w.logs).toEqual(['warn report for 2026-11-29 refused: count_or_name']);
  });

  it('with no logger given, writes [tally] lines to the console at the matching level', async () => {
    const spies = {
      debug: vi.spyOn(console, 'debug').mockImplementation(() => undefined),
      info: vi.spyOn(console, 'info').mockImplementation(() => undefined),
      warn: vi.spyOn(console, 'warn').mockImplementation(() => undefined),
    };
    const w = world();
    const elsewhere = createFakeReceiver({ registries, today: () => D, origin: 'https://elsewhere.test' });
    const t = createTally({
      registry: example,
      storage: w.storage,
      transport: httpTransport({ endpoint: ENDPOINT, fetch: elsewhere.fetch }),
      sharing: () => true,
      now: () => w.clock.now,
      lock: w.lock,
    });
    t.record('page_nope');
    expect(spies.debug.mock.calls).toEqual([['[tally] not recorded: page_nope is not a declared, unexpired page or feature', '']]);
    t.record('page_home');
    await t.flush();
    expect(spies.warn.mock.calls).toEqual([['[tally] report for 2026-11-29 refused: origin', { page_home: 1 }]]);
    t.record('page_home');
    elsewhere.faults.down = true;
    await t.flushNow();
    w.clock.now += 36 * DAY;
    await t.flush();
    expect(spies.info.mock.calls).toEqual([['[tally] dropped 1 counts unsent: their period is more than 35 days old', '']]);
    // A second drop reports only what was dropped this time, not the running total.
    t.record('page_home');
    t.record('page_home');
    t.record('page_home');
    await t.flushNow();
    w.clock.now += 36 * DAY;
    await t.flush();
    expect(spies.info.mock.calls[1]).toEqual(['[tally] dropped 3 counts unsent: their period is more than 35 days old', '']);
    expect(t.view().lost).toBe(4);
    // A warning with no detail prints an empty second argument, nothing else.
    spies.warn.mockClear();
    t.record('page_home');
    w.storage.ignoreWrites = true;
    await t.flushNow();
    expect(spies.warn.mock.calls).toEqual([['[tally] not sending: the report could not be stored first', '']]);
  });

  it('with no clock or page label given, uses the real clock and an empty label', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(NOON);
      const w = world();
      const t = createTally({ registry: example, storage: w.storage, transport: consoleTransport(() => undefined), sharing: () => true, lock: w.lock });
      t.record('page_home');
      expect(t.view().events).toEqual([{ name: 'page_home', at: NOON, page: '' }]);
      expect(t.view().today).toBe(D);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the default ticket and lock', () => {
  const fill = (pattern: number[]) => <T extends ArrayBufferView>(array: T): T => {
    const bytes = array as unknown as Uint8Array;
    bytes.forEach((_, i) => (bytes[i] = pattern[i % pattern.length] ?? 0));
    return array;
  };

  it('turns sixteen bytes into 22 URL-safe characters, with no +, / or padding', () => {
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(fill([0xff]));
    expect(randomTicket()).toBe(`${'_'.repeat(21)}w`);
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(fill([0xfb, 0xef, 0xbe]));
    expect(randomTicket()).toBe(`${'-'.repeat(21)}w`);
    vi.restoreAllMocks();
    expect(randomTicket()).toMatch(TICKET_RE);
    expect(randomTicket()).not.toBe(randomTicket());
  });

  it('webLock asks for the lock only if free, runs when granted, and answers busy when not', async () => {
    const calls: unknown[][] = [];
    let grant: object | null = {};
    vi.stubGlobal('navigator', {
      locks: {
        request: (name: string, options: object, callback: (lock: object | null) => unknown) => {
          calls.push([name, options]);
          return Promise.resolve(callback(grant));
        },
      },
    });
    expect(await webLock('tally:x', () => Promise.resolve('ran'))).toBe('ran');
    grant = null;
    let ran = false;
    expect(await webLock('tally:x', () => Promise.resolve((ran = true)))).toBe('busy');
    expect(ran).toBe(false);
    expect(calls).toEqual([['tally:x', { ifAvailable: true }], ['tally:x', { ifAvailable: true }]]);
  });

  it('webLock just runs where the browser has no locks, or no navigator at all', async () => {
    vi.stubGlobal('navigator', {});
    expect(await webLock('tally:x', () => Promise.resolve('ran'))).toBe('ran');
    vi.stubGlobal('navigator', undefined);
    expect(await webLock('tally:x', () => Promise.resolve('ran'))).toBe('ran');
  });
});

describe('start', () => {
  it('does not skip the five-minute wait', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    await t.flush();
    t.record('page_home');
    const listeners: (() => void)[] = [];
    const doc = { visibilityState: 'visible', addEventListener: (_type: string, fn: () => void) => listeners.push(fn) };
    expect(await t.start(doc)).toBe('done');
    listeners.forEach((fn) => fn());
    await new Promise((r) => setTimeout(r, 5));
    expect(w.receiver.requests).toHaveLength(1);
  });

  it('flushes at once and on each return to view, never as the page is hidden', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    const listeners: (() => void)[] = [];
    const doc = {
      visibilityState: 'visible',
      addEventListener: (type: string, fn: () => void) => {
        if (type === 'visibilitychange') listeners.push(fn);
      },
    };
    // start resolves with the first flush, so a page can redraw once it has run. The five
    // minutes below run from that confirmed send.
    expect(await t.start(doc)).toBe('done');
    expect(t.view().last?.outcome).toBe('sent');
    expect(w.receiver.requests).toHaveLength(1);
    t.record('page_home');
    w.clock.now += 5 * MIN;
    doc.visibilityState = 'hidden';
    listeners.forEach((fn) => fn());
    await new Promise((r) => setTimeout(r, 5));
    expect(w.receiver.requests).toHaveLength(1);
    doc.visibilityState = 'visible';
    listeners.forEach((fn) => fn());
    await vi.waitFor(() => expect(w.receiver.requests).toHaveLength(2));
    expect(listeners).toHaveLength(1);
  });
});

describe('seeded interleaving: two tabs, a lossy network, and time passing', () => {
  // A small deterministic generator, so a failing seed can be replayed.
  const rng = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const settleMicrotasks = async (): Promise<void> => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  };

  it.each(Array.from({ length: 50 }, (_, i) => i + 1))('seed %i: the receiver never holds more than was counted, and ends with exactly it', async (seed) => {
    const random = rng(seed);
    const w = world();
    // Requests wait here until a step delivers them, so replies arrive late and out of step.
    const pending: (() => void)[] = [];
    let healed = false;
    const heldFetch = ((url: string, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        pending.push(() => {
          const roll = healed ? 1 : random();
          w.receiver.faults.loseRequest = roll < 0.15;
          w.receiver.faults.loseReply = roll >= 0.15 && roll < 0.3;
          w.receiver.faults.status = roll >= 0.3 && roll < 0.4 ? 503 : null;
          w.receiver.fetch(url, init).then(resolve, reject);
        });
      })) as typeof fetch;
    const tabs = [0, 1].map(() => w.tab(httpTransport({ endpoint: ENDPOINT, fetch: heldFetch })));
    const counted = new Map<string, number>();
    const names = ['page_home', 'page_recipe', 'feature_theme'] as const;
    const today = (): string => new Date(w.clock.now).toISOString().slice(0, 10);
    const overCounted = (): string[] =>
      [...w.receiver.totals].filter(([key, n]) => n > (counted.get(key) ?? 0)).map(([key]) => key);

    for (let step = 0; step < 200; step += 1) {
      const roll = random();
      const tab = tabs[Math.floor(random() * 2)] as Tally;
      if (roll < 0.45) {
        const name = names[Math.floor(random() * names.length)] as (typeof names)[number];
        tab.record(name);
        const key = `example|${today()}|${name}`;
        counted.set(key, (counted.get(key) ?? 0) + 1);
      } else if (roll < 0.7) {
        void tab.flush();
      } else if (roll < 0.9) {
        pending.shift()?.();
      } else {
        w.clock.now += random() < 0.2 ? 9 * 60 * MIN : 6 * MIN;
      }
      await settleMicrotasks();
      expect(overCounted(), `step ${step}`).toEqual([]);
    }

    // The network heals. Everything outstanding is delivered and both tabs keep flushing.
    healed = true;
    for (let round = 0; round < 40; round += 1) {
      while (pending.length > 0) {
        pending.shift()?.();
        await settleMicrotasks();
      }
      w.clock.now += 6 * MIN;
      void (tabs[round % 2] as Tally).flushNow();
      await settleMicrotasks();
    }
    expect(pending).toHaveLength(0);
    expect(overCounted()).toEqual([]);
    expect(Object.fromEntries(w.receiver.totals)).toEqual(Object.fromEntries(counted));
  });
});

/** A transport that waits to be told what the receiver answered. */
function heldTransport(): { transport: Transport; posted: Promise<void>; answer(outcome: Awaited<ReturnType<Transport>>): void } {
  let entered: () => void = () => undefined;
  let release: (outcome: Awaited<ReturnType<Transport>>) => void = () => undefined;
  const posted = new Promise<void>((resolve) => (entered = resolve));
  const answered = new Promise<Awaited<ReturnType<Transport>>>((resolve) => (release = resolve));
  return {
    transport: () => {
      entered();
      return answered;
    },
    posted,
    answer: release,
  };
}

const COUNTS_KEY = 'tally:example:counts';
const SENDS_KEY = 'tally:example:sends';

describe('sharing that is off, for whatever reason, withdraws what was waiting', () => {
  // Nobody has to call stopSharing: the privacy signal can appear, or another tab can choose
  // off, without this page's switch being pressed (plan 2026-12-04, Pass 2 finding 3).
  it('a view withdraws: what was waiting is shown as not shared, and is not sent when sharing returns', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    w.sharing.on = false;
    const view = t.view();
    expect(view.next).toEqual([]);
    expect(view.periods).toEqual([expect.objectContaining({ period: D, waiting: {}, local: { page_home: 1 } })]);
    w.sharing.on = true;
    await t.flushNow();
    expect(w.receiver.requests).toHaveLength(0);
  });

  it('a record withdraws what was counted before it', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    w.sharing.on = false;
    t.record('page_home');
    w.sharing.on = true;
    await t.flushNow();
    expect(w.receiver.requests).toHaveLength(0);
    expect(t.view().periods[0]?.local).toEqual({ page_home: 2 });
  });

  it('a flush withdraws, in storage, without a view being asked for', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    w.sharing.on = false;
    expect(await t.flush()).toBe('idle');
    const stored = JSON.parse(w.storage.data.get(COUNTS_KEY) ?? '') as { periods: Record<string, { counted: object; local: object }> };
    expect(stored.periods[D]).toEqual({ counted: {}, local: { page_home: 1 } });
  });

  it('a report in flight is dropped and its late answer changes nothing', async () => {
    const w = world();
    const held = heldTransport();
    const t = w.tab(held.transport);
    t.record('page_home');
    const sending = t.flushNow();
    await held.posted;
    w.sharing.on = false;
    const other = w.tab();
    expect(other.view().periods[0]).toEqual(expect.objectContaining({ inFlight: {}, waiting: {}, local: { page_home: 1 } }));
    held.answer({ action: 'mark-sent' });
    await sending;
    w.sharing.on = true;
    expect(other.view().periods[0]).toEqual(expect.objectContaining({ sent: {}, local: { page_home: 1 } }));
    expect(other.view().next).toEqual([]);
  });

  it('withdraws today\'s waiting counts even inside the five minutes after a send', async () => {
    // The send floor holds today's report back; it must not hold back the withdrawal.
    const w = world();
    const t = w.tab();
    t.record('page_home');
    await t.flushNow();
    t.record('page_home'); // waiting, and held by the floor
    w.sharing.on = false;
    expect(t.view().periods[0]).toEqual(expect.objectContaining({ sent: { page_home: 1 }, waiting: {}, local: { page_home: 1 } }));
    w.sharing.on = true;
    w.clock.now += 10 * MIN;
    await t.flush();
    expect(w.receiver.requests).toHaveLength(1);
  });

  it('with nothing waiting, being off writes nothing', () => {
    const w = world();
    w.sharing.on = false;
    const t = w.tab();
    t.record('page_home');
    const write = vi.spyOn(w.storage, 'setItem');
    t.view();
    t.view();
    expect(write).not.toHaveBeenCalled();
  });
});

describe('clear', () => {
  it('leaves nothing to show', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    await t.flushNow();
    t.record('page_recipe');
    t.clear();
    expect(t.view()).toEqual(
      expect.objectContaining({ periods: [], events: [], next: [], last: null, lastSentAt: null, lost: 0, storage: 'ok' }),
    );
  });

  it('removes both stored values and leaves the sharing choice alone', async () => {
    const w = world();
    w.storage.data.set('tally:example:sharing', 'on');
    const t = w.tab();
    t.record('page_home');
    await t.flushNow();
    expect([...w.storage.data.keys()].sort()).toEqual([COUNTS_KEY, SENDS_KEY, 'tally:example:sharing']);
    t.clear();
    expect([...w.storage.data.entries()]).toEqual([['tally:example:sharing', 'on']]);
  });

  it('what is counted afterwards is sent in full, not swallowed by what was sent before', async () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    await t.flushNow();
    t.clear();
    t.record('page_home');
    await t.flushNow();
    expect(bodies(w.receiver).map((b) => b.counts)).toEqual([{ page_home: 1 }, { page_home: 1 }]);
    expect(bodies(w.receiver)[1]?.ticket).not.toBe(bodies(w.receiver)[0]?.ticket);
  });

  it('while a report is being posted: its answer changes nothing and nothing is written back', async () => {
    const w = world();
    const held = heldTransport();
    const t = w.tab(held.transport);
    t.record('page_home');
    const sending = t.flushNow();
    await held.posted;
    t.clear();
    held.answer({ action: 'mark-sent' });
    await sending;
    expect([...w.storage.data.keys()]).toEqual([]);
    expect(t.view().periods).toEqual([]);
    const next = w.tab();
    next.record('page_recipe');
    await next.flushNow();
    expect(bodies(w.receiver).map((b) => b.counts)).toEqual([{ page_recipe: 1 }]);
  });

  it('empties this page\'s own copy too: storage failing afterwards does not bring the counts back', () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    t.clear();
    w.storage.failReads = true;
    expect(t.view()).toEqual(expect.objectContaining({ periods: [], events: [], storage: 'unavailable' }));
  });

  it('on a page whose storage is blocked, empties what the page held and does not throw', () => {
    const w = world();
    w.storage.failReads = true;
    w.storage.failWrites = true;
    const t = w.tab();
    t.record('page_home');
    expect(t.view().periods).toHaveLength(1);
    expect(() => t.clear()).not.toThrow();
    expect(t.view()).toEqual(expect.objectContaining({ periods: [], events: [] }));
  });

  it('on a page whose writes are failing, still removes what an earlier page stored', () => {
    const w = world();
    w.tab().record('page_home'); // an earlier page, stored
    const t = w.tab();
    w.storage.failWrites = true;
    t.record('page_home'); // this page can no longer store
    expect(t.view().storage).toBe('unavailable');
    t.clear();
    expect([...w.storage.data.keys()]).toEqual([]);
    expect(t.view().periods).toEqual([]);
  });

  it('when storage refuses the removal itself, does not throw and shows nothing', () => {
    const w = world();
    const t = w.tab();
    t.record('page_home');
    w.storage.removeItem = () => {
      throw new Error('blocked');
    };
    expect(() => t.clear()).not.toThrow();
    expect(t.view()).toEqual(expect.objectContaining({ periods: [], events: [], storage: 'unavailable' }));
  });

  it('ACCEPTED RACE: another tab caught mid-record writes the old counts back, and they are sent again', async () => {
    // The other tab read the counts, this tab cleared, the other tab wrote. What comes back
    // has no record of what was sent, so it goes out a second time. One synchronous
    // read-then-write wide; closing it needs a stored generation number (docs/TELEMETRY.md).
    const w = world();
    const t = w.tab();
    const other = w.tab();
    t.record('page_home');
    await t.flushNow();
    const beforeClear = w.storage.data.get(COUNTS_KEY) ?? null;
    t.clear();
    w.storage.staleOnce.set(COUNTS_KEY, beforeClear);
    other.record('page_recipe');
    await other.flushNow();
    expect(bodies(w.receiver).map((b) => b.counts)).toEqual([{ page_home: 1 }, { page_home: 1, page_recipe: 1 }]);
  });
});
