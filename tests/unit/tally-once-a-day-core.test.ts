// The kinds counted once per UTC day of use, through createTally and the view a visitor's
// panel is drawn from: the region, and the five kinds contract version 3 adds (place,
// browser, engine, system, device). One day stamp serves all of them
// (docs/TALLY-CONTRACT.md § 2, "The once-a-day rule";
// plan 2026-12-21-plan-tally-places-and-agents.md).
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  checkShape,
  createSharing,
  createTally,
  judgeReport,
  type AgentInput,
  type Report,
  type StoragePort,
  type TallyRegistry,
} from 'croft-pwa/tally';

const E = '2027-12-31';
const ALL = {
  v: 1,
  app: 'daily',
  origins: ['https://daily.test'],
  grain: 'day',
  metrics: {
    page_home: { type: 'page', expires: E },
    time_load: { type: 'timing', expires: E },
    active_day: { type: 'region', expires: E },
    active_place: { type: 'place', expires: E },
    active_browser: { type: 'browser', expires: E },
    active_engine: { type: 'engine', expires: E },
    active_system: { type: 'system', expires: E },
    active_device: { type: 'device', expires: E },
  },
} as const satisfies TallyRegistry;

const only = <const K extends keyof (typeof ALL)['metrics']>(...names: K[]) =>
  ({
    ...ALL,
    metrics: Object.fromEntries(names.map((name) => [name, ALL.metrics[name]])) as Pick<(typeof ALL)['metrics'], K>,
  }) satisfies TallyRegistry;

/** What the site and every app sent before version 3: pages and the region. */
const BEFORE = only('page_home', 'active_day');
const NONE = only('page_home', 'time_load');
const FIVE = only('page_home', 'active_place', 'active_browser', 'active_engine', 'active_system', 'active_device');

