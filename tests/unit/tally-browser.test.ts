// The browser side of the further kinds of counter, against a fake window: how a page was
// reached, counting a page again when it is restored from the back/forward cache, and the
// three common timings (docs/TALLY-CONTRACT.md § 2).
import { describe, it, expect } from 'vitest';
import { browserArrival, watchPage, commonTimings, type Arrival, type PageWindow, type Tally } from 'croft-pwa/tally';

interface Entry {
  readonly name?: string;
  readonly startTime?: number;
  readonly type?: string;
  readonly loadEventEnd?: number;
}

interface FakeWindow extends PageWindow {
  nav: Entry | undefined;
  fire(type: string, event?: { readonly persisted?: boolean }): void;
  /** Deliver entries of one kind to whoever observes it. */
  emit(type: string, entries: Entry[]): void;
  /** Entries waiting to be taken by `takeRecords`. */
  pending: Map<string, Entry[]>;
  runTimers(upToMs: number): void;
  observed: string[];
  disconnected: string[];
  setVisibility(state: string): void;
  setReadyState(state: string): void;
}

function fakeWindow(over: { referrer?: string; visibility?: string; readyState?: string; noObserver?: boolean; refuse?: string[] } = {}): FakeWindow {
  type Listener = (event: { readonly persisted?: boolean }) => void;
  const listeners = new Map<string, Listener[]>();
  const observers = new Map<string, (list: { getEntries(): Entry[] }) => void>();
  const timers: { at: number; run: () => void }[] = [];
  let clock = 0;
  let visibility = over.visibility ?? 'visible';
  let readyState = over.readyState ?? 'loading';
  const on = (type: string, listener: Listener): void => {
    listeners.set(type, [...(listeners.get(type) ?? []), listener]);
  };
  const win: FakeWindow = {
    nav: { type: 'navigate', loadEventEnd: 0 },
    pending: new Map(),
    observed: [],
    disconnected: [],
    location: { origin: 'https://site.test', href: 'https://site.test/app/guide.html' },
    document: {
      get referrer() {
        return over.referrer ?? '';
      },
      get visibilityState() {
        return visibility;
      },
      get readyState() {
        return readyState;
      },
      addEventListener: (type: string, listener: () => void) => on(`document:${type}`, listener),
    },
    performance: {
      getEntriesByType: (type: string) => (type === 'navigation' && win.nav !== undefined ? [win.nav] : []),
    },
    addEventListener: on,
    setTimeout: (run: () => void, ms: number) => {
      timers.push({ at: clock + ms, run });
    },
    ...(over.noObserver === true
      ? {}
      : {
          PerformanceObserver: class {
            private type = '';
            constructor(private readonly callback: (list: { getEntries(): Entry[] }) => void) {}
            observe(options: { type: string; buffered?: boolean }): void {
              if (over.refuse?.includes(options.type) === true) throw new Error(`unsupported: ${options.type}`);
              expect(options.buffered).toBe(true);
              this.type = options.type;
              win.observed.push(options.type);
              observers.set(options.type, this.callback);
            }
            takeRecords(): Entry[] {
              const waiting = win.pending.get(this.type) ?? [];
              win.pending.delete(this.type);
              return waiting;
            }
            disconnect(): void {
              win.disconnected.push(this.type);
              observers.delete(this.type);
            }
          },
        }),
    fire(type, event = {}) {
      for (const listener of listeners.get(type) ?? []) listener(event);
    },
    emit(type, entries) {
      observers.get(type)?.({ getEntries: () => entries });
    },
    runTimers(upToMs) {
      clock = upToMs;
      // A timer may set another; keep going until none is due.
      for (;;) {
        const due = timers.findIndex((t) => t.at <= clock);
        if (due < 0) return;
        const [timer] = timers.splice(due, 1);
        timer?.run();
      }
    },
    setVisibility(state) {
      visibility = state;
      win.fire('document:visibilitychange');
    },
    setReadyState(state) {
      readyState = state;
    },
  };
  return win;
}

interface Calls {
  readonly arrivals: [string, Arrival | undefined][];
  readonly times: [string, number][];
  arrive(name: string, arrival?: Arrival): void;
  time(name: string, ms: number): void;
}
function calls(): Calls {
  const c: Calls = {
    arrivals: [],
    times: [],
    arrive: (name, arrival) => void c.arrivals.push([name, arrival]),
    time: (name, ms) => void c.times.push([name, ms]),
  };
  return c;
}

/** `watchPage` takes a real tally, so the page name is checked against its registry. */
const asTally = (c: Calls): Tally => c as unknown as Tally;

