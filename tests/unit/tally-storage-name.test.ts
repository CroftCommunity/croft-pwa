// A storage name keeps one build's counts, choice, remembered page and lock apart from
// another's on the same origin: a PR preview is served beside the published site, and a
// visit to it must never be sent by the published site (croft-pwa TODO § 4, closed by this).
// With no name the keys are exactly what they have always been, because visitors'
// browsers already hold counts and a choice under them.
import { describe, it, expect } from 'vitest';
import {
  createSharing, createTally, storagePrefix,
  type Arrival, type LockPort, type Report, type StoragePort, type TallyRegistry,
} from 'croft-pwa/tally';

const REGISTRY = {
  v: 1,
  app: 'site',
  origins: ['https://site.test'],
  grain: 'day',
  metrics: {
    page_home: { type: 'page', expires: '2027-12-31' },
    page_guide: { type: 'page', expires: '2027-12-31' },
    active_day: { type: 'region', expires: '2027-12-31' },
    nav_home__to__guide: { type: 'move', expires: '2027-12-31' },
  },
} as const satisfies TallyRegistry;

const NOON = Date.UTC(2026, 10, 29, 12);
const D = '2026-11-29';
const LINK: Arrival = { type: 'navigate', fromSameSite: true };
const quiet = { debug: () => undefined, info: () => undefined, warn: () => undefined };

