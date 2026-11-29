// The ledger: what was counted, what the receiver confirmed, and the one report in flight.
// Pure functions over two stored values (plan 2026-11-29-plan-tally-core.md § The ledger).
// Inputs are deep-frozen, so an operation that edits its argument throws here.
import { describe, it, expect } from 'vitest';
import {
  emptyCounts,
  emptySends,
  parseCounts,
  parseSends,
  record,
  waiting,
  openReport,
  settle,
  prune,
  stopSharing,
  duePeriods,
  type CountsLedger,
  type SendsLedger,
} from '../../src/tally/ledger';

const D = '2026-11-29';
const T1 = 'A'.repeat(22);
const T2 = 'B'.repeat(22);
const NOW = Date.UTC(2026, 10, 29, 12);

function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

const rec = (c: CountsLedger, name: string, n = 1, period = D, sharing = true): CountsLedger =>
  Array.from({ length: n }).reduce<CountsLedger>(
    (acc) => freeze(record(acc, { name, period, sharing, event: { name, at: NOW, page: '/x' } })),
    c,
  );

const fresh = (): { c: CountsLedger; s: SendsLedger } => ({ c: freeze(emptyCounts()), s: freeze(emptySends()) });

/** Open, and settle as sent, in one step. */
const sendAll = (c: CountsLedger, s: SendsLedger, ticket: string, period = D): SendsLedger => {
  const opened = openReport(c, s, { period, ticket });
  return freeze(settle(freeze(opened.sends), { period, ticket, outcome: { action: 'mark-sent' }, now: NOW }));
};

describe('record', () => {
  it('counts under the period given, and keeps sharing-off counts apart', () => {
    let { c } = fresh();
    c = rec(c, 'page_home', 2);
    c = rec(c, 'page_home', 1, D, false);
    c = rec(c, 'page_home', 1, '2026-11-30');
    expect(c.periods[D]).toEqual({ counted: { page_home: 2 }, local: { page_home: 1 } });
    expect(c.periods['2026-11-30']).toEqual({ counted: { page_home: 1 }, local: {} });
  });

  it('keeps only the last 50 events, newest last', () => {
    let { c } = fresh();
    for (let i = 0; i < 60; i += 1) {
      c = freeze(record(c, { name: 'page_home', period: D, sharing: true, event: { name: 'page_home', at: i, page: '/x' } }));
    }
    expect(c.events).toHaveLength(50);
    expect(c.events[0]?.at).toBe(10);
    expect(c.events[49]?.at).toBe(59);
  });
});