// Strings from tests/fixtures/tally/v3/agents.json.
const FIREFOX_MAC: AgentInput = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:151.0) Gecko/20100101 Firefox/151.0', maxTouchPoints: 0 };
const CHROME_ANDROID: AgentInput = { userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36', maxTouchPoints: 5 };
const SAFARI_IPAD: AgentInput = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15', maxTouchPoints: 5 };

const NOON = Date.UTC(2026, 11, 22, 12);
const D = '2026-12-22';
const NEXT = '2026-12-23';

interface Store extends StoragePort { readonly data: Map<string, string> }
function store(): Store {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

interface Rig {
  readonly storage: Store;
  readonly sent: Report[];
  clock: number;
  zone: string;
  agent: AgentInput;
  on: () => boolean;
  zoneReads: number;
  agentReads: number;
}
function rig(): Rig {
  return { storage: store(), sent: [], clock: NOON, zone: 'Europe/Lisbon', agent: FIREFOX_MAC, on: () => true, zoneReads: 0, agentReads: 0 };
}
const quiet = { debug: () => undefined, info: () => undefined, warn: () => undefined };

/** A tally as one page load would make it: storage is shared, the instance is new. */
function load<const R extends TallyRegistry>(r: Rig, registry: R) {
  return createTally({
    registry,
    storage: r.storage,
    transport: (report) => {
      r.sent.push(report);
      return Promise.resolve({ action: 'mark-sent' as const });
    },
    sharing: () => r.on(),
    now: () => r.clock,
    timeZone: () => {
      r.zoneReads += 1;
      return r.zone;
    },
    agent: () => {
      r.agentReads += 1;
      return r.agent;
    },
    lock: (_name, run) => run(),
    log: quiet,
  });
}
const waiting = (r: Rig, registry: TallyRegistry = ALL, day = D): Record<string, number> =>
  load(r, registry).view().periods.find((p) => p.period === day)?.waiting ?? {};
const local = (r: Rig, registry: TallyRegistry = ALL, day = D): Record<string, number> =>
  load(r, registry).view().periods.find((p) => p.period === day)?.local ?? {};

/** A set of counts without the names that start with `prefix`. */
const without = (counts: Record<string, number>, prefix: string): Record<string, number> =>
  Object.fromEntries(Object.entries(counts).filter(([name]) => !name.startsWith(prefix)));

const LISBON_FIREFOX_MAC = {
  active_day__europe: 1,
  active_place__southern_europe: 1,
  active_browser__firefox: 1,
  active_engine__gecko: 1,
  active_system__macos: 1,
  active_device__desktop: 1,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the first count of a UTC day', () => {
  it('also counts every once-a-day kind the app declares, each once', () => {
    const r = rig();
    load(r, ALL).record('page_home');
    expect(waiting(r)).toEqual({ page_home: 1, ...LISBON_FIREFOX_MAC });
  });

  it('counts none of them again that day, across counts of any kind and new page loads', () => {
    const r = rig();
    load(r, ALL).record('page_home');
    load(r, ALL).record('page_home');
    load(r, ALL).time('time_load', 300);
    const again = load(r, ALL);
    again.arrive('page_home');
    again.record('page_home');
    expect(waiting(r)).toEqual({ page_home: 4, time_load__le_500: 1, ...LISBON_FIREFOX_MAC });
  });

  it('is the first count whatever kind it is: a timing counts them too', () => {
    const r = rig();
    load(r, ALL).time('time_load', 300);
    expect(waiting(r)).toEqual({ time_load__le_500: 1, ...LISBON_FIREFOX_MAC });
  });

  it('takes the place from the time zone and the four words from the browser’s own description', () => {
    const r = rig();
    r.zone = 'Asia/Tokyo';
    r.agent = CHROME_ANDROID;
    load(r, ALL).record('page_home');
    expect(waiting(r)).toEqual({
      page_home: 1,
      active_day__asia: 1,
      active_place__eastern_asia: 1,
      active_browser__chrome: 1,
      active_engine__chromium: 1,
      active_system__android: 1,
      active_device__phone: 1,
    });
  });

  it('uses the touch points as well as the string: an iPad that says it is a Mac', () => {
    const r = rig();
    r.zone = 'America/Sao_Paulo';
    r.agent = SAFARI_IPAD;
    load(r, FIVE).record('page_home');
    expect(waiting(r, FIVE)).toEqual({
      page_home: 1,
      active_place__south_america: 1,
      active_browser__safari: 1,
      active_engine__webkit: 1,
      active_system__ios: 1,
      active_device__tablet: 1,
    });
    const mac = rig();
    mac.agent = { ...SAFARI_IPAD, maxTouchPoints: 0 };
    load(mac, FIVE).record('page_home');
    expect(waiting(mac, FIVE)).toMatchObject({ active_system__macos: 1, active_device__desktop: 1 });
  });

  it('places by the whole zone name: Vladivostok is Asia to the region and Eastern Europe to the place', () => {
    const r = rig();
    r.zone = 'Asia/Vladivostok';
    load(r, ALL).record('page_home');
    expect(waiting(r)).toMatchObject({ active_day__asia: 1, active_place__eastern_europe: 1 });
  });

  it('counts nothing more when nothing was counted: an undeclared name is not a use', () => {
    const r = rig();
    // @ts-expect-error not a declared name
    load(r, ALL).record('page_nowhere');
    load(r, ALL).time('time_load', -1);
    expect(load(r, ALL).view().periods).toEqual([]);
    expect(r.storage.data.has('tally:daily:day')).toBe(false);
  });

  it('does not let an app count a once-a-day kind itself', () => {
    const r = rig();
    const tally = load(r, ALL);
    // @ts-expect-error the place counter is the library's own
    tally.record('active_place');
    // @ts-expect-error and so is the browser counter
    tally.record('active_browser');
    // @ts-expect-error a value's name is not a declared name
    tally.record('active_device__phone');
    expect(tally.view().periods).toEqual([]);
  });
});

describe('an app that declares some of the kinds', () => {
  it('counts only those', () => {
    const r = rig();
    const some = only('page_home', 'active_place', 'active_device');
    load(r, some).record('page_home');
    expect(waiting(r, some)).toEqual({ page_home: 1, active_place__southern_europe: 1, active_device__desktop: 1 });
  });

  it.each([
    ['active_day', { active_day__europe: 1 }],
    ['active_place', { active_place__southern_europe: 1 }],
    ['active_browser', { active_browser__firefox: 1 }],
    ['active_engine', { active_engine__gecko: 1 }],
    ['active_system', { active_system__macos: 1 }],
    ['active_device', { active_device__desktop: 1 }],
  ] as const)('counts %s alone when it is the only one declared', (name, counted) => {
    const r = rig();
    const one = only('page_home', name);
    load(r, one).record('page_home');
    expect(waiting(r, one)).toEqual({ page_home: 1, ...counted });
  });

  it('counts what it sent before version 3, and nothing else, when its registry has not changed', () => {
    const r = rig();
    load(r, BEFORE).record('page_home');
    load(r, BEFORE).record('page_home');
    expect(waiting(r, BEFORE)).toEqual({ page_home: 2, active_day__europe: 1 });
    expect(r.storage.data.get('tally:daily:day')).toBe(D);
  });

  it('does not read the browser’s description unless a kind that needs it is declared', () => {
    const r = rig();
    load(r, only('page_home', 'active_day', 'active_place')).record('page_home');
    expect(r.agentReads).toBe(0);
    expect(r.zoneReads).toBeGreaterThan(0);
  });

  it('does not read the time zone unless a kind that needs it is declared', () => {
    const r = rig();
    load(r, only('page_home', 'active_browser', 'active_engine', 'active_system', 'active_device')).record('page_home');
    expect(r.zoneReads).toBe(0);
    expect(r.agentReads).toBeGreaterThan(0);
  });

  it('reads each of the two at most once for a day’s counts, and not at all on a later count', () => {
    const r = rig();
    load(r, ALL).record('page_home');
    expect([r.zoneReads, r.agentReads]).toEqual([1, 1]);
    load(r, ALL).record('page_home');
    expect([r.zoneReads, r.agentReads]).toEqual([1, 1]);
  });

  it('leaves out a kind whose declaration has expired, and counts the rest', () => {
    const r = rig();
    const mixed = {
      ...ALL,
      metrics: { ...ALL.metrics, active_browser: { type: 'browser', expires: '2026-12-21' }, active_place: { type: 'place', expires: D } },
    } as const satisfies TallyRegistry;
    load(r, mixed).record('page_home');
    expect(waiting(r, mixed)).toEqual({ page_home: 1, ...without(LISBON_FIREFOX_MAC, 'active_browser__') });
    expect(Object.keys(waiting(r, mixed))).toHaveLength(6);
  });

  it('counts one name of a kind: the first the registry declares', () => {
    const r = rig();
    const twice = {
      ...NONE,
      metrics: { ...NONE.metrics, active_place: ALL.metrics.active_place, active_place_two: { type: 'place', expires: E } },
    } as const satisfies TallyRegistry;
    load(r, twice).record('page_home');
    expect(waiting(r, twice)).toEqual({ page_home: 1, active_place__southern_europe: 1 });
  });
});

describe('an app that declares none of the kinds', () => {
  it('counts none and keeps no day stamp', () => {
    const r = rig();
    load(r, NONE).record('page_home');
    load(r, NONE).time('time_load', 10);
    expect(waiting(r, NONE)).toEqual({ page_home: 1, time_load__le_250: 1 });
    expect([...r.storage.data.keys()].sort()).toEqual(['tally:daily:counts']);
    expect([r.zoneReads, r.agentReads]).toEqual([0, 0]);
  });

  it('keeps no stamp either when every declaration has expired, so a later registry counts the same day', () => {
    const r = rig();
    const expired = { ...ALL, metrics: { page_home: ALL.metrics.page_home, active_place: { type: 'place', expires: '2026-12-21' } } } as const satisfies TallyRegistry;
    load(r, expired).record('page_home');
    expect(r.storage.data.has('tally:daily:day')).toBe(false);
    load(r, ALL).record('page_home');
    expect(waiting(r)).toEqual({ page_home: 2, ...LISBON_FIREFOX_MAC });
  });
});

describe('the next UTC day', () => {
  it('does not start at 23:59:59 and does at 00:00:00, with the words of that moment', () => {
    const r = rig();
    load(r, ALL).record('page_home');
    r.clock = Date.UTC(2026, 11, 22, 23, 59, 59);
    r.zone = 'America/Chicago';
    r.agent = CHROME_ANDROID;
    load(r, ALL).record('page_home');
    expect(waiting(r)).toEqual({ page_home: 2, ...LISBON_FIREFOX_MAC });
    expect(waiting(r, ALL, NEXT)).toEqual({});

    r.clock = Date.UTC(2026, 11, 23, 0, 0, 0);
    load(r, ALL).record('page_home');
    load(r, ALL).record('page_home');
    expect(waiting(r, ALL, NEXT)).toEqual({
      page_home: 2,
      active_day__americas: 1,
      active_place__northern_america: 1,
      active_browser__chrome: 1,
      active_engine__chromium: 1,
      active_system__android: 1,
      active_device__phone: 1,
    });
    // Yesterday's are untouched.
    expect(waiting(r)).toEqual({ page_home: 2, ...LISBON_FIREFOX_MAC });
    expect(r.storage.data.get('tally:daily:day')).toBe(NEXT);
  });

  it('at a week grain a report carries how many days of the week the app was used', () => {
    const r = rig();
    const weekly = { ...FIVE, grain: 'week' } as const satisfies TallyRegistry;
    load(r, weekly).record('page_home'); // Tuesday 22 December 2026, in 2026-W52
    r.clock += 86_400_000;
    load(r, weekly).record('page_home');
    load(r, weekly).record('page_home');
    expect(load(r, weekly).view().periods.map((p) => [p.period, p.waiting])).toEqual([
      ['2026-W52', {
        page_home: 3,
        active_place__southern_europe: 2,
        active_browser__firefox: 2,
        active_engine__gecko: 2,
        active_system__macos: 2,
        active_device__desktop: 2,
      }],
    ]);
  });
});

describe('the day an app starts declaring the new kinds', () => {
  it('a device already stamped that day counts none of them until the next day: an undercount, never a double count', () => {
    const r = rig();
    // The morning, on the bundle from before: it stamps the day exactly as it always did.
    load(r, BEFORE).record('page_home');
    expect(r.storage.data.get('tally:daily:day')).toBe(D);
    // The afternoon, on the new bundle.
    load(r, ALL).record('page_home');
    load(r, ALL).record('page_home');
    expect(waiting(r)).toEqual({ page_home: 3, active_day__europe: 1 });
    // The next day every declared kind is counted, the region once as before.
    r.clock += 86_400_000;
    load(r, ALL).record('page_home');
    expect(waiting(r, ALL, NEXT)).toEqual({ page_home: 1, ...LISBON_FIREFOX_MAC });
  });

  it('a device first used that day on the new bundle counts them all, and the old region still only once', () => {
    const r = rig();
    load(r, ALL).record('page_home');
    // A cached copy of the old bundle opens later the same day: it finds the day stamped.
    load(r, BEFORE).record('page_home');
    expect(waiting(r)).toEqual({ page_home: 2, ...LISBON_FIREFOX_MAC });
  });

  it('an app that stops declaring the region counts the five and no region', () => {
    const r = rig();
    load(r, FIVE).record('page_home');
    expect(waiting(r, FIVE)).toEqual({ page_home: 1, ...without(LISBON_FIREFOX_MAC, 'active_day__') });
    expect(Object.keys(waiting(r, FIVE))).toHaveLength(6);
  });
});

describe('with sharing off', () => {
  it('the new kinds stay on the device, like the region and every other count', () => {
    const r = rig();
    r.on = () => false;
    load(r, ALL).record('page_home');
    expect(local(r)).toEqual({ page_home: 1, ...LISBON_FIREFOX_MAC });
    expect(waiting(r)).toEqual({});
    expect(load(r, ALL).view().next).toEqual([]);
    expect(r.storage.data.get('tally:daily:day')).toBe(`${D} local`);
  });

  it('they are counted on the device once each day while it stays off', () => {
    const r = rig();
    r.on = () => false;
    load(r, ALL).record('page_home');
    load(r, ALL).record('page_home');
    r.clock += 86_400_000;
    load(r, ALL).record('page_home');
    load(r, ALL).record('page_home');
    expect(local(r)).toEqual({ page_home: 2, ...LISBON_FIREFOX_MAC });
    expect(local(r, ALL, NEXT)).toEqual({ page_home: 2, ...LISBON_FIREFOX_MAC });
  });

  it('a day first counted while off is counted once more, and sent, if sharing is on later that day', async () => {
    const r = rig();
    let on = false;
    r.on = () => on;
    load(r, ALL).record('page_home');
    load(r, ALL).record('page_home');
    on = true;
    load(r, ALL).record('page_home');
    load(r, ALL).record('page_home');
    await load(r, ALL).flushNow();
    expect(r.sent.map((report) => report.counts)).toEqual([{ page_home: 2, ...LISBON_FIREFOX_MAC }]);
    // What was counted while off stays on the device.
    expect(local(r)).toEqual({ page_home: 2, ...LISBON_FIREFOX_MAC });
    // And turning it off and on again the same day counts nothing more.
    on = false;
    load(r, ALL).record('page_home');
    on = true;
    load(r, ALL).record('page_home');
    expect(waiting(r)).toEqual({ page_home: 1 });
  });

  it('turning sharing off withdraws the new kinds with everything else still waiting', () => {
    const r = rig();
    let on = true;
    r.on = () => on;
    load(r, ALL).record('page_home');
    expect(waiting(r)).toEqual({ page_home: 1, ...LISBON_FIREFOX_MAC });
    on = false;
    expect(waiting(r)).toEqual({});
    expect(local(r)).toEqual({ page_home: 1, ...LISBON_FIREFOX_MAC });
  });
});

describe('with Global Privacy Control and no choice made', () => {
  const withSignal = (signal: boolean) => {
    const r = rig();
    const sharing = createSharing({ app: 'daily', storage: r.storage, privacySignal: () => signal });
    r.on = sharing.on;
    return { r, sharing };
  };

  it('the new kinds are counted on the device and never sent, exactly as the region is', async () => {
    const { r } = withSignal(true);
    load(r, ALL).record('page_home');
    expect(local(r)).toEqual({ page_home: 1, ...LISBON_FIREFOX_MAC });
    expect(waiting(r)).toEqual({});
    expect(await load(r, ALL).flushNow()).toBe('idle');
    expect(r.sent).toEqual([]);
  });

  it('a visitor who then chooses on is counted once more that day, and that is what is sent', async () => {
    const { r, sharing } = withSignal(true);
    load(r, ALL).record('page_home');
    sharing.choose(true);
    load(r, ALL).record('page_home');
    await load(r, ALL).flushNow();
    expect(r.sent.map((report) => report.counts)).toEqual([{ page_home: 1, ...LISBON_FIREFOX_MAC }]);
  });

  it('without the signal the same visit is sent', async () => {
    const { r } = withSignal(false);
    load(r, ALL).record('page_home');
    await load(r, ALL).flushNow();
    expect(r.sent.map((report) => report.counts)).toEqual([{ page_home: 1, ...LISBON_FIREFOX_MAC }]);
  });
});

describe('clear', () => {
  it('removes the day stamp, so the kinds are counted afresh the same day', () => {
    const r = rig();
    load(r, ALL).record('page_home');
    expect(r.storage.data.get('tally:daily:day')).toBe(D);
    load(r, ALL).clear();
    expect([...r.storage.data.keys()].filter((k) => k.startsWith('tally:daily:'))).toEqual([]);
    load(r, ALL).record('page_home');
    expect(waiting(r)).toEqual({ page_home: 1, ...LISBON_FIREFOX_MAC });
  });
});

describe('a browser that will not say', () => {
  it('is other, other, other and a desktop when the description cannot be read, and the place still counts', () => {
    const r = rig();
    const tally = createTally({
      registry: ALL,
      storage: r.storage,
      transport: () => Promise.resolve({ action: 'mark-sent' as const }),
      sharing: () => true,
      now: () => NOON,
      timeZone: () => 'Europe/Lisbon',
      agent: () => {
        throw new Error('no navigator');
      },
      log: quiet,
    });
    tally.record('page_home');
    expect(tally.view().periods[0]?.waiting).toEqual({
      page_home: 1,
      active_day__europe: 1,
      active_place__southern_europe: 1,
      active_browser__other: 1,
      active_engine__other: 1,
      active_system__other: 1,
      active_device__desktop: 1,
    });
  });

  it('is place other and region other when the time zone cannot be read, and the browser still counts', () => {
    const r = rig();
    const tally = createTally({
      registry: ALL,
      storage: r.storage,
      transport: () => Promise.resolve({ action: 'mark-sent' as const }),
      sharing: () => true,
      now: () => NOON,
      timeZone: () => {
        throw new Error('no Intl');
      },
      agent: () => FIREFOX_MAC,
      log: quiet,
    });
    tally.record('page_home');
    expect(tally.view().periods[0]?.waiting).toStrictEqual({
      page_home: 1,
      active_day__other: 1,
      active_place__other: 1,
      active_browser__firefox: 1,
      active_engine__gecko: 1,
      active_system__macos: 1,
      active_device__desktop: 1,
    });
  });
});

describe('with no time zone or description given', () => {
  it('reads the browser’s own: Intl for the zone, navigator for the string and the touch points', () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Africa/Nairobi' } as Intl.ResolvedDateTimeFormatOptions);
    vi.stubGlobal('navigator', { userAgent: SAFARI_IPAD.userAgent, maxTouchPoints: 5 });
    const tally = createTally({
      registry: ALL,
      storage: store(),
      transport: () => Promise.resolve({ action: 'mark-sent' as const }),
      sharing: () => true,
      now: () => NOON,
      log: quiet,
    });
    tally.record('page_home');
    expect(tally.view().periods[0]?.waiting).toEqual({
      page_home: 1,
      active_day__africa: 1,
      active_place__sub_saharan_africa: 1,
      active_browser__safari: 1,
      active_engine__webkit: 1,
      active_system__ios: 1,
      active_device__tablet: 1,
    });
  });

  it('where there is no navigator at all, counts other, other, other and a desktop', () => {
    vi.stubGlobal('navigator', undefined);
    const tally = createTally({
      registry: FIVE,
      storage: store(),
      transport: () => Promise.resolve({ action: 'mark-sent' as const }),
      sharing: () => true,
      now: () => NOON,
      timeZone: () => 'Europe/Lisbon',
      lock: (_name, run) => run(),
      log: quiet,
    });
    tally.record('page_home');
    expect(tally.view().periods[0]?.waiting).toMatchObject({
      active_browser__other: 1, active_engine__other: 1, active_system__other: 1, active_device__desktop: 1,
    });
  });
});

