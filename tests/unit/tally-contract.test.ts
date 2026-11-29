// The contract as a function, checked against the hand-written cases. Every expected value
// here comes from tests/fixtures/tally/v2/fixtures.json or is written out below by hand;
// none is produced by the code under test.
import { describe, it, expect } from 'vitest';
import { judgeReport, addDays, isoWeekOfDay, parsePeriod, periodOf, expandRegistry, checkShape } from 'croft-pwa/tally';
import { loadFixtures, loadRegistries, rawBodyOf, type FixtureCase } from './tally-fixtures';

const fx = loadFixtures();
const registries = loadRegistries(fx);

function run(c: FixtureCase): ReturnType<typeof judgeReport> {
  return judgeReport({
    today: c.today,
    origin: c.origin,
    raw: rawBodyOf(c),
    registries,
    state: {
      seenTickets: c.state?.seen_tickets ?? [],
      accept: c.state?.accept ?? true,
      rateLimited: c.state?.rate_limited ?? false,
    },
  });
}

const sorted = (rows: readonly (readonly [string, string, string, number])[]): string[] =>
  rows.map((r) => r.join('|')).sort();

describe('judgeReport gives every hand-written case its expected answer', () => {
  it('runs the whole file (a filtered or empty load cannot pass)', () => {
    expect(fx.cases.length).toBe(88);
    expect(Object.keys(registries).sort()).toEqual(['example', 'exmonth', 'exweek']);
  });

  it.each(fx.cases.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const out = run(c);
    expect(out.status).toBe(c.expect.status);
    if (c.expect.reply !== undefined) expect(out.reply).toEqual(c.expect.reply);
    if (c.expect.reply_includes !== undefined) {
      expect(out.reply).toMatchObject(c.expect.reply_includes);
      const dropped = (out.reply as { dropped?: { undeclared: string[] } }).dropped;
      expect(dropped?.undeclared.length).toBe(c.expect.dropped_undeclared_count);
    }
    expect(sorted(out.totals)).toEqual(sorted(c.expect.totals));
  });

  it('adds nothing whenever it refuses', () => {
    const refused = fx.cases.filter((c) => c.expect.status !== 200);
    expect(refused.length).toBeGreaterThan(20);
    for (const c of refused) expect(run(c).totals, c.id).toEqual([]);
  });
});

describe('isoWeekOfDay', () => {
  const table = fx.client_cases['iso_week_of_day'] as [string, string][];
  it.each(table)('%s is in %s', (day, week) => {
    expect(isoWeekOfDay(day)).toBe(week);
  });
});

describe('day arithmetic refuses a day that does not exist', () => {
  it('isoWeekOfDay throws rather than naming a week for 30 February', () => {
    expect(() => isoWeekOfDay('2026-02-30')).toThrow('not a real UTC day: 2026-02-30');
  });
  it('addDays moves across a month and a year end, and throws on an unreal day', () => {
    expect(addDays('2026-11-29', -35)).toBe('2026-10-25');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(() => addDays('2026-13-01', 1)).toThrow('not a real UTC day: 2026-13-01');
  });
});

describe('periodOf names the period a day belongs to, at each grain', () => {
  it.each([
    ['2026-11-29', 'day', '2026-11-29'],
    ['2026-11-29', 'week', '2026-W48'],
    ['2026-11-30', 'week', '2026-W49'],
    ['2027-01-03', 'week', '2026-W53'],
    ['2026-11-29', 'month', '2026-11'],
    ['2026-12-01', 'month', '2026-12'],
  ] as const)('%s at %s grain is %s', (day, grain, period) => {
    expect(periodOf(day, grain)).toBe(period);
  });
  it('throws on a day that does not exist, at every grain', () => {
    for (const grain of ['day', 'week', 'month'] as const) {
      expect(() => periodOf('2026-02-30', grain), grain).toThrow('not a real UTC day');
    }
  });
});