describe('openReport and settle', () => {
  it('the first report carries everything; the second only the difference', () => {
    let { c, s } = fresh();
    c = rec(c, 'page_home', 3);
    const first = openReport(c, s, { period: D, ticket: T1 });
    expect(first.flight).toEqual({ ticket: T1, counts: { page_home: 3 } });
    s = freeze(settle(freeze(first.sends), { period: D, ticket: T1, outcome: { action: 'mark-sent' }, now: NOW }));
    expect(s.periods[D]).toEqual({ sent: { page_home: 3 }, refused: {}, why: {}, flight: null });
    expect(s.lastSentAt).toBe(NOW);
    c = rec(c, 'page_home', 1);
    c = rec(c, 'page_guide', 2);
    expect(openReport(c, s, { period: D, ticket: T2 }).flight).toEqual({ ticket: T2, counts: { page_home: 1, page_guide: 2 } });
  });

  it('opens nothing when nothing is waiting, and leaves the ledger as it was', () => {
    const { c, s } = fresh();
    const opened = openReport(c, s, { period: D, ticket: T1 });
    expect(opened.flight).toBeNull();
    expect(opened.sends).toEqual(s);
    const c2 = rec(c, 'page_home', 2);
    const s2 = sendAll(c2, s, T1);
    expect(openReport(c2, s2, { period: D, ticket: T2 }).flight).toBeNull();
  });

  it('a retry is the same report: same ticket, same counts, whatever was recorded since', () => {
    let { c, s } = fresh();
    c = rec(c, 'page_home', 3);
    s = freeze(openReport(c, s, { period: D, ticket: T1 }).sends);
    c = rec(c, 'page_home', 5);
    const again = openReport(c, s, { period: D, ticket: T2 });
    expect(again.flight).toEqual({ ticket: T1, counts: { page_home: 3 } });
    expect(waiting(c, s, D)).toEqual({ page_home: 5 });
    const settled = freeze(settle(freeze(again.sends), { period: D, ticket: T1, outcome: { action: 'mark-sent' }, now: NOW }));
    expect(openReport(c, settled, { period: D, ticket: T2 }).flight).toEqual({ ticket: T2, counts: { page_home: 5 } });
  });

  it('a reply for another ticket, or for no flight, changes nothing at all', () => {
    let { c, s } = fresh();
    c = rec(c, 'page_home', 3);
    for (const action of ['mark-sent', 'drop-and-show', 'keep-and-retry'] as const) {
      expect(settle(s, { period: D, ticket: T1, outcome: { action }, now: NOW }), `no flight, ${action}`).toEqual(s);
    }
    s = freeze(openReport(c, s, { period: D, ticket: T1 }).sends);
    for (const action of ['mark-sent', 'drop-and-show', 'keep-and-retry'] as const) {
      expect(settle(s, { period: D, ticket: T2, outcome: { action, reason: 'x' }, now: NOW }), action).toEqual(s);
    }
  });

  it('keep-and-retry leaves the flight, records the attempt, and does not count as a send', () => {
    let { c, s } = fresh();
    c = rec(c, 'page_home', 3);
    s = freeze(openReport(c, s, { period: D, ticket: T1 }).sends);
    const kept = settle(s, { period: D, ticket: T1, outcome: { action: 'keep-and-retry', reason: 'no reply' }, now: NOW });
    expect(kept.periods[D]?.flight).toEqual({ ticket: T1, counts: { page_home: 3 } });
    expect(kept.lastSentAt).toBeNull();
    expect(kept.last).toEqual({ at: NOW, period: D, outcome: 'waiting', reason: 'no reply' });
  });

  it('a refusal for good moves the counts to refused with the reason, and never reopens them', () => {
    let { c, s } = fresh();
    c = rec(c, 'page_home', 3);
    c = rec(c, 'page_guide', 1);
    s = freeze(openReport(c, s, { period: D, ticket: T1 }).sends);
    s = freeze(settle(s, { period: D, ticket: T1, outcome: { action: 'drop-and-show', reason: 'too_old' }, now: NOW }));
    expect(s.periods[D]).toEqual({ sent: {}, refused: { page_home: 3, page_guide: 1 }, why: { too_old: 4 }, flight: null });
    expect(s.lastSentAt).toBeNull();
    expect(s.last).toEqual({ at: NOW, period: D, outcome: 'refused', reason: 'too_old' });
    expect(openReport(c, s, { period: D, ticket: T2 }).flight).toBeNull();
    expect(waiting(c, s, D)).toEqual({});
  });

  it('a 200 that drops names shows them as not added, with which reason, and the rest as sent', () => {
    let { c, s } = fresh();
    c = rec(c, 'page_home', 2);
    c = rec(c, 'page_old', 4);
    c = rec(c, 'page_new', 1);
    s = freeze(openReport(c, s, { period: D, ticket: T1 }).sends);
    s = freeze(settle(s, {
      period: D,
      ticket: T1,
      outcome: { action: 'mark-sent', dropped: { undeclared: ['page_new'], expired: ['page_old'] } },
      now: NOW,
    }));
    expect(s.periods[D]).toEqual({
      sent: { page_home: 2 },
      refused: { page_old: 4, page_new: 1 },
      why: { expired: 4, undeclared: 1 },
      flight: null,
    });
    expect(s.last).toEqual({ at: NOW, period: D, outcome: 'sent' });
    expect(s.lastSentAt).toBe(NOW);
  });

  it('a refusal that gives no reason is still recorded as refused', () => {
    let { c, s } = fresh();
    c = rec(c, 'page_home', 2);
    s = freeze(openReport(c, s, { period: D, ticket: T1 }).sends);
    s = freeze(settle(s, { period: D, ticket: T1, outcome: { action: 'drop-and-show' }, now: NOW }));
    expect(s.periods[D]?.why).toEqual({ refused: 2 });
    expect(s.last).toEqual({ at: NOW, period: D, outcome: 'refused', reason: 'refused' });
  });

  it('a discarded report is shown whole as not added', () => {
    let { c, s } = fresh();
    c = rec(c, 'page_home', 2);
    s = freeze(openReport(c, s, { period: D, ticket: T1 }).sends);
    s = freeze(settle(s, { period: D, ticket: T1, outcome: { action: 'mark-sent', discarded: true }, now: NOW }));
    expect(s.periods[D]).toEqual({ sent: {}, refused: { page_home: 2 }, why: { discarded: 2 }, flight: null });
    expect(s.last).toEqual({ at: NOW, period: D, outcome: 'refused', reason: 'discarded' });
  });

  it('reasons add up across refusals in one period', () => {
    let { c, s } = fresh();
    c = rec(c, 'page_home', 1);
    s = freeze(openReport(c, s, { period: D, ticket: T1 }).sends);
    s = freeze(settle(s, { period: D, ticket: T1, outcome: { action: 'drop-and-show', reason: 'origin' }, now: NOW }));
    c = rec(c, 'page_home', 2);
    s = freeze(openReport(c, s, { period: D, ticket: T2 }).sends);
    s = freeze(settle(s, { period: D, ticket: T2, outcome: { action: 'drop-and-show', reason: 'origin' }, now: NOW }));
    expect(s.periods[D]?.why).toEqual({ origin: 3 });
    expect(s.periods[D]?.refused).toEqual({ page_home: 3 });
  });

  it('1001 of one name sends 1000, then 1', () => {
    let { c, s } = fresh();
    c = freeze({ ...c, periods: { [D]: { counted: { page_home: 1001 }, local: {} } } });
    const first = openReport(c, s, { period: D, ticket: T1 });
    expect(first.flight?.counts).toEqual({ page_home: 1000 });
    s = freeze(settle(freeze(first.sends), { period: D, ticket: T1, outcome: { action: 'mark-sent' }, now: NOW }));
    expect(openReport(c, s, { period: D, ticket: T2 }).flight?.counts).toEqual({ page_home: 1 });
  });

  it('exactly 1000 of one name goes in one report', () => {
    const { s } = fresh();
    const c = freeze({ ...emptyCounts(), periods: { [D]: { counted: { page_home: 1000 }, local: {} } } });
    const s2 = sendAll(c, s, T1);
    expect(s2.periods[D]?.sent).toEqual({ page_home: 1000 });
    expect(waiting(c, s2, D)).toEqual({});
  });

  it('513 names send 512, then 1; exactly 512 go at once', () => {
    const names = (n: number): Record<string, number> =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`page_n${i}`, 1]));
    let { s } = fresh();
    const c = freeze({ ...emptyCounts(), periods: { [D]: { counted: names(513), local: {} } } });
    const first = openReport(c, s, { period: D, ticket: T1 });
    expect(Object.keys(first.flight?.counts ?? {})).toHaveLength(512);
    s = freeze(settle(freeze(first.sends), { period: D, ticket: T1, outcome: { action: 'mark-sent' }, now: NOW }));
    expect(Object.keys(openReport(c, s, { period: D, ticket: T2 }).flight?.counts ?? {})).toHaveLength(1);
    const c512 = freeze({ ...emptyCounts(), periods: { [D]: { counted: names(512), local: {} } } });
    expect(Object.keys(openReport(c512, emptySends(), { period: D, ticket: T1 }).flight?.counts ?? {})).toHaveLength(512);
  });

  it('counts recorded while sharing was off never appear in any report', () => {
    let { c } = fresh();
    const { s } = fresh();
    c = rec(c, 'page_home', 4, D, false);
    expect(openReport(c, s, { period: D, ticket: T1 }).flight).toBeNull();
    c = rec(c, 'page_home', 1);
    expect(openReport(c, s, { period: D, ticket: T1 }).flight?.counts).toEqual({ page_home: 1 });
  });

  it('waiting never goes below zero when a stale write lowered what was counted', () => {
    let { c, s } = fresh();
    c = rec(c, 'page_home', 5);
    s = sendAll(c, s, T1);
    const stale = freeze({ ...c, periods: { [D]: { counted: { page_home: 4 }, local: {} } } });
    expect(waiting(stale, s, D)).toEqual({});
    expect(openReport(stale, s, { period: D, ticket: T2 }).flight).toBeNull();
  });
});

