// createTally's three further kinds of counter, through the package export: a timing goes
// into its bucket, the first count of a UTC day also counts the region, and arriving at a
// page counts a declared move from the page before (plan 2026-12-04-plan-tally-kinds-of-counter.md).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createTally, watchPage, type Arrival, type PageWindow, type Report, type StoragePort, type TallyRegistry } from 'croft-pwa/tally';

const REGISTRY = {
  v: 1,
  app: 'kinds',
  origins: ['https://kinds.test'],
  grain: 'day',
  metrics: {
    page_home: { type: 'page', expires: '2027-12-31' },
    page_guide: { type: 'page', expires: '2027-12-31' },
    page_agent_method: { type: 'page', expires: '2027-12-31' },
    page_old: { type: 'page', expires: '2026-06-30' },
    feature_theme: { type: 'feature', expires: '2027-12-31' },
    time_load: { type: 'timing', expires: '2027-12-31' },
    time_old: { type: 'timing', expires: '2026-06-30' },
    active_day: { type: 'region', expires: '2027-12-31' },
    nav_home__to__guide: { type: 'move', expires: '2027-12-31' },
    nav_guide__to__home: { type: 'move', expires: '2027-12-31' },
    nav_home__to__agent_method: { type: 'move', expires: '2027-12-31' },
    nav_guide__to__agent_method: { type: 'move', expires: '2026-06-30' },
  },
} as const satisfies TallyRegistry;

const NO_REGION = {
  ...REGISTRY,
  metrics: { page_home: REGISTRY.metrics.page_home, time_load: REGISTRY.metrics.time_load },
} as const satisfies TallyRegistry;

const NOON = Date.UTC(2026, 10, 29, 12);
const D = '2026-11-29';
const DAY = 86_400_000;
const LINK: Arrival = { type: 'navigate', fromSameSite: true };

interface Store extends StoragePort {
  readonly data: Map<string, string>;
  fail: boolean;
}
function store(): Store {
  const data = new Map<string, string>();
  const s: Store = {
    data,
    fail: false,
    getItem(key) {
      if (s.fail) throw new Error('blocked');
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      if (s.fail) throw new Error('blocked');
      data.set(key, value);
    },
    removeItem(key) {
      if (s.fail) throw new Error('blocked');
      data.delete(key);
    },
  };
  return s;
}

interface Rig {
  readonly storage: Store;
  readonly session: Store;
  readonly sent: Report[];
  clock: number;
  elapsed: number;
  zone: string;
  on: boolean;
}
function rig(): Rig {
  return { storage: store(), session: store(), sent: [], clock: NOON, elapsed: 0, zone: 'Europe/Lisbon', on: true };
}
const quiet = { debug: () => undefined, info: () => undefined, warn: () => undefined };

/** A tally as one page load would make it: storage is shared, the instance is new. */
function load<const R extends TallyRegistry>(r: Rig, registry: R, withSession = true) {
  return createTally({
    registry,
    storage: r.storage,
    ...(withSession ? { session: r.session } : {}),
    transport: (report) => {
      r.sent.push(report);
      return Promise.resolve({ action: 'mark-sent' as const });
    },
    sharing: () => r.on,
    now: () => r.clock,
    elapsed: () => r.elapsed,
    timeZone: () => r.zone,
    lock: (_name, run) => run(),
    log: quiet,
  });
}
const kinds = (r: Rig) => load(r, REGISTRY);

afterEach(() => {
  vi.restoreAllMocks();
});

/** A tally with none of the optional ports, and a switch that can be made to fail. */
function bare(lines: string[], sharing: () => boolean = () => true) {
  const say = (line: string): void => void lines.push(line);
  return createTally({
    registry: REGISTRY,
    storage: store(),
    transport: () => Promise.resolve({ action: 'mark-sent' as const }),
    sharing,
    now: () => NOON,
    log: { debug: say, info: say, warn: say },
  });
}
const waiting = (r: Rig, day = D): Record<string, number> =>
  kinds(r).view().periods.find((p) => p.period === day)?.waiting ?? {};