describe('the report a device sends first in a day', () => {
  it('carries the words and nothing they were made from, and a receiver built to version 3 adds every one', async () => {
    const r = rig();
    load(r, ALL).record('page_home');
    const next = load(r, ALL).view().next;
    expect(next.map((report) => report.counts)).toEqual([{ page_home: 1, ...LISBON_FIREFOX_MAC }]);
    await load(r, ALL).flushNow();
    expect(r.sent.length).toBe(1);
    const report = r.sent[0];
    expect(Object.keys(report ?? {}).sort()).toEqual(['app', 'counts', 'period', 'ticket', 'v']);
    expect(report?.v).toBe(2);
    const text = JSON.stringify(report);
    for (const never of ['Lisbon', 'Europe/', 'Mozilla', 'Macintosh', 'Gecko/', '151', 'rv:']) expect(text, never).not.toContain(never);
    expect(checkShape(report, D).ok).toBe(true);
    const judged = judgeReport({
      today: D,
      origin: 'https://daily.test',
      raw: text,
      registries: { daily: ALL },
      state: { seenTickets: [], accept: true, rateLimited: false },
    });
    expect(judged.reply).toEqual({ ok: true, added: 7, stored_as: D, dropped: { undeclared: [], expired: [] } });
  });

  it('keeps nothing on the device about the zone or the description but the counts and the day', () => {
    const r = rig();
    load(r, ALL).record('page_home');
    const stored = [...r.storage.data.entries()].map(([k, v]) => `${k}=${v}`).join('\n');
    for (const never of ['Lisbon', 'Mozilla', 'Macintosh', 'rv:151']) expect(stored, never).not.toContain(never);
    expect(r.storage.data.get('tally:daily:day')).toBe(D);
  });
});