describe('prune', () => {
  const TODAY = '2026-11-29';
  const withPeriod = (period: string): { c: CountsLedger; s: SendsLedger } => {
    let { c, s } = fresh();
    c = rec(c, 'page_home', 5, period);
    c = rec(c, 'page_home', 9, period, false);
    const opened = openReport(c, s, { period, ticket: T1 });
    s = freeze(settle(freeze(opened.sends), { period, ticket: T1, outcome: { action: 'mark-sent' }, now: NOW }));
    c = rec(c, 'page_home', 2, period);
    s = freeze(openReport(c, s, { period, ticket: T2 }).sends);
    c = rec(c, 'page_home', 1, period);
    return { c, s };
  };

  it.each([
    ['2026-10-25', true, 'a day exactly 35 days back'],
    ['2026-10-24', false, 'a day 36 days back'],
    ['2026-W43', true, 'a week ending exactly 35 days back'],
    ['2026-W42', false, 'a week ending 42 days back'],
    ['2026-10', true, 'a month ending 29 days back'],
    ['2026-09', false, 'a month ending 60 days back'],
  ])('%s is kept: %s (%s)', (period, kept, why) => {
    const { c, s } = withPeriod(period);
    const out = prune(c, s, TODAY);
    expect(period in out.counts.periods, why).toBe(kept);
    expect(period in out.sends.periods).toBe(kept);
    // 8 counted with sharing on, 5 confirmed: 2 in flight and 1 waiting are lost. The 9
    // counted with sharing off were never going anywhere and are not "lost".
    expect(out.sends.lost).toBe(kept ? 0 : 3);
  });

  it('adds to what was already lost, and leaves other periods alone', () => {
    const old = withPeriod('2026-10-24');
    const c = rec(old.c, 'page_home', 1, TODAY);
    const s = freeze({ ...old.s, lost: 10 });
    const out = prune(c, s, TODAY);
    expect(out.sends.lost).toBe(13);
    expect(out.counts.periods[TODAY]).toEqual({ counted: { page_home: 1 }, local: {} });
  });

  it('a late reply for a pruned flight changes nothing', () => {
    const { c, s } = withPeriod('2026-10-24');
    const pruned = freeze(prune(c, s, TODAY).sends);
    expect(settle(pruned, { period: '2026-10-24', ticket: T2, outcome: { action: 'mark-sent' }, now: NOW })).toEqual(pruned);
  });

  it('drops a stored period name that is not a real period rather than keeping it forever', () => {
    const c = freeze({ ...emptyCounts(), periods: { nonsense: { counted: { page_home: 2 }, local: {} } } });
    const out = prune(c, emptySends(), TODAY);
    expect(out.counts.periods).toEqual({});
    expect(out.sends.lost).toBe(2);
  });
});