describe('browserArrival', () => {
  it.each([
    ['navigate', 'navigate'],
    ['reload', 'reload'],
    ['back_forward', 'back_forward'],
    ['prerender', 'prerender'],
    ['something-new', 'navigate'],
    [undefined, 'navigate'],
  ])('reads a navigation of type %s as %s', (type, expected) => {
    const win = fakeWindow();
    win.nav = type === undefined ? {} : { type };
    expect(browserArrival(win).type).toBe(expected);
  });

  it('is a fresh navigation when the browser has no navigation entry, or refuses to say', () => {
    const win = fakeWindow();
    win.nav = undefined;
    expect(browserArrival(win)).toEqual({ type: 'navigate', fromSameSite: false });
    const broken = fakeWindow({ referrer: 'https://site.test/app/' });
    broken.performance.getEntriesByType = () => {
      throw new Error('no');
    };
    expect(browserArrival(broken)).toEqual({ type: 'navigate', fromSameSite: true });
  });

  it.each([
    ['https://site.test/app/index.html', true],
    ['https://site.test/', true],
    ['https://site.test', false],
    ['https://site.test.evil.example/', false],
    ['https://elsewhere.example/app/', false],
    ['http://site.test/app/', false],
    ['', false],
  ])('with no scope given, a referrer of %s is from this site: %s', (referrer, expected) => {
    expect(browserArrival(fakeWindow({ referrer })).fromSameSite).toBe(expected);
  });

  it.each([
    ['https://site.test/app/index.html', true],
    ['https://site.test/app/', true],
    ['https://site.test/app', false],
    ['https://site.test/application/', false],
    ['https://site.test/other-app/index.html', false],
    ['https://site.test/', false],
  ])('with a scope of the app\'s own directory, a referrer of %s is from this app: %s', (referrer, expected) => {
    expect(browserArrival(fakeWindow({ referrer }), { scope: 'https://site.test/app/' }).fromSameSite).toBe(expected);
  });

  it.each([
    ['https://site.test/app/index.html', true],
    ['https://site.test/app/pr-preview/pr-7/index.html', false],
    ['https://site.test/app/pr-preview/', false],
    ['https://site.test/app/pr-preview', true],
    ['https://site.test/app/pr-previews/index.html', true],
    ['https://site.test/app/other/index.html', false],
    ['https://site.test/app/other-page.html', true],
    ['https://site.test/', false],
  ])('a referrer of %s, inside the scope but under an address given as another build, is from this app: %s', (referrer, expected) => {
    const options = { scope: 'https://site.test/app/', except: ['https://site.test/app/pr-preview/', 'https://site.test/app/other/'] };
    expect(browserArrival(fakeWindow({ referrer }), options).fromSameSite).toBe(expected);
  });

  it('an empty list of other builds changes nothing', () => {
    const win = fakeWindow({ referrer: 'https://site.test/app/pr-preview/pr-7/' });
    expect(browserArrival(win, { scope: 'https://site.test/app/', except: [] }).fromSameSite).toBe(true);
  });
});

describe('watchPage', () => {
  it('counts the page now, described by how it was reached', () => {
    const win = fakeWindow({ referrer: 'https://site.test/app/index.html' });
    const c = calls();
    watchPage(asTally(c), 'page_guide', win, { scope: 'https://site.test/app/' });
    expect(c.arrivals).toEqual([['page_guide', { type: 'navigate', fromSameSite: true }]]);
  });

  it('counts it again, as a back or forward step, when the page is restored from the cache', () => {
    const win = fakeWindow();
    const c = calls();
    watchPage(asTally(c), 'page_guide', win);
    win.fire('pageshow', { persisted: false });
    expect(c.arrivals).toHaveLength(1);
    win.fire('pageshow', { persisted: true });
    win.fire('pageshow', { persisted: true });
    expect(c.arrivals.slice(1)).toEqual([
      ['page_guide', { type: 'back_forward', fromSameSite: false }],
      ['page_guide', { type: 'back_forward', fromSameSite: false }],
    ]);
  });
});

