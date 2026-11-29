// The ledger: per period, what was counted, what the receiver confirmed, and the one report
// awaiting an answer. Pure functions over two stored values, so that recording a count can
// never overwrite the state of a send (plan 2026-11-29-plan-tally-core.md § The ledger):
//
//   counts — written by `record`: what was counted with sharing on (`counted`) and off (`local`).
//   sends  — written only by the tab holding the send lock: `sent`, `refused`, `flight`.
//
// Nothing here reads a clock, storage or the network, and nothing edits its arguments.
import { LIMITS, addDays, parsePeriod } from './contract.js';
import type { Outcome } from './transport.js';

export type Counts = Readonly<Record<string, number>>;

/** One thing that happened, for the user's own eyes. Never sent. */
export interface LocalEvent {
  readonly name: string;
  readonly at: number;
  readonly page: string;
}

export interface CountsLedger {
  readonly v: 1;
  readonly periods: Readonly<Record<string, { readonly counted: Counts; readonly local: Counts }>>;
  readonly events: readonly LocalEvent[];
}

export interface Flight {
  readonly ticket: string;
  readonly counts: Counts;
}

export interface SendPeriod {
  readonly sent: Counts;
  /** Not added by the receiver, for good. */
  readonly refused: Counts;
  /** How many were refused for which reason. */
  readonly why: Counts;
  readonly flight: Flight | null;
}

export interface LastAttempt {
  readonly at: number;
  readonly period: string;
  readonly outcome: 'sent' | 'refused' | 'waiting';
  readonly reason?: string;
}

export interface SendsLedger {
  readonly v: 1;
  readonly periods: Readonly<Record<string, SendPeriod>>;
  /** When the receiver last confirmed a report, in ms. */
  readonly lastSentAt: number | null;
  /** Counts dropped unsent because their period passed the look-back. */
  readonly lost: number;
  readonly last: LastAttempt | null;
}

const MAX_EVENTS = 50;
const SEND_FLOOR_MS = 5 * 60_000;
const NO_COUNTS: Counts = {};
const NO_SENDS: SendPeriod = { sent: {}, refused: {}, why: {}, flight: null };

export const emptyCounts = (): CountsLedger => ({ v: 1, periods: {}, events: [] });
export const emptySends = (): SendsLedger => ({ v: 1, periods: {}, lastSentAt: null, lost: 0, last: null });

function parse<T extends { v: 1; periods: object }>(text: string | null, empty: () => T): T {
  if (text === null) return empty();
  try {
    const value = JSON.parse(text) as Partial<T> | null;
    const periods = value?.periods;
    const readable = value?.v === 1 && typeof periods === 'object' && periods !== null && !Array.isArray(periods);
    // Anything unreadable, or written by another version, starts empty. It is not "lost":
    // lost means counts this ledger knew were waiting.
    return readable ? { ...empty(), ...value } : empty();
  } catch {
    return empty();
  }
}

export const parseCounts = (text: string | null): CountsLedger => parse(text, emptyCounts);
export const parseSends = (text: string | null): SendsLedger => parse(text, emptySends);

const total = (counts: Counts): number => Object.values(counts).reduce((sum, n) => sum + n, 0);

/** `a + b`, name by name. */
const plus = (a: Counts, b: Counts): Counts =>
  Object.entries(b).reduce<Record<string, number>>((acc, [name, n]) => ({ ...acc, [name]: (acc[name] ?? 0) + n }), { ...a });

/** Only the names in `counts` that `keep` accepts. */
const pick = (counts: Counts, keep: (name: string) => boolean): Counts =>
  Object.fromEntries(Object.entries(counts).filter(([name]) => keep(name)));

/** Count one event: with sharing on it may be sent; with sharing off it is local for good. */
export function record(
  counts: CountsLedger,
  input: { readonly name: string; readonly period: string; readonly sharing: boolean; readonly event: LocalEvent },
): CountsLedger {
  const before = counts.periods[input.period] ?? { counted: NO_COUNTS, local: NO_COUNTS };
  const one = { [input.name]: 1 };
  const after = input.sharing
    ? { counted: plus(before.counted, one), local: before.local }
    : { counted: before.counted, local: plus(before.local, one) };
  return {
    ...counts,
    periods: { ...counts.periods, [input.period]: after },
    events: [...counts.events, input.event].slice(-MAX_EVENTS),
  };
}

