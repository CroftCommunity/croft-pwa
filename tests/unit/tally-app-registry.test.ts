// croft-pwa's own registry, held to the contract (docs/TALLY-CONTRACT.md §§ 2–3).
import { describe, it, expect } from 'vitest';
import { NAME_RE, LIMITS, expandRegistry, parsePeriod } from 'croft-pwa/tally';
import { REGISTRY } from '../../src/tally-registry';

const entries = Object.entries(REGISTRY.metrics);

describe("croft-pwa's tally registry", () => {
  it('declares the thirteen pages and the theme switch', () => {
    expect(entries.filter(([, m]) => m.type === 'page')).toHaveLength(13);
    expect(entries.filter(([, m]) => m.type === 'feature').map(([n]) => n)).toEqual(['feature_theme_toggle']);
    // 13 pages + 1 feature + 3 timings + 2 moves + 5 once-a-day
    expect(entries).toHaveLength(24);
  });

  it('turns on the three common timings under the contract\'s names', () => {
    expect(entries.filter(([, m]) => m.type === 'timing').map(([n]) => n)).toEqual(['time_load', 'time_fcp', 'time_lcp']);
  });

  it('no longer declares the six-region counter', () => {
    // The receiver's copy keeps `active_day` for 35 days, for counts devices still hold
    // (plan 2026-12-21-plan-tally-places-and-agents.md); this site stops making them.
    expect(entries.filter(([, m]) => (m.type as string) === 'region')).toEqual([]);
    expect(Object.keys(REGISTRY.metrics)).not.toContain('active_day');
    expect([...expandRegistry(REGISTRY).keys()].filter((name) => name.startsWith('active_day'))).toEqual([]);
  });

  it('declares the five once-a-day kinds of contract version 3, each with the approved sentence', () => {
    // The owner's words (the plan's "The words a visitor reads"), without the final full
    // stop: the panel adds it, as it does for every counter's line.
    const approved: Record<string, readonly [string, string]> = {
      active_place: ['place', "That the app was used on a given day, and in which of seventeen parts of the world, taken from this device's time zone setting (never from its address)"],
      active_browser: ['browser', 'That the app was used on a given day, and in which kind of browser (Chrome, Safari, Firefox, Edge or another), with no version'],
      active_engine: ['engine', 'That the app was used on a given day, and on which browser engine (Chromium, WebKit, Gecko or another), with no version'],
      active_system: ['system', 'That the app was used on a given day, and on which kind of system (Android, iOS, Windows, macOS, Linux or another), with no version'],
      active_device: ['device', 'That the app was used on a given day, and whether on a phone, a tablet or a desktop'],
    };
    const onceADay = entries.filter(([name]) => name.startsWith('active_'));
    expect(onceADay.map(([name]) => name)).toEqual(Object.keys(approved));
    for (const [name, meta] of onceADay) {
      expect([meta.type, meta.disclosure], name).toEqual(approved[name]);
      expect(meta.expires, name).toBe('2027-12-31');
    }
    // They are the last five, so the page's sentence under the list sits under them.
    expect(entries.slice(-5).map(([name]) => name)).toEqual(Object.keys(approved));
  });

  it('no counter\'s line ends with a full stop: the panel adds one', () => {
    for (const [name, meta] of entries) expect(meta.disclosure, name).not.toMatch(/\.\s*$/);
  });

  it('expands the five to the contract\'s 35 names, written out', () => {
    expect([...expandRegistry(REGISTRY).keys()].filter((name) => name.startsWith('active_')).sort()).toEqual(
      [
        ...['chrome', 'edge', 'firefox', 'other', 'safari'].map((v) => `active_browser__${v}`),
        ...['desktop', 'phone', 'tablet'].map((v) => `active_device__${v}`),
        ...['chromium', 'gecko', 'other', 'webkit'].map((v) => `active_engine__${v}`),
        ...[
          'caribbean', 'central_america', 'central_asia', 'eastern_asia', 'eastern_europe', 'northern_africa',
          'northern_america', 'northern_europe', 'oceania', 'other', 'south_america', 'south_eastern_asia',
          'southern_asia', 'southern_europe', 'sub_saharan_africa', 'western_asia', 'western_europe',
        ].map((v) => `active_place__${v}`),
        ...['android', 'ios', 'linux', 'macos', 'other', 'windows'].map((v) => `active_system__${v}`),
      ],
    );
  });

  it('declares two moves, each between two pages it counts', () => {
    const moves = entries.filter(([, m]) => m.type === 'move').map(([n]) => n);
    expect(moves).toEqual(['nav_home__to__guide', 'nav_home__to__standards']);
    const pages = new Set(entries.filter(([, m]) => m.type === 'page').map(([n]) => n));
    for (const move of moves) {
      const [, from, to] = /^nav_(.+)__to__(.+)$/.exec(move) ?? [];
      expect(pages.has(`page_${from}`), move).toBe(true);
      expect(pages.has(`page_${to}`), move).toBe(true);
    }
  });

  it('expands to 72 names on the wire', () => {
    // 13 pages + 1 feature + 2 moves + 3 timings x 7 buckets
    // + 17 places + 5 browsers + 4 engines + 6 systems + 3 devices
    expect(expandRegistry(REGISTRY).size).toBe(72);
  });

  it('gives every counter a plain-language line and a real day it stops', () => {
    for (const [name, meta] of entries) {
      expect(meta.disclosure.trim().length, name).toBeGreaterThan(10);
      expect(parsePeriod(meta.expires)?.kind, name).toBe('day');
    }
  });

  it('uses only names the contract allows, under the cap', () => {
    for (const [name] of entries) {
      expect(NAME_RE.test(name), name).toBe(true);
      expect(name.length, name).toBeLessThanOrEqual(LIMITS.nameMaxLength);
    }
    expect(expandRegistry(REGISTRY).size).toBeLessThanOrEqual(LIMITS.namesPerReport);
  });

  it('names its app and origin as the contract requires', () => {
    expect(REGISTRY).toMatchObject({ v: 1, app: 'croft-pwa', grain: 'day' });
    expect(REGISTRY.app).toMatch(/^[a-z][a-z0-9-]{1,31}$/);
    for (const origin of REGISTRY.origins) expect(new URL(origin).origin).toBe(origin);
  });
});
