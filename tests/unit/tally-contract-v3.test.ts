// Contract version 3: the five kinds counted once a day beside the region (place, browser,
// engine, system, device). Every expected value here comes from the hand-written
// tests/fixtures/tally/v3/ files or is written out below by hand; none is produced by the
// code under test. The version 2 cases are run, unchanged, by tally-contract.test.ts.
import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import {
  BROWSERS,
  DEVICES,
  ENGINES,
  ONCE_A_DAY,
  PLACES,
  REGIONS,
  REGISTRY_TYPES,
  SYSTEMS,
  expandRegistry,
  judgeReport,
  registryProblem,
  type TallyRegistry,
} from 'croft-pwa/tally';
import { fixturesDir, loadFixtures, loadRegistries, rawBodyOf, readRegistryFile, type FixtureCase, type RegistryCase } from './tally-fixtures';

const fx = loadFixtures('v3');
const registries = loadRegistries(fx, 'v3');
const registryCases = fx.registry_cases ?? [];

describe('the closed lists of version 3, word for word', () => {
  it('has seventeen places', () => {
    expect(PLACES).toEqual([
      'northern_america', 'central_america', 'caribbean', 'south_america',
      'northern_europe', 'western_europe', 'southern_europe', 'eastern_europe',
      'northern_africa', 'sub_saharan_africa',
      'western_asia', 'central_asia', 'southern_asia', 'eastern_asia', 'south_eastern_asia',
      'oceania', 'other',
    ]);
  });
  it('has five browsers, four engines, six systems and three devices', () => {
    expect(BROWSERS).toEqual(['chrome', 'safari', 'firefox', 'edge', 'other']);
    expect(ENGINES).toEqual(['chromium', 'webkit', 'gecko', 'other']);
    expect(SYSTEMS).toEqual(['android', 'ios', 'windows', 'macos', 'linux', 'other']);
    expect(DEVICES).toEqual(['phone', 'tablet', 'desktop']);
  });
  it('keeps the six regions of version 2', () => {
    expect(REGIONS).toEqual(['africa', 'americas', 'asia', 'europe', 'pacific', 'other']);
  });
  it('names the six kinds counted once a day, each with its list', () => {
    expect(ONCE_A_DAY).toEqual({
      region: REGIONS, place: PLACES, browser: BROWSERS, engine: ENGINES, system: SYSTEMS, device: DEVICES,
    });
    expect(Object.keys(ONCE_A_DAY)).toEqual(['region', 'place', 'browser', 'engine', 'system', 'device']);
  });
  it('names every type a registry may use', () => {
    expect(REGISTRY_TYPES).toEqual([
      'page', 'feature', 'timing', 'move', 'region', 'place', 'browser', 'engine', 'system', 'device',
    ]);
  });
  it('holds no value twice in a list, and every value is one legal name part', () => {
    for (const list of [PLACES, BROWSERS, ENGINES, SYSTEMS, DEVICES]) {
      expect(new Set(list).size).toBe(list.length);
      for (const word of list) expect(word).toMatch(/^[a-z0-9]+(_[a-z0-9]+)*$/);
    }
  });
});

function run(c: FixtureCase): ReturnType<typeof judgeReport> {
  return judgeReport({
    today: c.today,
    origin: c.origin,
    raw: rawBodyOf(c),
    registries,
    state: { seenTickets: [], accept: true, rateLimited: false },
  });
}

const sorted = (rows: readonly (readonly [string, string, string, number])[]): string[] =>
  rows.map((r) => r.join('|')).sort();

describe('the version 3 cases file can be read by a program', () => {
  it('holds every case it was written with (a filtered or empty load cannot pass)', () => {
    expect(fx.cases.length).toBe(13);
    expect(registryCases.length).toBe(8);
    expect(Object.keys(registries).sort()).toEqual(['example', 'exone', 'exthree']);
  });
  it('gives every case a unique id and a ticket of its own', () => {
    const ids = [...fx.cases.map((c) => c.id), ...registryCases.map((c) => c.id)];
    expect(new Set(ids).size).toBe(ids.length);
    const tickets = fx.cases.map((c) => (c.body as { ticket: string }).ticket);
    expect(new Set(tickets).size).toBe(tickets.length);
    // The receiver runs this file and version 2's: no ticket may be in both.
    const old = new Set(loadFixtures('v2').cases.map((c) => (c.body as { ticket?: unknown } | undefined)?.ticket));
    for (const ticket of tickets) expect(old.has(ticket), ticket).toBe(false);
  });
  it('names registry files that exist, each under its own app name', () => {
    for (const [name, ref] of Object.entries(fx.registries)) {
      if (!('file' in ref)) throw new Error(`${name}: version 3 registries are files`);
      expect(existsSync(`${fixturesDir('v3')}/${ref.file}`), name).toBe(true);
      expect(readRegistryFile(ref.file, 'v3').app).toBe(name);
    }
  });
  it('uses nothing a version 2 reader of cases does not already know', () => {
    const known = ['id', 'today', 'origin', 'body', 'expect'];
    for (const c of fx.cases) expect(Object.keys(c).sort(), c.id).toEqual([...known].sort());
  });
  it('declares one, three and all five of the new kinds across its registries', () => {
    const added = ['place', 'browser', 'engine', 'system', 'device'];
    const count = (app: string): number =>
      Object.values(registries[app]?.metrics ?? {}).filter((m) => added.includes(m.type)).length;
    expect([count('exone'), count('exthree'), count('example')]).toEqual([1, 3, 5]);
  });
  it('sends every value of every new kind in some accepted case', () => {
    const accepted = new Set(fx.cases.flatMap((c) => c.expect.totals.map((t) => t[2])));
    const all = [
      ...PLACES.map((v) => `active_place__${v}`), ...BROWSERS.map((v) => `active_browser__${v}`),
      ...ENGINES.map((v) => `active_engine__${v}`), ...SYSTEMS.map((v) => `active_system__${v}`),
      ...DEVICES.map((v) => `active_device__${v}`),
    ];
    expect(all.length).toBe(35);
    for (const name of all) expect(accepted.has(name), name).toBe(true);
  });
});

