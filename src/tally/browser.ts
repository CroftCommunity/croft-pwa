// The browser side of timings and moves, kept apart from the core so the core needs no
// browser: how this page was reached, counting a page that is restored without its script
// running again, and the three common timings (docs/TALLY-CONTRACT.md § 2). Every function
// takes the window as a parameter and never throws into the page.
import type { TallyRegistry } from './contract.js';
import type { Arrival, ArrivalType } from './kinds.js';
import type { PageName, Tally } from './tally.js';

interface TimingEntry {
  readonly name?: string;
  readonly startTime?: number;
  readonly type?: string;
  readonly loadEventEnd?: number;
}

interface EntryObserver {
  observe(options: { type: string; buffered?: boolean }): void;
  takeRecords(): readonly TimingEntry[];
  disconnect(): void;
}

/** The part of `window` these functions use. */
export interface PageWindow {
  readonly location: { readonly origin: string; readonly href: string };
  readonly document: {
    readonly referrer: string;
    readonly visibilityState: string;
    readonly readyState: string;
    addEventListener(type: 'visibilitychange', listener: () => void): void;
  };
  readonly performance: { getEntriesByType(type: string): readonly TimingEntry[] };
  addEventListener(type: 'pageshow' | 'load', listener: (event: { readonly persisted?: boolean }) => void): void;
  setTimeout(run: () => void, ms: number): unknown;
  readonly PerformanceObserver?: new (callback: (list: { getEntries(): readonly TimingEntry[] }) => void) => EntryObserver;
}

export interface ArrivalOptions {
  /**
   * The address every page of this app starts with. Default: the origin. An app served from
   * a directory of an origin it shares with other sites passes that directory, so a visit
   * from a neighbour is not taken for a move inside the app.
   */
  readonly scope?: string;
  /**
   * Addresses inside the scope that belong to another build of the app, such as the
   * directory PR previews are served from. A visit from under one of them is not a move
   * inside this build: the two keep separate counts (`storageName`).
   */
  readonly except?: readonly string[];
}

const ARRIVAL_TYPES: readonly string[] = ['navigate', 'reload', 'back_forward', 'prerender'];

const navigationEntry = (win: PageWindow): TimingEntry | undefined => {
  try {
    return win.performance.getEntriesByType('navigation')[0];
  } catch {
    return undefined;
  }
};

/** How this page was reached, for `tally.arrive`. */
export function browserArrival(win: PageWindow, options: ArrivalOptions = {}): Arrival {
  const type = navigationEntry(win)?.type;
  const scope = options.scope ?? `${win.location.origin}/`;
  const referrer = win.document.referrer;
  return {
    type: type !== undefined && ARRIVAL_TYPES.includes(type) ? (type as ArrivalType) : 'navigate',
    fromSameSite: referrer.startsWith(scope) && !(options.except ?? []).some((other) => referrer.startsWith(other)),
  };
}

/**
 * Count this page view now, and again each time the page is restored from the back/forward
 * cache: a restored page runs no script, so nothing else would count it or the move to it.
 */
export function watchPage<R extends TallyRegistry>(
  tally: Tally<R>,
  name: PageName<R>,
  win: PageWindow,
  options: ArrivalOptions = {},
): void {
  tally.arrive(name, browserArrival(win, options));
  win.addEventListener('pageshow', (event) => {
    // A restore is a back or forward step: the page is counted, a move is not.
    if (event.persisted === true) tally.arrive(name, { type: 'back_forward', fromSameSite: false });
  });
}

/** Largest contentful paint is final at first hide, or this long after load. */
const LCP_SETTLE_MS = 10_000;

/**
 * Record the common timings an app declares: `time_load`, `time_fcp`, `time_lcp`. A name
 * the app's registry does not declare is not recorded (the tally checks), a browser that
 * lacks an entry records nothing for it, and a page that starts in the background records
 * nothing at all: its paint waits for the visitor, not for the app.
 */
export function commonTimings(tally: { time(name: string, ms: number): void }, win: PageWindow): void {
  if (win.document.visibilityState !== 'visible') return;

  const afterLoad = (run: () => void): void => {
    // The browser stamps the end of the load event only once its handlers have returned.
    const soon = (): void => void win.setTimeout(run, 0);
    if (win.document.readyState === 'complete') soon();
    else win.addEventListener('load', soon);
  };

  const observe = (type: string, seen: (entries: readonly TimingEntry[], observer: EntryObserver) => void): EntryObserver | null => {
    if (win.PerformanceObserver === undefined) return null;
    try {
      const observer: EntryObserver = new win.PerformanceObserver((list) => seen(list.getEntries(), observer));
      observer.observe({ type, buffered: true });
      return observer;
    } catch {
      return null;
    }
  };

  afterLoad(() => {
    const end = navigationEntry(win)?.loadEventEnd ?? 0;
    if (end > 0) tally.time('time_load', end);
  });

  // A page put in the background before it painted paints when the visitor comes back:
  // that wait is theirs, so it is not recorded.
  let wasHidden = false;
  observe('paint', (entries, observer) => {
    const first = entries.find((entry) => entry.name === 'first-contentful-paint');
    if (first?.startTime === undefined) return;
    observer.disconnect();
    if (!wasHidden) tally.time('time_fcp', first.startTime);
  });

  let largest: number | null = null;
  let settled = false;
  const note = (entries: readonly TimingEntry[]): void => {
    largest = entries.at(-1)?.startTime ?? largest;
  };
  // Once settled the observer is disconnected, so nothing arrives here afterwards.
  const lcp = observe('largest-contentful-paint', note);
  const settle = (): void => {
    if (settled || lcp === null) return;
    settled = true;
    note(lcp.takeRecords());
    lcp.disconnect();
    if (largest !== null) tally.time('time_lcp', largest);
  };
  win.document.addEventListener('visibilitychange', () => {
    if (win.document.visibilityState !== 'hidden') return;
    wasHidden = true;
    settle();
  });
  afterLoad(() => void win.setTimeout(settle, LCP_SETTLE_MS));
}