function store(): StoragePort & { readonly data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

interface Build {
  readonly tally: ReturnType<typeof createTally<typeof REGISTRY>>;
  readonly sharing: ReturnType<typeof createSharing>;
  readonly sent: Report[];
  readonly locks: string[];
}
/** One build of the site on shared storage: the published one (no name) or a named one. */
function build(storage: StoragePort, session: StoragePort, storageName?: string): Build {
  const sent: Report[] = [];
  const locks: string[] = [];
  const lock: LockPort = async (name, run) => {
    locks.push(name);
    return run();
  };
  const named = storageName === undefined ? {} : { storageName };
  const sharing = createSharing({ app: REGISTRY.app, storage, privacySignal: () => false, ...named });
  const tally = createTally({
    registry: REGISTRY,
    storage,
    session,
    sharing: sharing.on,
    transport: (report) => {
      sent.push(report);
      return Promise.resolve({ action: 'mark-sent' as const });
    },
    now: () => NOON,
    makeTicket: () => 'AAAAAAAAAAAAAAAAAAAAAA',
    lock,
    log: quiet,
    timeZone: () => 'Europe/Lisbon',
    ...named,
  });
  return { tally, sharing, sent, locks };
}

describe('the storage prefix', () => {
  it('with no name is the app alone, as it has always been', () => {
    expect(storagePrefix('site')).toBe('tally:site');
    expect(storagePrefix('site', undefined)).toBe('tally:site');
  });

  it('with a name carries it after the app', () => {
    expect(storagePrefix('site', 'preview')).toBe('tally:site:preview');
  });

  it.each(['', ' ', 'Preview', 'pre view', 'a:b', 'a/b', '-a', 'a'.repeat(33)])('refuses the name %j', (name) => {
    expect(() => storagePrefix('site', name)).toThrow(/storage name/);
  });

  it.each(['a', 'preview', 'pr-7', 'no-receiver', 'a'.repeat(32), '7'])('accepts the name %j', (name) => {
    expect(storagePrefix('site', name)).toBe(`tally:site:${name}`);
  });
});

describe('an unnamed build keeps the keys visitors already hold', () => {
  it('stores under exactly the five known keys and takes the known lock', async () => {
    const storage = store();
    const session = store();
    const b = build(storage, session);
    b.sharing.choose(true);
    b.tally.arrive('page_home', LINK);
    await b.tally.flush();
    expect([...storage.data.keys()].sort()).toEqual(['tally:site:counts', 'tally:site:day', 'tally:site:sends', 'tally:site:sharing']);
    expect([...session.data.keys()]).toEqual(['tally:site:previous']);
    expect(b.locks).toEqual(['tally:site']);
  });
});

describe('a named build beside an unnamed one, on one storage', () => {
  it('stores under its own five keys and takes its own lock', async () => {
    const storage = store();
    const session = store();
    const b = build(storage, session, 'preview');
    b.sharing.choose(true);
    b.tally.arrive('page_home', LINK);
    await b.tally.flush();
    expect([...storage.data.keys()].sort()).toEqual([
      'tally:site:preview:counts', 'tally:site:preview:day', 'tally:site:preview:sends', 'tally:site:preview:sharing',
    ]);
    expect([...session.data.keys()]).toEqual(['tally:site:preview:previous']);
    expect(b.locks).toEqual(['tally:site:preview']);
  });

  it('neither sees the other’s counts, and each report carries only its own', async () => {
    const storage = store();
    const session = store();
    const published = build(storage, session);
    const preview = build(storage, session, 'preview');
    published.tally.record('page_home');
    preview.tally.record('page_guide');
    preview.tally.record('page_guide');
    expect(published.tally.view().periods.map((p) => p.waiting)).toEqual([{ page_home: 1, active_day__europe: 1 }]);
    expect(preview.tally.view().periods.map((p) => p.waiting)).toEqual([{ page_guide: 2, active_day__europe: 1 }]);
    await published.tally.flush();
    await preview.tally.flush();
    expect(published.sent.map((r) => r.counts)).toEqual([{ page_home: 1, active_day__europe: 1 }]);
    expect(preview.sent.map((r) => r.counts)).toEqual([{ page_guide: 2, active_day__europe: 1 }]);
    expect(published.sent[0]?.period).toBe(D);
  });

  it('a choice made in one is not the other’s choice', () => {
    const storage = store();
    const session = store();
    const published = build(storage, session);
    const preview = build(storage, session, 'preview');
    preview.sharing.choose(false);
    expect(preview.sharing.state()).toEqual({ on: false, because: 'you', saved: true });
    expect(published.sharing.state()).toEqual({ on: true, because: 'default', saved: true });
    published.sharing.choose(false);
    preview.sharing.choose(true);
    expect(published.sharing.state().on).toBe(false);
    expect(preview.sharing.state().on).toBe(true);
  });

  it('a page remembered by one is not the page before in the other, so no move is counted across them', () => {
    const storage = store();
    const session = store();
    const published = build(storage, session);
    const preview = build(storage, session, 'preview');
    preview.tally.arrive('page_home', LINK);
    published.tally.arrive('page_guide', LINK);
    expect(published.tally.view().previousPage).toBe('guide');
    expect(preview.tally.view().previousPage).toBe('home');
    expect(published.tally.view().periods[0]?.waiting).toEqual({ page_guide: 1, active_day__europe: 1 });
    // Within one build the move still counts.
    preview.tally.arrive('page_guide', LINK);
    expect(preview.tally.view().periods[0]?.waiting).toEqual({ page_home: 1, page_guide: 1, active_day__europe: 1, nav_home__to__guide: 1 });
  });

  it('clearing one leaves the other whole', () => {
    const storage = store();
    const session = store();
    const published = build(storage, session);
    const preview = build(storage, session, 'preview');
    published.tally.arrive('page_home', LINK);
    preview.tally.arrive('page_home', LINK);
    preview.tally.clear();
    expect(preview.tally.view().periods).toEqual([]);
    expect(preview.tally.view().previousPage).toBeNull();
    expect(published.tally.view().periods[0]?.waiting).toEqual({ page_home: 1, active_day__europe: 1 });
    expect(published.tally.view().previousPage).toBe('home');
  });

  it('a bad name stops the build where the instance is made', () => {
    expect(() => build(store(), store(), '')).toThrow(/storage name/);
    expect(() => createSharing({ app: 'site', storage: store(), storageName: 'A' })).toThrow(/storage name/);
  });
});
