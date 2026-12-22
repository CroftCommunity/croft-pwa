// createTally: what an app calls. It joins the ledger, a transport and the app's own registry,
// storage, clock and sharing switch. Nothing happens when this module is imported; every use
// re-reads storage (plan 2026-11-29-plan-tally-core.md).
import { agentOf, type Agent, type AgentInput } from './agent.js';
import { ONCE_A_DAY, addDays, checkShape, parsePeriod, periodOf, type OnceADayType, type Report, type TallyRegistry } from './contract.js';
import {
  duePeriods,
  knownPeriods,
  openReport,
  parseCounts,
  parseSends,
  prune,
  record,
  settle,
  stopSharing,
  waiting,
  type Counts,
  type CountsLedger,
  type LastAttempt,
  type LocalEvent,
  type SendsLedger,
} from './ledger.js';
import { storagePrefix } from './keys.js';
import { moveFor, regionOf, timingBucket, type Arrival } from './kinds.js';
import { placeOf } from './place.js';
import type { Outcome, Transport } from './transport.js';

/** The part of `localStorage` the library uses. */
export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Runs `run` while holding a lock shared by every tab, or answers `'busy'` if another holds it. */
export type LockPort = <T>(name: string, run: () => Promise<T>) => Promise<T | 'busy'>;

export interface Logger {
  debug(line: string, detail?: unknown): void;
  info(line: string, detail?: unknown): void;
  warn(line: string, detail?: unknown): void;
}

/**
 * Names an app may pass to `record`: its declared pages and features. A registry written
 * `as const` gets this checked by the compiler; one loaded as data (types not literal) accepts
 * any string and is checked when it runs.
 */
export type Recordable<R extends TallyRegistry> = NamesOfType<R, 'page' | 'feature'>;
/** Names an app may pass to `arrive`: its declared pages. */
export type PageName<R extends TallyRegistry> = NamesOfType<R, 'page'>;
/** Names an app may pass to `time` and `timer`: its declared timings. */
export type TimingName<R extends TallyRegistry> = NamesOfType<R, 'timing'>;

type NamesOfType<R extends TallyRegistry, T extends string> = {
  [K in keyof R['metrics']]: string extends R['metrics'][K]['type']
    ? K
    : R['metrics'][K]['type'] extends T
      ? K
      : never;
}[keyof R['metrics']] &
  string;

export interface TallyOptions<R extends TallyRegistry> {
  readonly registry: R;
  readonly storage: StoragePort;
  readonly transport: Transport;
  /** Whether the user is sharing right now. Asked at every record and every flush. */
  readonly sharing: () => boolean;
  readonly now?: () => number;
  readonly makeTicket?: () => string;
  readonly lock?: LockPort;
  readonly log?: Logger;
  /** A label for the local event list; never sent. */
  readonly page?: () => string;
  /**
   * Keeps this build's stored counts, remembered page and lock apart from another build of
   * the same app on the same origin (`storagePrefix`). Give `createSharing` the same name.
   * Default: none, the keys every earlier version used.
   */
  readonly storageName?: string;
  /**
   * Per-tab storage (`sessionStorage`) for the previous page, which declared moves need.
   * Without it pages are counted and moves are not.
   */
  readonly session?: StoragePort;
  /** The browser's time zone, for the region and place counters. Default: what `Intl` reports. */
  readonly timeZone?: () => string;
  /**
   * The browser's own description and its touch points, for the browser, engine, system and
   * device counters. Default: `navigator.userAgent` and `navigator.maxTouchPoints`. It is
   * asked only when the app declares one of those four, and neither value is stored or sent:
   * each counter gets one word (`agentOf`).
   */
  readonly agent?: () => AgentInput;
  /** A clock that only moves forward, in milliseconds, for `timer`. Default: `performance.now`. */
  readonly elapsed?: () => number;
}

export interface PeriodView {
  readonly period: string;
  readonly waiting: Counts;
  readonly inFlight: Counts;
  readonly sent: Counts;
  readonly refused: Counts;
  readonly why: Counts;
  readonly local: Counts;
}

