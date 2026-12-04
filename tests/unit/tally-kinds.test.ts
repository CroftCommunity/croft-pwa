// The three kinds of counter beyond pages and features, as pure rules
// (docs/TALLY-CONTRACT.md § 2; plan 2026-12-04-plan-tally-kinds-of-counter.md).
import { describe, it, expect } from 'vitest';
import { TIMING_BUCKETS, REGIONS, NAME_RE, timingBucket, regionOf, moveFor } from 'croft-pwa/tally';

describe('timingBucket', () => {
  it.each([
    [0, 'le_250'],
    [249, 'le_250'],
    [250, 'le_250'],
    [251, 'le_500'],
    [500, 'le_500'],
    [500.5, 'le_1000'],
    [1000, 'le_1000'],
    [1001, 'le_2000'],
    [2000, 'le_2000'],
    [2001, 'le_4000'],
    [4000, 'le_4000'],
    [4001, 'le_8000'],
    [8000, 'le_8000'],
    [8001, 'gt_8000'],
    [3_600_000, 'gt_8000'],
  ])('%d ms belongs to %s', (ms, bucket) => {
    expect(timingBucket(ms)).toBe(bucket);
  });

  it('names only buckets the contract lists, and reaches every one', () => {
    const reached = new Set([0, 300, 600, 1500, 3000, 6000, 9000].map((ms) => timingBucket(ms)));
    expect([...reached]).toEqual([...TIMING_BUCKETS]);
  });

  it.each([-1, -0.001, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    '%d is not a duration and has no bucket',
    (ms) => {
      expect(timingBucket(ms)).toBeNull();
    },
  );
});

describe('regionOf', () => {
  it.each([
    ['Africa/Nairobi', 'africa'],
    ['America/Chicago', 'americas'],
    ['America/Argentina/Buenos_Aires', 'americas'],
    ['Asia/Kolkata', 'asia'],
    ['Asia/Calcutta', 'asia'],
    ['Europe/Lisbon', 'europe'],
    ['Australia/Sydney', 'pacific'],
    ['Pacific/Auckland', 'pacific'],
    ['Antarctica/Troll', 'other'],
    ['Arctic/Longyearbyen', 'other'],
    ['Atlantic/Reykjavik', 'other'],
    ['Indian/Maldives', 'other'],
    ['Etc/GMT+5', 'other'],
    ['UTC', 'other'],
    ['+00:00', 'other'],
    ['', 'other'],
    ['Europe', 'other'],
    ['Europe/', 'other'],
    ['/Europe/Lisbon', 'other'],
    ['europe/lisbon', 'other'],
    ['constructor/x', 'other'],
    ['__proto__/x', 'other'],
  ])('%s is %s', (zone, region) => {
    expect(regionOf(zone)).toBe(region);
  });

  it('answers only with regions the contract lists', () => {
    for (const zone of ['Africa/a', 'America/a', 'Asia/a', 'Europe/a', 'Pacific/a', 'x']) {
      expect(REGIONS).toContain(regionOf(zone));
    }
  });
});

describe('moveFor', () => {
  const from = (over: Partial<Parameters<typeof moveFor>[0]>): string | null =>
    moveFor({ previous: 'home', current: 'guide', type: 'navigate', fromSameSite: true, ...over });

  it('names a move from the previous page to this one', () => {
    expect(from({})).toBe('nav_home__to__guide');
    expect(NAME_RE.test(from({ previous: 'agent_method', current: 'content_fetch' }) ?? '')).toBe(true);
  });

  it('counts nothing on the first page of a tab', () => {
    expect(from({ previous: null })).toBeNull();
  });

  it('counts nothing on a reload', () => {
    expect(from({ type: 'reload' })).toBeNull();
    expect(from({ type: 'reload', previous: 'guide' })).toBeNull();
  });

  it('counts nothing on arriving at the page already remembered (a return from another site)', () => {
    expect(from({ previous: 'guide' })).toBeNull();
    expect(from({ previous: 'guide', type: 'back_forward' })).toBeNull();
  });

  it('counts nothing on a fresh navigation that did not come from this app', () => {
    expect(from({ fromSameSite: false })).toBeNull();
    expect(from({ type: 'prerender', fromSameSite: false })).toBeNull();
  });

  it('counts nothing on a back or forward step: the page it came from cannot be known', () => {
    // guide, another site, home by its address, back twice: the page before guide was the other site.
    expect(from({ type: 'back_forward', fromSameSite: false })).toBeNull();
    expect(from({ type: 'back_forward', fromSameSite: true })).toBeNull();
  });

  it('treats a prerendered page as a fresh navigation', () => {
    expect(from({ type: 'prerender' })).toBe('nav_home__to__guide');
  });
});
