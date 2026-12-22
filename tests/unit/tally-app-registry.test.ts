// croft-pwa's own registry, held to the contract (docs/TALLY-CONTRACT.md §§ 2–3).
import { describe, it, expect } from 'vitest';
import { NAME_RE, LIMITS, expandRegistry, parsePeriod } from 'croft-pwa/tally';
import { REGISTRY } from '../../src/tally-registry';

const entries = Object.entries(REGISTRY.metrics);

describe("croft-pwa's tally registry", () => {
  it('declares the thirteen pages and the theme switch', () => {
    expect(entries.filter(([, m]) => m.type === 'page')).toHaveLength(13);
    expect(entries.filter(([, m]) => m.type === 'feature').map(([n]) => n)).toEqual(['feature_theme_toggle']);
    expect(entries).toHaveLength(20);
  });

  it('turns on the three common timings and the region counter under the contract\'s names', () => {
    expect(entries.filter(([, m]) => m.type === 'timing').map(([n]) => n)).toEqual(['time_load', 'time_fcp', 'time_lcp']);
    expect(entries.filter(([, m]) => m.type === 'region').map(([n]) => n)).toEqual(['active_day']);
  });

  it('declares none of the five kinds contract version 3 adds: the receiver must know them first', () => {
    // Merging is deploying. Until the receiver's copy of this registry holds the new kinds,
    // this site must send exactly what it sent before (plan
    // 2026-12-21-plan-tally-places-and-agents.md, landing order step 5).
    const added = ['place', 'browser', 'engine', 'system', 'device'];
    expect(entries.filter(([, m]) => added.includes(m.type))).toEqual([]);
    expect([...expandRegistry(REGISTRY).keys()].filter((name) => name.startsWith('active_')).sort()).toEqual([
      'active_day__africa', 'active_day__americas', 'active_day__asia', 'active_day__europe', 'active_day__other', 'active_day__pacific',
    ]);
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

  it('expands to 43 names on the wire', () => {
    // 13 pages + 1 feature + 2 moves + 3 timings x 7 buckets + 6 regions
    expect(expandRegistry(REGISTRY).size).toBe(43);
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
