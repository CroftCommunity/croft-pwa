// createTally: what an app calls. It joins the ledger, a transport and the app's own registry,
// storage, clock and sharing switch. Nothing happens when this module is imported; every use
// re-reads storage (plan 2026-11-29-plan-tally-core.md).
import { addDays, checkShape, parsePeriod, periodOf, type Report, type TallyRegistry } from './contract.js';
import {
  duePeriods,
  emptyCounts,
  emptySends,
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
export type Recordable<R extends TallyRegistry> = {
  [K in keyof R['metrics']]: string extends R['metrics'][K]['type']
    ? K
    : R['metrics'][K]['type'] extends 'page' | 'feature'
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
}

export type FlushResult = 'done' | 'busy' | 'idle';

export interface Tally<R extends TallyRegistry = TallyRegistry> {
  /** Count one use of a declared page or feature. Never throws into the page. */
  record(name: Recordable<R>): void;
  /** Send what is due, if sharing is on. */
  flush(): Promise<FlushResult>;
  /** The user's own button: as `flush`, without the five-minute wait. */
  flushNow(): Promise<FlushResult>;
  /** Call when the user turns sharing off: nothing counted so far will be sent. */
  stopSharing(): void;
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

export function createTally<const R extends TallyRegistry>(options: TallyOptions<R>): Tally<R> {
  const { registry, transport, sharing } = options;
  const now = options.now ?? (() => Date.now());
  const makeTicket = options.makeTicket ?? randomTicket;
  const lock = options.lock ?? webLock;
  const log = options.log ?? consoleLogger;
  const page = options.page ?? (() => '');
  const keys = { counts: `tally:${registry.app}:counts`, sends: `tally:${registry.app}:sends` };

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
    if (pruned.sends.lost === sends.lost) return;
    log.info(`dropped ${pruned.sends.lost - sends.lost} counts unsent: their period is more than 35 days old`);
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
    writeSends(settle(readSends(), { period, ticket, outcome, now: now() }));
    if (outcome.action === 'drop-and-show') log.warn(`report for ${period} refused: ${outcome.reason ?? 'refused'}`, counts);
    else log.debug(`report for ${period}: ${outcome.action}${outcome.reason === undefined ? '' : ` (${outcome.reason})`}`);
    return outcome.action !== 'keep-and-retry';
  };

  let running = false;
  const run = async (force: boolean): Promise<FlushResult> => {
    if (running) return 'busy';
    running = true;
    try {
      pruneNow();
      if (!sharing() || degraded) return 'idle';
      return await lock(`tally:${registry.app}`, async (): Promise<FlushResult> => {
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

  const recordable = (name: string): boolean => {
    const meta = registry.metrics[name];
    return meta !== undefined && (meta.type === 'page' || meta.type === 'feature') && meta.expires >= today();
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
        if (!recordable(name)) {
          log.debug(`not recorded: ${name} is not a declared, unexpired page or feature`);
          return;
        }
        const at = now();
        writeCounts(record(readCounts(), { name, period: currentPeriod(), sharing: sharing(), event: { name, at, page: page() } }));
      } catch (error) {
        log.warn('record failed', error);
      }
    },
    flush: () => run(false),
    flushNow: () => run(true),
    stopSharing() {
      const stopped = stopSharing(readCounts(), readSends());
      writeCounts(stopped.counts);
      writeSends(stopped.sends);
    },
    view() {
      const counts = readCounts();
      const sends = readSends();
      const firstDay = (period: string): string => parsePeriod(period)?.first ?? '';
      const periods = [...new Set([...Object.keys(counts.periods), ...Object.keys(sends.periods)])]
        .sort((a, b) => (firstDay(a) < firstDay(b) ? -1 : firstDay(a) > firstDay(b) ? 1 : 0))
        .map((period): PeriodView => {
          const s = sends.periods[period] ?? emptySends().periods[period];
          return {
            period,
            waiting: waiting(counts, sends, period),
            inFlight: s?.flight?.counts ?? {},
            sent: s?.sent ?? {},
            refused: s?.refused ?? {},
            why: s?.why ?? {},
            local: (counts.periods[period] ?? emptyCounts().periods[period])?.local ?? {},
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