/** Counted, not yet confirmed or refused, and not in the flight unless `withFlight`. */
function unsettled(counts: CountsLedger, sends: SendsLedger, period: string, withFlight: boolean): Counts {
  const counted = counts.periods[period]?.counted ?? NO_COUNTS;
  const s = sends.periods[period] ?? NO_SENDS;
  const flying = withFlight ? NO_COUNTS : (s.flight?.counts ?? NO_COUNTS);
  return Object.fromEntries(
    Object.entries(counted)
      .map(([name, n]) => [name, n - (s.sent[name] ?? 0) - (s.refused[name] ?? 0) - (flying[name] ?? 0)] as const)
      // A stale write from another tab can lower `counted` below what was sent; never negative.
      .filter(([, n]) => n > 0),
  );
}

/** What would go in the next new report for a period. */
export const waiting = (counts: CountsLedger, sends: SendsLedger, period: string): Counts =>
  unsettled(counts, sends, period, false);

/**
 * The report to post for a period: the one already in flight, unchanged (a retry is the same
 * report with the same ticket), or a new one holding what is waiting, within the contract's
 * caps. `flight` is null when there is nothing to send.
 */
export function openReport(
  counts: CountsLedger,
  sends: SendsLedger,
  input: { readonly period: string; readonly ticket: string },
): { readonly sends: SendsLedger; readonly flight: Flight | null } {
  const before = sends.periods[input.period] ?? NO_SENDS;
  if (before.flight !== null) return { sends, flight: before.flight };
  const capped = Object.entries(waiting(counts, sends, input.period))
    .slice(0, LIMITS.namesPerReport)
    .map(([name, n]) => [name, Math.min(n, LIMITS.countMax)] as const);
  if (capped.length === 0) return { sends, flight: null };
  const flight: Flight = { ticket: input.ticket, counts: Object.fromEntries(capped) };
  return { sends: { ...sends, periods: { ...sends.periods, [input.period]: { ...before, flight } } }, flight };
}

/** Where each of a settled flight's counts goes: sent, or refused under a reason. */
function split(flight: Flight, outcome: Outcome): { readonly sent: Counts; readonly refusedBy: Readonly<Record<string, Counts>> } {
  if (outcome.action === 'drop-and-show') return { sent: {}, refusedBy: { [outcome.reason ?? 'refused']: flight.counts } };
  if (outcome.discarded === true) return { sent: {}, refusedBy: { discarded: flight.counts } };
  const expired = outcome.dropped?.expired ?? [];
  const undeclared = outcome.dropped?.undeclared ?? [];
  return {
    sent: pick(flight.counts, (name) => !expired.includes(name) && !undeclared.includes(name)),
    refusedBy: {
      expired: pick(flight.counts, (name) => expired.includes(name)),
      undeclared: pick(flight.counts, (name) => undeclared.includes(name)),
    },
  };
}

/**
 * Apply the answer to a posted report. An answer for a ticket that is not the period's flight
 * (another tab settled it, sharing was turned off, the period was pruned) changes nothing.
 */