describe('a timing', () => {
  it('is counted in the bucket its duration belongs to', () => {
    const r = rig();
    const tally = kinds(r);
    tally.time('time_load', 840);
    tally.time('time_load', 1000);
    tally.time('time_load', 1001);
    expect(waiting(r)).toMatchObject({ time_load__le_1000: 2, time_load__le_2000: 1 });
  });

  it('is sent under its bucket name, like any other count', async () => {
    const r = rig();
    const tally = kinds(r);
    tally.time('time_load', 9000);
    await tally.flushNow();
    expect(r.sent).toHaveLength(1);
    expect(r.sent[0]?.counts).toEqual({ time_load__gt_8000: 1, active_day__europe: 1 });
  });

  it('is not recorded when the value is not a duration', () => {
    const r = rig();
    const tally = kinds(r);
    tally.time('time_load', -5);
    tally.time('time_load', Number.NaN);
    expect(kinds(r).view().periods).toEqual([]);
  });

  it('is not recorded for an expired timing, or a name that is not a timing', () => {
    const r = rig();
    const tally = kinds(r);
    tally.time('time_old', 100);
    // @ts-expect-error a page is not a timing
    tally.time('page_home', 100);
    // @ts-expect-error not declared at all
    tally.time('time_nope', 100);
    expect(kinds(r).view().periods).toEqual([]);
  });

  it('does not let record() count a timing, a region or a move directly', () => {
    const r = rig();
    const tally = kinds(r);
    // @ts-expect-error a timing is recorded with time()
    tally.record('time_load');
    // @ts-expect-error the region counter is the library's own
    tally.record('active_day');
    // @ts-expect-error a move is counted by arrive()
    tally.record('nav_home__to__guide');
    expect(kinds(r).view().periods).toEqual([]);
  });

  it('timer() measures from start to stop on the monotonic clock, once', () => {
    const r = rig();
    const tally = kinds(r);
    r.elapsed = 5000;
    const stop = tally.timer('time_load');
    r.clock += 3 * DAY; // the wall clock jumping does not change the duration
    r.elapsed = 5300;
    stop();
    r.elapsed = 99_000;
    stop();
    expect(waiting(r, '2026-12-02')).toMatchObject({ time_load__le_500: 1 });
    expect(Object.keys(waiting(r, '2026-12-02')).filter((n) => n.startsWith('time_'))).toEqual(['time_load__le_500']);
  });

  it('timer() uses the browser\'s own monotonic clock when none is given', () => {
    vi.spyOn(performance, 'now').mockReturnValueOnce(100).mockReturnValueOnce(700);
    const tally = bare([]);
    tally.timer('time_load')();
    expect(tally.view().periods[0]?.waiting).toMatchObject({ time_load__le_1000: 1 });
  });

  it('says in the log why a timing or a page was not recorded', () => {
    const lines: string[] = [];
    const tally = bare(lines);
    tally.time('time_old', 100);
    tally.arrive('page_old');
    expect(lines.some((line) => line.includes('time_old') && line.includes('not recorded'))).toBe(true);
    expect(lines.some((line) => line.includes('page_old') && line.includes('not recorded'))).toBe(true);
  });

  it('never throws into the page when the app\'s own sharing switch throws, and says so', () => {
    const lines: string[] = [];
    const tally = bare(lines, () => {
      throw new Error('switch broke');
    });
    expect(() => {
      tally.time('time_load', 10);
      tally.arrive('page_home', LINK);
    }).not.toThrow();
    expect(lines).toEqual(['time failed', 'arrive failed']);
  });

  it('never throws into the page when storage is blocked', () => {
    const r = rig();
    r.storage.fail = true;
    r.session.fail = true;
    const tally = kinds(r);
    expect(() => {
      tally.time('time_load', 10);
      tally.timer('time_load')();
      tally.arrive('page_home', LINK);
    }).not.toThrow();
  });
});