describe('stopSharing', () => {
  it('moves what is waiting and in flight to local, clears the flight, keeps what was sent', () => {
    let { c, s } = fresh();
    c = rec(c, 'page_home', 5);
    s = sendAll(c, s, T1);
    c = rec(c, 'page_home', 2);
    s = freeze(openReport(c, s, { period: D, ticket: T2 }).sends);
    c = rec(c, 'page_home', 1);
    c = rec(c, 'page_guide', 4, '2026-11-28');
    const out = stopSharing(c, s);
    expect(out.counts.periods[D]).toEqual({ counted: { page_home: 5 }, local: { page_home: 3 } });
    expect(out.counts.periods['2026-11-28']).toEqual({ counted: {}, local: { page_guide: 4 } });
    expect(out.sends.periods[D]?.flight).toBeNull();
    expect(out.sends.periods[D]?.sent).toEqual({ page_home: 5 });
    expect(waiting(out.counts, out.sends, D)).toEqual({});
    expect(openReport(out.counts, out.sends, { period: '2026-11-28', ticket: T1 }).flight).toBeNull();
    // A reply for the cleared flight is ignored.
    expect(settle(freeze(out.sends), { period: D, ticket: T2, outcome: { action: 'mark-sent' }, now: NOW })).toEqual(out.sends);
  });
});