export function settle(
  sends: SendsLedger,
  input: { readonly period: string; readonly ticket: string; readonly outcome: Outcome; readonly now: number },
): SendsLedger {
  const before = sends.periods[input.period];
  if (before?.flight?.ticket !== input.ticket) return sends;
  const { period, outcome, now } = input;
  if (outcome.action === 'keep-and-retry') {
    return { ...sends, last: { at: now, period, outcome: 'waiting', ...(outcome.reason === undefined ? {} : { reason: outcome.reason }) } };
  }
  const { sent, refusedBy } = split(before.flight, outcome);
  const reasons = Object.entries(refusedBy).filter(([, counts]) => total(counts) > 0);
  const after: SendPeriod = {
    sent: plus(before.sent, sent),
    refused: reasons.reduce((acc, [, counts]) => plus(acc, counts), before.refused),
    why: plus(before.why, Object.fromEntries(reasons.map(([reason, counts]) => [reason, total(counts)]))),
    flight: null,
  };
  const confirmed = outcome.action === 'mark-sent';
  const nothingAdded = total(sent) === 0 && reasons.length > 0;
  const reason = reasons[0]?.[0];
  return {
    ...sends,
    periods: { ...sends.periods, [period]: after },
    lastSentAt: confirmed ? now : sends.lastSentAt,
    last: nothingAdded && reason !== undefined ? { at: now, period, outcome: 'refused', reason } : { at: now, period, outcome: 'sent' },
  };
}

/**
 * Remove every period whose last day is more than the look-back before `today` (and any
 * stored period name that is not a real period). What was still waiting or in flight there is
 * added to `lost`, so the page can say how many counts were dropped unsent.
 */
export function prune(
  counts: CountsLedger,
  sends: SendsLedger,
  today: string,
): { readonly counts: CountsLedger; readonly sends: SendsLedger } {
  const cutoff = addDays(today, -LIMITS.lookBackDays);
  const gone = (period: string): boolean => (parsePeriod(period)?.last ?? '') < cutoff;
  const lost = knownPeriods(counts, sends).filter(gone).reduce((sum, period) => sum + total(unsettled(counts, sends, period, true)), 0);
  const keep = <T>(all: Readonly<Record<string, T>>): Record<string, T> =>
    Object.fromEntries(Object.entries(all).filter(([period]) => !gone(period)));
  return {
    counts: { ...counts, periods: keep(counts.periods) },
    sends: { ...sends, periods: keep(sends.periods), lost: sends.lost + lost },
  };
}

/**
 * Sharing was turned off: everything waiting or in flight becomes local for good, and every
 * flight is cleared, so nothing counted so far is sent if sharing is turned on again
 * (contract § 5, "Sharing off").
 */
export function stopSharing(
  counts: CountsLedger,
  sends: SendsLedger,
): { readonly counts: CountsLedger; readonly sends: SendsLedger } {
  return {
    counts: {
      ...counts,
      periods: Object.fromEntries(
        Object.entries(counts.periods).map(([period, c]) => {
          const held = unsettled(counts, sends, period, true);
          const counted = Object.fromEntries(
            Object.entries(c.counted)
              .map(([name, n]) => [name, n - (held[name] ?? 0)] as const)
              .filter(([, n]) => n > 0),
          );
          return [period, { counted, local: plus(c.local, held) }];
        }),
      ),
    },
    sends: {
      ...sends,
      periods: Object.fromEntries(Object.entries(sends.periods).map(([period, s]) => [period, { ...s, flight: null }])),
    },
  };
}

/** Every period either stored value knows, once each, oldest first (by first day, then by name). */
export function knownPeriods(counts: CountsLedger, sends: SendsLedger): string[] {
  return [...new Set([...Object.keys(counts.periods), ...Object.keys(sends.periods)])]
    .map((period) => `${parsePeriod(period)?.first ?? ''} ${period}`)
    .sort()
    .map((keyed) => keyed.slice(keyed.indexOf(' ') + 1));
}

/**
 * The periods to send now, oldest first: any with something waiting or in flight, except that
 * the current period is held until five minutes after the last confirmed send. `force` (the
 * user's own button) skips the five minutes. A last send dated in the future — a device clock
 * that was set back — holds nothing.
 */
export function duePeriods(
  counts: CountsLedger,
  sends: SendsLedger,
  input: { readonly current: string; readonly now: number; readonly force: boolean },
): string[] {
  const since = sends.lastSentAt === null ? null : input.now - sends.lastSentAt;
  const held = !input.force && since !== null && since >= 0 && since < SEND_FLOOR_MS;
  return knownPeriods(counts, sends)
    .filter((period) => total(unsettled(counts, sends, period, true)) > 0)
    .filter((period) => !(held && period === input.current));
}