describe('judgeReport gives every version 3 case its expected answer', () => {
  it.each(fx.cases.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const out = run(c);
    expect(out.status).toBe(c.expect.status);
    expect(out.reply).toEqual(c.expect.reply);
    expect(sorted(out.totals)).toEqual(sorted(c.expect.totals));
  });
});

const registryOf = (c: RegistryCase): TallyRegistry =>
  ('file' in c.registry ? readRegistryFile(c.registry.file, 'v3') : c.registry.value) as TallyRegistry;

describe('a registry is loaded or refused as the version 3 cases say', () => {
  it('has cases of both outcomes, and a refusal for a type and for a name', () => {
    const problems = registryCases.flatMap((c) => (c.expect.ok ? [] : [c.expect.problem]));
    expect([...new Set(problems)].sort()).toEqual(['name', 'type']);
    expect(registryCases.filter((c) => c.expect.ok).length).toBe(4);
  });
  it.each(registryCases.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const registry = registryOf(c);
    if (c.expect.ok) {
      expect(registryProblem(registry)).toBeNull();
      expect([...expandRegistry(registry).keys()].sort()).toEqual(c.expect.names);
    } else {
      expect(registryProblem(registry)).toEqual({ problem: c.expect.problem, metric: c.expect.metric });
    }
  });
});

describe('registryProblem', () => {
  const withMetrics = (metrics: TallyRegistry['metrics']): TallyRegistry => ({
    v: 1, app: 'exmany', origins: ['https://exmany.test'], grain: 'day', metrics,
  });
  const pages = (n: number): TallyRegistry['metrics'] =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`page_p${i + 1}`, { type: 'page', expires: '2027-12-31' }]));

  it('finds nothing wrong with either version 2 registry shape', () => {
    for (const registry of Object.values(loadRegistries(loadFixtures('v2')))) expect(registryProblem(registry)).toBeNull();
  });
  it('allows 512 names on the wire and refuses 513, counting each kind by its list', () => {
    // 5 once-a-day kinds are 35 names; 477 pages make 512.
    const five = {
      active_place: { type: 'place', expires: '2027-12-31' },
      active_browser: { type: 'browser', expires: '2027-12-31' },
      active_engine: { type: 'engine', expires: '2027-12-31' },
      active_system: { type: 'system', expires: '2027-12-31' },
      active_device: { type: 'device', expires: '2027-12-31' },
    };
    expect(registryProblem(withMetrics({ ...pages(477), ...five }))).toBeNull();
    expect(registryProblem(withMetrics({ ...pages(478), ...five }))).toEqual({ problem: 'names' });
  });
  it('refuses a declared name that breaks the grammar', () => {
    expect(registryProblem(withMetrics({ Page_home: { type: 'page', expires: '2027-12-31' } }))).toEqual({
      problem: 'name', metric: 'Page_home',
    });
  });
  it('names the first problem in the order the registry is written', () => {
    expect(
      registryProblem(withMetrics({
        page_home: { type: 'page', expires: '2027-12-31' },
        active_a: { type: 'screen', expires: '2027-12-31' },
        Bad: { type: 'page', expires: '2027-12-31' },
      })),
    ).toEqual({ problem: 'type', metric: 'active_a' });
  });
  it('does not take a type from the names every object answers to', () => {
    expect(registryProblem(withMetrics({ page_home: { type: 'constructor', expires: '2027-12-31' } }))).toEqual({
      problem: 'type', metric: 'page_home',
    });
    expect(registryProblem(withMetrics({ page_home: { type: 'toString', expires: '2027-12-31' } }))).toEqual({
      problem: 'type', metric: 'page_home',
    });
  });
});

describe('expandRegistry gives each once-a-day kind its own list', () => {
  const expand = (): string[] => {
    const example = registries['example'];
    if (example === undefined) throw new Error('the example registry did not load');
    return [...expandRegistry(example).keys()];
  };
  it.each([
    ['active_place', 17], ['active_browser', 5], ['active_engine', 4], ['active_system', 6], ['active_device', 3], ['active_day', 6],
  ] as const)('%s becomes %i names and not its bare name', (name, n) => {
    const names = expand();
    expect(names.filter((x) => x.startsWith(`${name}__`)).length).toBe(n);
    expect(names).not.toContain(name);
  });
  it('still sends a type it does not know as declared, as version 2 did', () => {
    // Checking a registry is registryProblem's work; expanding never throws into a page.
    const odd = { v: 1, app: 'odd', origins: [], grain: 'day', metrics: { thing_x: { type: 'thing', expires: '2027-12-31' } } } as const;
    expect([...expandRegistry(odd).keys()]).toEqual(['thing_x']);
    expect([...expandRegistry({ ...odd, metrics: { x_y: { type: 'toString', expires: '2027-12-31' } } }).keys()]).toEqual(['x_y']);
  });
});