describe('the region counter', () => {
  it('goes up once on the first count of a UTC day, whatever kind of count it is', () => {
    const r = rig();
    kinds(r).record('feature_theme');
    kinds(r).record('page_home');
    kinds(r).time('time_load', 10);
    kinds(r).arrive('page_guide', LINK);
    expect(waiting(r).active_day__europe).toBe(1);
  });

  it('goes up again the next UTC day, under that day, with the region of that moment', () => {
    const r = rig();
    kinds(r).record('page_home');
    r.clock = Date.UTC(2026, 10, 29, 23, 59, 59);
    kinds(r).record('page_home');
    r.clock = Date.UTC(2026, 10, 30, 0, 0, 0);
    r.zone = 'America/Chicago';
    kinds(r).record('page_home');
    kinds(r).record('page_home');
    expect(waiting(r).active_day__europe).toBe(1);
    expect(waiting(r, '2026-11-30')).toMatchObject({ active_day__americas: 1, page_home: 2 });
    expect(waiting(r, '2026-11-30').active_day__europe).toBeUndefined();
  });

  it('files an unlisted or unreadable time zone under other', () => {
    const r = rig();
    r.zone = 'UTC';
    kinds(r).record('page_home');
    expect(waiting(r)).toMatchObject({ active_day__other: 1 });

    const broken = rig();
    const tally = createTally({
      registry: REGISTRY,
      storage: broken.storage,
      transport: () => Promise.resolve({ action: 'mark-sent' as const }),
      sharing: () => true,
      now: () => NOON,
      timeZone: () => {
        throw new Error('no Intl');
      },
      log: quiet,
    });
    tally.record('page_home');
    expect(tally.view().periods[0]?.waiting).toMatchObject({ active_day__other: 1 });
  });

  it('reads the browser\'s own time zone when none is given', () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone: 'Asia/Tokyo' } as Intl.ResolvedDateTimeFormatOptions);
    const tally = bare([]);
    tally.record('page_home');
    expect(tally.view().periods[0]?.waiting).toMatchObject({ active_day__asia: 1 });
  });

  it('is not counted when nothing was recorded', () => {
    const r = rig();
    kinds(r).record('page_old');
    kinds(r).time('time_load', -1);
    kinds(r).view();
    expect(kinds(r).view().periods).toEqual([]);
  });

  it('is not counted by an app that does not declare one, or whose declaration has expired', () => {
    const r = rig();
    load(r, NO_REGION).record('page_home');
    expect(load(r, NO_REGION).view().periods[0]?.waiting).toEqual({ page_home: 1 });

    const late = rig();
    late.clock = Date.UTC(2028, 0, 1, 12);
    const expired = {
      ...REGISTRY,
      metrics: { page_home: { type: 'page', expires: '2028-12-31' }, active_day: REGISTRY.metrics.active_day },
    } as const satisfies TallyRegistry;
    load(late, expired).record('page_home');
    expect(load(late, expired).view().periods[0]?.waiting).toEqual({ page_home: 1 });
  });

  it('stays on the device when sharing is off, like every other count', () => {
    const r = rig();
    r.on = false;
    kinds(r).record('page_home');
    const period = kinds(r).view().periods[0];
    expect(period?.local).toEqual({ page_home: 1, active_day__europe: 1 });
    expect(period?.waiting).toEqual({});
  });

  it('is sent on the day sharing is turned on, though it was first counted while off', async () => {
    const r = rig();
    r.on = false;
    kinds(r).record('page_home');
    kinds(r).record('page_home');
    expect(kinds(r).view().periods[0]?.local).toEqual({ page_home: 2, active_day__europe: 1 });
    r.on = true;
    kinds(r).record('page_home');
    kinds(r).record('page_home');
    await kinds(r).flushNow();
    expect(r.sent.map((report) => report.counts)).toEqual([{ page_home: 2, active_day__europe: 1 }]);
  });

  it('is counted on the device once each day while sharing stays off', () => {
    const r = rig();
    r.on = false;
    kinds(r).record('page_home');
    kinds(r).record('page_home');
    r.clock += DAY;
    kinds(r).record('page_home');
    kinds(r).record('page_home');
    const local = kinds(r).view().periods.map((p) => p.local.active_day__europe);
    expect(local).toEqual([1, 1]);
  });

  it('is counted afresh after clear', () => {
    const r = rig();
    kinds(r).record('page_home');
    expect(r.storage.data.get('tally:kinds:day')).toBe(D);
    kinds(r).clear();
    expect([...r.storage.data.keys()].filter((k) => k.startsWith('tally:kinds:'))).toEqual([]);
    kinds(r).record('page_home');
    expect(waiting(r)).toEqual({ page_home: 1, active_day__europe: 1 });
  });
});