/** A report as it would be posted; `ticket` is null until the report is made. */
export type NextReport = Omit<Report, 'ticket'> & { readonly ticket: string | null };

/** Everything a page may show the user. */
export interface TallyView {
  readonly app: string;
  readonly today: string;
  readonly sharing: boolean;
  readonly storage: 'ok' | 'unavailable';
  readonly periods: readonly PeriodView[];
  readonly next: readonly NextReport[];
  readonly last: LastAttempt | null;
  readonly lastSentAt: number | null;
  readonly lost: number;
  readonly events: readonly LocalEvent[];
  /** The last page of this app shown in this tab, as a page id. Kept on the device; never sent. */
  readonly previousPage: string | null;
}

export type FlushResult = 'done' | 'busy' | 'idle';

export interface Tally<R extends TallyRegistry = TallyRegistry> {
  /** Count one use of a declared page or feature. Never throws into the page. */
  record(name: Recordable<R>): void;
  /**
   * Count one page view, and the move from the page shown before it when the app declares
   * that pair. `arrival` says how the page was reached (`browserArrival`); without it no
   * move is counted.
   */
  arrive(name: PageName<R>, arrival?: Arrival): void;
  /** Count one duration, in milliseconds, of a declared timing. The library picks the bucket. */
  time(name: TimingName<R>, ms: number): void;
  /** Start measuring a declared timing; call the returned function once when it ends. */
  timer(name: TimingName<R>): () => void;
  /** Send what is due, if sharing is on. */
  flush(): Promise<FlushResult>;
  /** The user's own button: as `flush`, without the five-minute wait. */
  flushNow(): Promise<FlushResult>;
  /**
   * Nothing counted so far will be sent. The library also does this by itself whenever it
   * is asked to record, flush or show a view and finds sharing off, so a switch that
   * forgets to call it, or sharing that went off some other way, still withdraws.
   */
  stopSharing(): void;
  /** Remove everything this library stored for the app, except the sharing choice. */
  clear(): void;
  view(): TallyView;
  /**
   * Flush now and on each return to view; never as the page is put away. Resolves with the
   * first flush, so a page can redraw once it has run.
   */
  start(target: VisibilityTarget): Promise<FlushResult>;
}

export interface VisibilityTarget {
  readonly visibilityState: string;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
}

const TAG = '[tally]';

const consoleLogger: Logger = {
  debug: (line, detail) => console.debug(`${TAG} ${line}`, detail ?? ''),
  info: (line, detail) => console.info(`${TAG} ${line}`, detail ?? ''),
  warn: (line, detail) => console.warn(`${TAG} ${line}`, detail ?? ''),
};

/** One tab sends at a time; without Web Locks the caller's read-back check is the only guard. */
export const webLock: LockPort = async (name, run) => {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (locks === undefined) return run();
  return locks.request(name, { ifAvailable: true }, (lock) => (lock === null ? 'busy' : run()));
};