describe('duePeriods', () => {
  const FIVE = 5 * 60_000;
  const base = (): { c: CountsLedger; s: SendsLedger } => {
    let { c } = fresh();
    const { s } = fresh();
    c = rec(c, 'page_home', 1, '2026-11-27');
    c = rec(c, 'page_home', 1, D);
    c = rec(c, 'page_home', 1, '2026-11-28');
    c = rec(c, 'page_home', 1, '2026-11-26', false);
    return { c, s };
  };

  it('lists periods with something to send, oldest first, and skips one with only local counts', () => {
    const { c, s } = base();
    expect(duePeriods(c, s, { current: D, now: NOW, force: false })).toEqual(['2026-11-27', '2026-11-28', D]);
  });

  it('holds the current period for five minutes after a confirmed send, and not an older one', () => {
    const { c, s } = base();
    const at = (ms: number): string[] => duePeriods(c, freeze({ ...s, lastSentAt: NOW }), { current: D, now: NOW + ms, force: false });
    expect(at(0)).toEqual(['2026-11-27', '2026-11-28']);
    expect(at(FIVE - 1)).toEqual(['2026-11-27', '2026-11-28']);
    expect(at(FIVE)).toEqual(['2026-11-27', '2026-11-28', D]);
  });

  it('force skips the five minutes and nothing else', () => {
    const { c, s } = base();
    const out = duePeriods(c, freeze({ ...s, lastSentAt: NOW }), { current: D, now: NOW + 1, force: true });
    expect(out).toEqual(['2026-11-27', '2026-11-28', D]);
  });

  it('a last send dated in the future (a clock set back) does not hold anything', () => {
    const { c, s } = base();
    const out = duePeriods(c, freeze({ ...s, lastSentAt: NOW + 86_400_000 }), { current: D, now: NOW, force: false });
    expect(out).toContain(D);
  });

  it('includes a period that has only a flight left', () => {
    let { c, s } = fresh();
    c = rec(c, 'page_home', 1, '2026-11-28');
    s = freeze(openReport(c, s, { period: '2026-11-28', ticket: T1 }).sends);
    expect(duePeriods(c, s, { current: D, now: NOW, force: false })).toEqual(['2026-11-28']);
  });

  it('orders a week and a month by their first day among days', () => {
    let { c } = fresh();
    const { s } = fresh();
    c = rec(c, 'page_home', 1, '2026-11-25');
    c = rec(c, 'page_home', 1, '2026-W48');
    c = rec(c, 'page_home', 1, '2026-11');
    expect(duePeriods(c, s, { current: 'x', now: NOW, force: false })).toEqual(['2026-11', '2026-W48', '2026-11-25']);
  });

  it('orders periods that start on the same day by name, the same way every time', () => {
    let { c } = fresh();
    const { s } = fresh();
    c = rec(c, 'page_home', 1, '2026-W49'); // starts Monday 30 November
    c = rec(c, 'page_home', 1, '2026-11-30');
    c = rec(c, 'page_home', 1, '2026-12'); // starts 1 December
    c = rec(c, 'page_home', 1, '2026-12-01');
    expect(duePeriods(c, s, { current: 'x', now: NOW, force: false })).toEqual(['2026-11-30', '2026-W49', '2026-12', '2026-12-01']);
  });
});

describe('reading what is stored', () => {
  it('round-trips through JSON', () => {
    let { c, s } = fresh();
    c = rec(c, 'page_home', 3);
    s = freeze(openReport(c, s, { period: D, ticket: T1 }).sends);
    expect(parseCounts(JSON.stringify(c))).toEqual(c);
    expect(parseSends(JSON.stringify(s))).toEqual(s);
  });

  it.each([null, '', 'not json', '[]', 'null', '42', '{"v":2,"periods":{}}', '{"v":1}', '{"v":1,"periods":[]}', '{"v":1,"periods":null}', '{"v":1,"periods":"x"}', '{"v":1,"periods":7}'])(
    'starts empty from %j, and calls nothing lost',
    (text) => {
      expect(parseCounts(text)).toEqual(emptyCounts());
      expect(parseSends(text)).toEqual(emptySends());
      expect(parseSends(text).lost).toBe(0);
    },
  );
});