describe('arriving at a page', () => {
  it('counts the page, and the declared move from the page before', () => {
    const r = rig();
    kinds(r).arrive('page_home', LINK);
    kinds(r).arrive('page_guide', LINK);
    expect(waiting(r)).toMatchObject({ page_home: 1, page_guide: 1, nav_home__to__guide: 1 });
  });

  it('counts the page and no move for a pair the app did not declare', () => {
    const r = rig();
    kinds(r).arrive('page_agent_method', LINK);
    kinds(r).arrive('page_guide', LINK);
    expect(Object.keys(waiting(r)).sort()).toEqual(['active_day__europe', 'page_agent_method', 'page_guide']);
  });

  it('counts no move for a declared pair that has expired', () => {
    const r = rig();
    kinds(r).arrive('page_guide', LINK);
    kinds(r).arrive('page_agent_method', LINK);
    expect(waiting(r).nav_guide__to__agent_method).toBeUndefined();
    expect(waiting(r).page_agent_method).toBe(1);
  });

  it('keeps a page id with underscores whole', () => {
    const r = rig();
    kinds(r).arrive('page_home', LINK);
    kinds(r).arrive('page_agent_method', LINK);
    expect(waiting(r).nav_home__to__agent_method).toBe(1);
  });

  it('counts the page again and no move on a reload', () => {
    const r = rig();
    kinds(r).arrive('page_home', LINK);
    kinds(r).arrive('page_guide', LINK);
    kinds(r).arrive('page_guide', { type: 'reload', fromSameSite: true });
    expect(waiting(r)).toMatchObject({ page_guide: 2, nav_home__to__guide: 1 });
  });

  it('counts the page and no move on a back step, and the next link from there counts', () => {
    const r = rig();
    kinds(r).arrive('page_home', LINK);
    kinds(r).arrive('page_guide', LINK);
    kinds(r).arrive('page_home', { type: 'back_forward', fromSameSite: true });
    expect(waiting(r)).toMatchObject({ page_home: 2, nav_home__to__guide: 1 });
    expect(waiting(r).nav_guide__to__home).toBeUndefined();
    kinds(r).arrive('page_guide', LINK);
    expect(waiting(r).nav_home__to__guide).toBe(2);
  });

  it('counts no move for a back step that really came from another site', () => {
    // guide, another site, home by its address, then back twice lands on guide.
    const r = rig();
    kinds(r).arrive('page_guide', { type: 'navigate', fromSameSite: false });
    kinds(r).arrive('page_home', { type: 'navigate', fromSameSite: false });
    kinds(r).arrive('page_guide', { type: 'back_forward', fromSameSite: false });
    expect(waiting(r).nav_home__to__guide).toBeUndefined();
  });

  it('does not pair across a page it does not count', () => {
    // home, then an expired page, then guide: the move was not home to guide.
    const r = rig();
    kinds(r).arrive('page_home', LINK);
    kinds(r).arrive('page_old', LINK);
    kinds(r).arrive('page_guide', LINK);
    expect(waiting(r).nav_home__to__guide).toBeUndefined();
    expect(waiting(r)).toMatchObject({ page_home: 1, page_guide: 1 });
  });

  it('counts no move while the tab\'s storage takes no writes, so a stale page is never paired', () => {
    const r = rig();
    kinds(r).arrive('page_home', LINK);
    r.session.setItem = () => undefined; // reads still answer "home"
    kinds(r).arrive('page_agent_method', LINK);
    kinds(r).arrive('page_guide', LINK);
    expect(waiting(r).nav_home__to__agent_method).toBeUndefined();
    expect(waiting(r).nav_home__to__guide).toBeUndefined();
    expect(waiting(r)).toMatchObject({ page_agent_method: 1, page_guide: 1 });
  });

  it('counts no move when the tab\'s storage refuses the write outright', () => {
    const r = rig();
    kinds(r).arrive('page_home', LINK);
    r.session.setItem = () => {
      throw new Error('quota');
    };
    kinds(r).arrive('page_guide', LINK);
    expect(waiting(r).nav_home__to__guide).toBeUndefined();
    expect(waiting(r).page_guide).toBe(1);
  });

  it('holds watchPage to the app\'s declared pages', () => {
    const r = rig();
    const win = { addEventListener: () => undefined } as unknown as PageWindow;
    const check = (): void => {
      // @ts-expect-error a feature is not a page
      watchPage(kinds(r), 'feature_theme', win);
      // @ts-expect-error a timing is not a page
      watchPage(kinds(r), 'time_load', win);
      watchPage(kinds(r), 'page_home', win);
    };
    expect(typeof check).toBe('function');
  });

  it('counts no move on a return from another site, restored or loaded again or by a link', () => {
    const r = rig();
    kinds(r).arrive('page_home', LINK);
    // back from elsewhere to the same page
    kinds(r).arrive('page_home', { type: 'back_forward', fromSameSite: false });
    // a link or bookmark from elsewhere to a different page
    kinds(r).arrive('page_guide', { type: 'navigate', fromSameSite: false });
    expect(waiting(r).nav_home__to__guide).toBeUndefined();
    // and that page is now the remembered one
    kinds(r).arrive('page_home', LINK);
    expect(waiting(r).nav_guide__to__home).toBe(1);
  });

  it('counts no move when the arrival is not described', () => {
    const r = rig();
    kinds(r).arrive('page_home');
    kinds(r).arrive('page_guide');
    expect(waiting(r)).toMatchObject({ page_home: 1, page_guide: 1 });
    expect(waiting(r).nav_home__to__guide).toBeUndefined();
  });

  it('does not count an expired page, or a name that is not a page, and forgets where the tab was', () => {
    const r = rig();
    kinds(r).arrive('page_home', LINK);
    kinds(r).arrive('page_old', LINK);
    expect(kinds(r).view().previousPage).toBe('old');
    // @ts-expect-error a feature is not a page
    kinds(r).arrive('feature_theme', LINK);
    expect(kinds(r).view().previousPage).toBeNull();
    expect(Object.keys(waiting(r)).sort()).toEqual(['active_day__europe', 'page_home']);
  });

  it('shows the remembered page in the view, and never sends it', async () => {
    const r = rig();
    expect(kinds(r).view().previousPage).toBeNull();
    kinds(r).arrive('page_home', LINK);
    kinds(r).arrive('page_guide', LINK);
    expect(kinds(r).view().previousPage).toBe('guide');
    expect(r.session.data.get('tally:kinds:previous')).toBe('guide');
    expect([...r.storage.data.keys()]).not.toContain('tally:kinds:previous');
    await kinds(r).flushNow();
    expect(JSON.stringify(r.sent)).not.toContain('previous');
    expect(Object.keys(r.sent[0]?.counts ?? {}).sort()).toEqual([
      'active_day__europe', 'nav_home__to__guide', 'page_guide', 'page_home',
    ]);
  });

  it('forgets the remembered page on clear', () => {
    const r = rig();
    kinds(r).arrive('page_home', LINK);
    kinds(r).clear();
    expect(kinds(r).view().previousPage).toBeNull();
    kinds(r).arrive('page_guide', LINK);
    expect(waiting(r).nav_home__to__guide).toBeUndefined();
  });

  it('counts pages and no moves without session storage, or when it is blocked', () => {
    const r = rig();
    load(r, REGISTRY, false).arrive('page_home', LINK);
    load(r, REGISTRY, false).arrive('page_guide', LINK);
    expect(load(r, REGISTRY, false).view().previousPage).toBeNull();
    expect(waiting(r)).toMatchObject({ page_home: 1, page_guide: 1 });
    expect(waiting(r).nav_home__to__guide).toBeUndefined();

    const blocked = rig();
    blocked.session.fail = true;
    kinds(blocked).arrive('page_home', LINK);
    kinds(blocked).arrive('page_guide', LINK);
    expect(kinds(blocked).view().previousPage).toBeNull();
    expect(waiting(blocked)).toMatchObject({ page_home: 1, page_guide: 1 });
    expect(waiting(blocked).nav_home__to__guide).toBeUndefined();
  });
});