describe('parsePeriod accepts only real calendar values', () => {
  it('gives the first and last day of each kind', () => {
    expect(parsePeriod('2026-11-29')).toEqual({ kind: 'day', first: '2026-11-29', last: '2026-11-29' });
    expect(parsePeriod('2026-W48')).toEqual({ kind: 'week', first: '2026-11-23', last: '2026-11-29' });
    expect(parsePeriod('2026-W53')).toEqual({ kind: 'week', first: '2026-12-28', last: '2027-01-03' });
    expect(parsePeriod('2026-W01')).toEqual({ kind: 'week', first: '2025-12-29', last: '2026-01-04' });
    expect(parsePeriod('2026-02')).toEqual({ kind: 'month', first: '2026-02-01', last: '2026-02-28' });
    expect(parsePeriod('2024-02')).toEqual({ kind: 'month', first: '2024-02-01', last: '2024-02-29' });
    expect(parsePeriod('2026-12')).toEqual({ kind: 'month', first: '2026-12-01', last: '2026-12-31' });
    // Years 0000–0099 are real years, not 1900 + year.
    expect(parsePeriod('0050-01-01')).toEqual({ kind: 'day', first: '0050-01-01', last: '0050-01-01' });
    expect(parsePeriod('0050-02')).toEqual({ kind: 'month', first: '0050-02-01', last: '0050-02-28' });
    expect(parsePeriod('0004-02-29')?.kind).toBe('day');
    expect(parsePeriod('0099-12-31')?.last).toBe('0099-12-31');
  });

  it('knows leap days', () => {
    expect(parsePeriod('2024-02-29')?.kind).toBe('day');
    expect(parsePeriod('2025-02-29')).toBeNull();
    expect(parsePeriod('2100-02-29')).toBeNull();
    expect(parsePeriod('2000-02-29')?.kind).toBe('day');
  });

  it.each([
    '2026-11-31', '2026-00-10', '2026-13-01', '2026-11-00', '2026-13', '2026-00', '2026-W00',
    '2026-W54', '2027-W53', '2026-W1', '2026-1-01', '2026-11-29T00:00:00Z', ' 2026-11-29',
    '2026-11-29 ', '26-11-29', '', '2026', 'yesterday', '+2026-11-29', '-2026-11-29',
    '\uff12\uff10\uff12\uff16-11-29', '2026-W48 ', '+2026-11',
  ])('refuses %j', (bad) => {
    expect(parsePeriod(bad)).toBeNull();
  });
});

describe('expandRegistry turns declared names into the names allowed on the wire', () => {
  // Built inside each test, not while the file is collected, so a broken expansion fails a
  // test rather than passing unseen.
  const expand = (): ReadonlyMap<string, string> => {
    const example = registries['example'];
    if (example === undefined) throw new Error('the example registry did not load');
    return expandRegistry(example);
  };
  it('keeps pages, features and moves as declared', () => {
    const names = expand();
    expect(names.get('page_home')).toBe('2027-12-31');
    expect(names.get('nav_recipe__to__meals')).toBe('2027-12-31');
    expect(names.get('page_old')).toBe('2026-06-30');
  });
  it('gives a timing its seven buckets and not its bare name', () => {
    const fcp = [...expand().keys()].filter((n) => n.startsWith('time_fcp'));
    expect(fcp.sort()).toEqual([
      'time_fcp__gt_8000', 'time_fcp__le_1000', 'time_fcp__le_2000', 'time_fcp__le_250',
      'time_fcp__le_4000', 'time_fcp__le_500', 'time_fcp__le_8000',
    ]);
  });
  it('gives the region counter its six regions and not its bare name', () => {
    const regions = [...expand().keys()].filter((n) => n.startsWith('active_day'));
    expect(regions.sort()).toEqual([
      'active_day__africa', 'active_day__americas', 'active_day__asia', 'active_day__europe',
      'active_day__other', 'active_day__pacific',
    ]);
  });
  it('counts 6 plain names, 2 timings of 7 and 1 region of 6', () => {
    expect(expand().size).toBe(6 + 14 + 6);
  });
});

describe('checkShape is the part a sender can check before sending', () => {
  const good = { v: 2, app: 'example', period: '2026-11-29', ticket: 'A'.repeat(22), counts: { page_home: 1 } };
  it('passes a well-formed report and hands it back typed', () => {
    expect(checkShape(good, '2026-11-29')).toEqual({ ok: true, report: good });
  });
  it.each([
    [{ ...good, v: 1 }, 'malformed'],
    [{ ...good, extra: 1 }, 'malformed'],
    [{ ...good, app: 5 }, 'malformed'],
    [{ ...good, period: 20261129 }, 'malformed'],
    [{ ...good, counts: null }, 'malformed'],
    [{ ...good, counts: 'page_home' }, 'malformed'],
    [{ ...good, ticket: 'short' }, 'ticket'],
    [{ ...good, ticket: 'A'.repeat(23) }, 'ticket'],
    [{ ...good, ticket: `${'A'.repeat(22)}!` }, 'ticket'],
    [{ ...good, ticket: `!${'A'.repeat(22)}` }, 'ticket'],
    [{ ...good, ticket: `${'A'.repeat(21)}=` }, 'ticket'],
    [{ ...good, period: '2026-11-31' }, 'period'],
    [{ ...good, period: '2026-10-24' }, 'too_old'],
    [{ ...good, period: '2026-12-01' }, 'future'],
    [{ ...good, counts: {} }, 'names'],
    [{ ...good, counts: { page_home: 0 } }, 'count_or_name'],
    [{ ...good, counts: { page_home: 1001 } }, 'count_or_name'],
    [{ ...good, counts: { 'Page': 1 } }, 'count_or_name'],
    [{ ...good, counts: { page__: 1 } }, 'count_or_name'],
    [{ ...good, counts: { _page: 1 } }, 'count_or_name'],
    [{ ...good, counts: { page___x: 1 } }, 'count_or_name'],
  ])('refuses %j as %s', (value, reason) => {
    expect(checkShape(value, '2026-11-29')).toEqual({ ok: false, reason });
  });
});