/** Sixteen random bytes as 22 base64url characters; never derived from anything about the device. */
export function randomTicket(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** What the browser says of itself; empty and no touch where there is no `navigator`. */
function browserAgent(): AgentInput {
  const nav = (globalThis as { navigator?: Partial<AgentInput> }).navigator;
  return { userAgent: nav?.userAgent ?? '', maxTouchPoints: nav?.maxTouchPoints ?? 0 };
}

/** A description that says nothing: every agent word for it is the last of its list. */
const NO_AGENT: AgentInput = { userAgent: '', maxTouchPoints: 0 };
const ONCE_A_DAY_TYPES = Object.keys(ONCE_A_DAY) as OnceADayType[];

export function createTally<const R extends TallyRegistry>(options: TallyOptions<R>): Tally<R> {
  const { registry, transport, sharing } = options;
  const now = options.now ?? (() => Date.now());
  const makeTicket = options.makeTicket ?? randomTicket;
  const lock = options.lock ?? webLock;
  const log = options.log ?? consoleLogger;
  const page = options.page ?? (() => '');
  const elapsed = options.elapsed ?? (() => globalThis.performance.now());
  const timeZone = options.timeZone ?? (() => new Intl.DateTimeFormat().resolvedOptions().timeZone);
  const agent = options.agent ?? browserAgent;
  const prefix = storagePrefix(registry.app, options.storageName);
  const keys = {
    counts: `${prefix}:counts`,
    sends: `${prefix}:sends`,
    day: `${prefix}:day`,
    previous: `${prefix}:previous`,
  };

  // When storage refuses, this page keeps counting in memory for display and sends nothing:
  // a report that is not on disk could be sent again by the next page.
  const memory = new Map<string, string>();
  let degraded = false;
  const read = (key: string): string | null => {
    if (!degraded) {
      try {
        return options.storage.getItem(key);
      } catch {
        degraded = true;
      }
    }
    return memory.get(key) ?? null;
  };
  const write = (key: string, text: string): void => {
    memory.set(key, text);
    if (degraded) return;
    try {
      options.storage.setItem(key, text);
    } catch {
      degraded = true;
    }
  };
  const readCounts = (): CountsLedger => parseCounts(read(keys.counts));
  const readSends = (): SendsLedger => parseSends(read(keys.sends));
  const writeCounts = (counts: CountsLedger): void => write(keys.counts, JSON.stringify(counts));
  const writeSends = (sends: SendsLedger): void => write(keys.sends, JSON.stringify(sends));

  const today = (): string => utcDay(now());
  const currentPeriod = (): string => periodOf(today(), registry.grain);
  /** A period that has not started by tomorrow would be refused as `future`; it waits. */
  const started = (period: string): boolean => (parsePeriod(period)?.first ?? '') <= addDays(today(), 1);

  const pruneNow = (): void => {
    const counts = readCounts();
    const sends = readSends();
    const pruned = prune(counts, sends, today());
    // An old period goes whether or not anything in it was still owed: one that was fully
    // sent, or only ever local, must not stay on the device for good.
    if (knownPeriods(pruned.counts, pruned.sends).length === knownPeriods(counts, sends).length) return;
    const lost = pruned.sends.lost - sends.lost;
    if (lost > 0) log.info(`dropped ${lost} counts unsent: their period is more than 35 days old`);
    writeCounts(pruned.counts);
    writeSends(pruned.sends);
  };

  const post = async (report: Report): Promise<Outcome> => {
    // A report the receiver would refuse for good never leaves.
    const shape = checkShape(report, today());
    if (!shape.ok) return { action: 'drop-and-show', reason: shape.reason };
    try {
      return await transport(report);
    } catch {
      return { action: 'keep-and-retry', reason: 'transport error' };
    }
  };

  /** Returns false when the receiver could not be reached, so the round stops there. */
  const sendPeriod = async (period: string): Promise<boolean> => {
    const opened = openReport(readCounts(), readSends(), { period, ticket: makeTicket() });
    if (opened.flight === null) return true;
    const { ticket, counts } = opened.flight;
    writeSends(opened.sends);
    // Post only what is on disk: read it back. Storage that is full, blocked, or quietly
    // ignoring writes must not lead to the same counts going out again from the next page.
    if (degraded || readSends().periods[period]?.flight?.ticket !== ticket) {
      log.warn('not sending: the report could not be stored first');
      return false;
    }
    const outcome = await post({ v: 2, app: registry.app, period, ticket, counts });
    // An answer for a report that is no longer this period's flight (sharing went off, or
    // the ledger was cleared, while it was out) changes nothing, and so writes nothing.
    const before = readSends();
    const after = settle(before, { period, ticket, outcome, now: now() });
    if (after !== before) writeSends(after);
    if (outcome.action === 'drop-and-show') log.warn(`report for ${period} refused: ${outcome.reason ?? 'refused'}`, counts);
    else log.debug(`report for ${period}: ${outcome.action}${outcome.reason === undefined ? '' : ` (${outcome.reason})`}`);
    return outcome.action !== 'keep-and-retry';
  };

  const withdraw = (): void => {
    const stopped = stopSharing(readCounts(), readSends());
    writeCounts(stopped.counts);
    writeSends(stopped.sends);
  };
  /** Sharing is off and something is still waiting or in flight: make it local for good. */
  const withdrawIfOff = (): void => {
    if (sharing()) return;
    const owed = duePeriods(readCounts(), readSends(), { current: currentPeriod(), now: now(), force: true });
    if (owed.length > 0) withdraw();
  };

  let running = false;
  const run = async (force: boolean): Promise<FlushResult> => {
    if (running) return 'busy';
    running = true;
    try {
      // Withdraw first: counts the visitor's sharing took back are not "dropped unsent".
      withdrawIfOff();
      pruneNow();
      if (!sharing() || degraded) return 'idle';
      return await lock(prefix, async (): Promise<FlushResult> => {
        const due = duePeriods(readCounts(), readSends(), { current: currentPeriod(), now: now(), force }).filter(started);
        for (const period of due) {
          if (!(await sendPeriod(period))) break;
        }
        return 'done';
      });
    } catch (error) {
      log.warn('flush failed', error);
      return 'idle';
    } finally {
      running = false;
    }
  };

  /** Declared in the registry as one of these kinds, and not yet expired. */
  const declared = (name: string, types: readonly string[]): boolean => {
    const meta = Object.hasOwn(registry.metrics, name) ? registry.metrics[name] : undefined;
    return meta !== undefined && types.includes(meta.type) && meta.expires >= today();
  };

  const count = (name: string): void => {
    withdrawIfOff();
    writeCounts(record(readCounts(), { name, period: currentPeriod(), sharing: sharing(), event: { name, at: now(), page: page() } }));
  };

  /**
   * The word each once-a-day kind is counted with, right now. The time zone and the
   * browser's description are each read at most once, and only for a kind that needs them;
   * one that cannot be read counts as the word for "unknown" rather than not at all.
   */
  const wordsOfNow = (): ((type: OnceADayType) => string) => {
    let zone: string | undefined;
    let seen: Agent | undefined;
    const zoneNow = (): string => {
      if (zone === undefined) {
        try {
          zone = timeZone();
        } catch {
          zone = '';
        }
      }
      return zone;
    };
    const agentNow = (): Agent => {
      if (seen === undefined) {
        try {
          seen = agentOf(agent());
        } catch {
          seen = agentOf(NO_AGENT);
        }
      }
      return seen;
    };
    return (type) => {
      if (type === 'region') return regionOf(zoneNow());
      if (type === 'place') return placeOf(zoneNow());
      return agentNow()[type];
    };
  };
  /**
   * After any count: the first of a UTC day also counts each once-a-day kind the app
   * declares (region, place, browser, engine, system, device), under ONE day stamp. An
   * app that declares none keeps no stamp. A kind declared for the first time on a day
   * already stamped waits for the next day: an undercount, never a double count.
   */
  const countDay = (): void => {
    const names = ONCE_A_DAY_TYPES.flatMap((type) => {
      const name = Object.keys(registry.metrics).find((n) => declared(n, [type]));
      return name === undefined ? [] : [[name, type] as const];
    });
    if (names.length === 0) return;
    // A day first counted while sharing was off stayed on the device. If sharing is on
    // later that day it is counted once more, so the day is not missing from the totals.
    const on = sharing();
    const kept = `${today()} local`;
    const stamp = read(keys.day);
    if (stamp === today() || (!on && stamp === kept)) return;
    write(keys.day, on ? today() : kept);
    const wordOf = wordsOfNow();
    for (const [name, type] of names) count(`${name}__${wordOf(type)}`);
  };

  // The previous page lives in the tab's own storage. When that is missing or blocked,
  // pages are still counted and moves are not.
  const readPrevious = (): string | null => {
    try {
      return options.session?.getItem(keys.previous) ?? null;
    } catch {
      return null;
    }
  };
  /**
   * True only when the tab's storage now holds `id`. Storage that still answers but takes
   * no writes would otherwise pair every later page with one stale page.
   */
  const writePrevious = (id: string): boolean => {
    try {
      options.session?.setItem(keys.previous, id);
    } catch {
      return false;
    }
    return readPrevious() === id;
  };
  const forgetPrevious = (): void => {
    try {
      options.session?.removeItem(keys.previous);
    } catch {
      /* nothing was remembered there */
    }
  };

  const PAGE_PREFIX = 'page_';
  const time = (name: string, ms: number): void => {
    try {
      const bucket = timingBucket(ms);
      if (bucket === null || !declared(name, ['timing'])) {
        log.debug(`not recorded: ${name} is not a declared, unexpired timing, or ${ms} is not a duration`);
        return;
      }
      count(`${name}__${bucket}`);
      countDay();
    } catch (error) {
      log.warn('time failed', error);
    }
  };

  const nextReports = (counts: CountsLedger, sends: SendsLedger): NextReport[] =>
    duePeriods(counts, sends, { current: currentPeriod(), now: now(), force: true })
      .filter(started)
      .flatMap((period) => {
        const { flight } = openReport(counts, sends, { period, ticket: '' });
        if (flight === null) return [];
        return [{ v: 2 as const, app: registry.app, period, ticket: flight.ticket === '' ? null : flight.ticket, counts: flight.counts }];
      });

  return {
    record(name) {
      try {
        if (!declared(name, ['page', 'feature'])) {
          log.debug(`not recorded: ${name} is not a declared, unexpired page or feature`);
          return;
        }
        count(name);
        countDay();
      } catch (error) {
        log.warn('record failed', error);
      }
    },
    arrive(name, arrival = { type: 'navigate', fromSameSite: false }) {
      try {
        // Where the tab is now is remembered even for a page that is not counted, and
        // forgotten for a name that is not a page: the next move must not pair across it.
        const current = name.startsWith(PAGE_PREFIX) ? name.slice(PAGE_PREFIX.length) : null;
        const previous = readPrevious();
        const remembered = current !== null && writePrevious(current);
        if (!remembered) forgetPrevious();
        if (!declared(name, ['page'])) {
          log.debug(`not recorded: ${name} is not a declared, unexpired page`);
          return;
        }
        count(name);
        const move = current !== null && remembered ? moveFor({ previous, current, ...arrival }) : null;
        if (move !== null && declared(move, ['move'])) count(move);
        countDay();
      } catch (error) {
        log.warn('arrive failed', error);
      }
    },
    time,
    timer(name) {
      const from = elapsed();
      let stopped = false;
      return () => {
        if (stopped) return;
        stopped = true;
        time(name, elapsed() - from);
      };
    },
    flush: () => run(false),
    flushNow: () => run(true),
    stopSharing: withdraw,
    clear() {
      // This page's own copy first: it is what a later storage failure would fall back to.
      memory.clear();
      // Tried even on a page that has stopped storing: an earlier page's data may be there.
      try {
        options.storage.removeItem(keys.counts);
        options.storage.removeItem(keys.sends);
        options.storage.removeItem(keys.day);
      } catch {
        degraded = true;
      }
      forgetPrevious();
    },
    view() {
      withdrawIfOff();
      const counts = readCounts();
      const sends = readSends();
      const periods = knownPeriods(counts, sends).map((period): PeriodView => {
        const s = sends.periods[period];
        return {
          period,
          waiting: waiting(counts, sends, period),
          inFlight: s?.flight?.counts ?? {},
          sent: s?.sent ?? {},
          refused: s?.refused ?? {},
          why: s?.why ?? {},
          local: counts.periods[period]?.local ?? {},
        };
      });
      const on = sharing();
      return {
        app: registry.app,
        today: today(),
        sharing: on,
        storage: degraded ? 'unavailable' : 'ok',
        periods,
        next: on && !degraded ? nextReports(counts, sends) : [],
        last: sends.last,
        lastSentAt: sends.lastSentAt,
        lost: sends.lost,
        events: counts.events,
        previousPage: readPrevious(),
      };
    },
    start(target) {
      const first = run(false);
      target.addEventListener('visibilitychange', () => {
        if (target.visibilityState === 'visible') void run(false);
      });
      return first;
    },
  };
}