describe('commonTimings', () => {
  const loaded = (win: FakeWindow, loadEventEnd: number): void => {
    win.nav = { type: 'navigate', loadEventEnd };
    win.setReadyState('complete');
    win.fire('load');
    win.runTimers(0);
  };

  it('records the load time once the load event has finished', () => {
    const win = fakeWindow();
    const c = calls();
    commonTimings(c, win);
    // Nothing is read before the page has loaded: the browser has no end time yet.
    win.runTimers(0);
    expect(c.times).toEqual([]);
    // During the load event itself the browser has not yet stamped its end.
    win.nav = { type: 'navigate', loadEventEnd: 0 };
    win.fire('load');
    win.nav = { type: 'navigate', loadEventEnd: 1234.5 };
    win.runTimers(0);
    expect(c.times).toEqual([['time_load', 1234.5]]);
  });

  it('records the load time for a page that had already loaded', () => {
    const win = fakeWindow({ readyState: 'complete' });
    win.nav = { type: 'navigate', loadEventEnd: 800 };
    const c = calls();
    commonTimings(c, win);
    win.runTimers(0);
    expect(c.times).toEqual([['time_load', 800]]);
  });

  it('records no load time the browser never stamped', () => {
    const win = fakeWindow();
    const c = calls();
    commonTimings(c, win);
    loaded(win, 0);
    expect(c.times).toEqual([]);

    const none = fakeWindow();
    none.nav = undefined;
    commonTimings(c, none);
    none.fire('load');
    none.runTimers(0);
    expect(c.times).toEqual([]);
  });

  it('records first contentful paint once, and ignores first paint', () => {
    const win = fakeWindow();
    const c = calls();
    commonTimings(c, win);
    win.emit('paint', [{ name: 'first-paint', startTime: 300 }]);
    expect(c.times).toEqual([]);
    win.emit('paint', [{ name: 'first-paint', startTime: 300 }, { name: 'first-contentful-paint', startTime: 420 }]);
    win.emit('paint', [{ name: 'first-contentful-paint', startTime: 999 }]);
    expect(c.times).toEqual([['time_fcp', 420]]);
    expect(win.disconnected).toContain('paint');
  });

  it('records no first contentful paint for a page that was hidden before it painted', () => {
    // Visible at first, put behind another tab before anything appeared, brought back 45 s later.
    const win = fakeWindow();
    const c = calls();
    commonTimings(c, win);
    win.setVisibility('hidden');
    win.setVisibility('visible');
    win.emit('paint', [{ name: 'first-contentful-paint', startTime: 45_000 }]);
    expect(c.times).toEqual([]);
    expect(win.disconnected).toContain('paint');
  });

  it('records the last largest contentful paint ten seconds after load', () => {
    const win = fakeWindow();
    const c = calls();
    commonTimings(c, win);
    win.emit('largest-contentful-paint', [{ startTime: 500 }, { startTime: 900 }]);
    loaded(win, 1000);
    win.emit('largest-contentful-paint', [{ startTime: 2600 }]);
    win.runTimers(9_999);
    expect(c.times).toEqual([['time_load', 1000]]);
    win.runTimers(10_000);
    expect(c.times).toEqual([['time_load', 1000], ['time_lcp', 2600]]);
    // and never a second time
    win.emit('largest-contentful-paint', [{ startTime: 7000 }]);
    win.setVisibility('hidden');
    expect(c.times).toHaveLength(2);
    expect(win.disconnected).toContain('largest-contentful-paint');
  });

  it('records it when the page is first hidden, if that comes first, with entries not yet delivered', () => {
    const win = fakeWindow();
    const c = calls();
    commonTimings(c, win);
    win.emit('largest-contentful-paint', [{ startTime: 500 }]);
    win.setVisibility('visible');
    expect(c.times).toEqual([]);
    win.pending.set('largest-contentful-paint', [{ startTime: 640 }, { startTime: 700 }]);
    win.setVisibility('hidden');
    expect(c.times).toEqual([['time_lcp', 700]]);
    loaded(win, 1000);
    win.runTimers(60_000);
    expect(c.times).toEqual([['time_lcp', 700], ['time_load', 1000]]);
  });

  it('records no largest contentful paint the browser never reported', () => {
    const win = fakeWindow();
    const c = calls();
    commonTimings(c, win);
    win.setVisibility('hidden');
    loaded(win, 1000);
    win.runTimers(60_000);
    expect(c.times).toEqual([['time_load', 1000]]);
  });

  it('records nothing for a page that starts in the background', () => {
    const win = fakeWindow({ visibility: 'hidden' });
    const c = calls();
    commonTimings(c, win);
    expect(win.observed).toEqual([]);
    win.setVisibility('visible');
    loaded(win, 30_000);
    win.runTimers(60_000);
    expect(c.times).toEqual([]);
  });

  it('records what it can in a browser without the observer, or without one entry type', () => {
    const none = fakeWindow({ noObserver: true });
    const c = calls();
    expect(() => commonTimings(c, none)).not.toThrow();
    loaded(none, 700);
    none.setVisibility('hidden');
    none.runTimers(60_000);
    expect(c.times).toEqual([['time_load', 700]]);

    const partial = fakeWindow({ refuse: ['largest-contentful-paint'] });
    const d = calls();
    expect(() => commonTimings(d, partial)).not.toThrow();
    partial.emit('paint', [{ name: 'first-contentful-paint', startTime: 100 }]);
    partial.setVisibility('hidden');
    expect(d.times).toEqual([['time_fcp', 100]]);
  });

  it('never throws into the page when the browser refuses to report timings', () => {
    const win = fakeWindow({ readyState: 'complete' });
    win.performance.getEntriesByType = () => {
      throw new Error('no');
    };
    const c = calls();
    commonTimings(c, win);
    expect(() => win.runTimers(60_000)).not.toThrow();
    expect(c.times).toEqual([]);
  });
});
