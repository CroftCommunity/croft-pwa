// placeOf: which of the seventeen places a browser's time zone setting is counted under
// (docs/TALLY-CONTRACT.md § 2). The expected places are the hand-written table in
// tests/fixtures/tally/v3/fixtures.json; the zone table itself is held by
// tally-place-table.test.ts.
import { describe, it, expect } from 'vitest';
import { PLACES, placeOf } from 'croft-pwa/tally';
import { loadFixtures } from './tally-fixtures';

const table = loadFixtures('v3').client_cases['place_of_zone'] as [string, string][];

describe('placeOf', () => {
  it('has a case for every place, and enough of them', () => {
    expect(table.length).toBeGreaterThanOrEqual(60);
    expect(new Set(table.map(([, place]) => place))).toEqual(new Set(PLACES));
  });
  it.each(table)('%j is %s', (zone, place) => {
    expect(placeOf(zone)).toBe(place);
  });
  it('gives an old name and its new name the same place', () => {
    expect(placeOf('Asia/Calcutta')).toBe(placeOf('Asia/Kolkata'));
    expect(placeOf('Asia/Saigon')).toBe(placeOf('Asia/Ho_Chi_Minh'));
    expect(placeOf('Europe/Kiev')).toBe(placeOf('Europe/Kyiv'));
  });
  it('places all of Russia in Eastern Europe (the owner’s decision of 2026-12-22; do not move Vladivostok)', () => {
    expect(placeOf('Asia/Vladivostok')).toBe('eastern_europe');
  });
  it('answers other, and does not throw, for anything that is not a string', () => {
    for (const odd of [undefined, null, 5, {}] as unknown as string[]) expect(placeOf(odd)).toBe('other');
  });
  it('always answers with one of the seventeen', () => {
    for (const [zone] of table) expect(PLACES).toContain(placeOf(zone));
  });
});
