// The zone table behind the place counter (docs/TALLY-CONTRACT.md § 2, "Places"): the
// generator's rules on small made-up inputs, then the committed table itself. Expected
// places below are written by hand from the United Nations grouping, never read back from
// the table.
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLACES } from 'croft-pwa/tally';
import { PLACE_TABLE_RELEASE, PLACE_ZONES } from '../../src/tally/place-table';

const root = fileURLToPath(new URL('../..', import.meta.url));
const INPUTS = join(root, 'tools/tally-places');
const GENERATOR = join(INPUTS, 'generate.mjs');
const read = (path: string): string => readFileSync(path, 'utf8');

interface Run { readonly ok: boolean; readonly out: string; readonly err: string }
function generate(args: readonly string[]): Run {
  try {
    return { ok: true, out: execFileSync(process.execPath, [GENERATOR, ...args], { encoding: 'utf8', stdio: 'pipe' }), err: '' };
  } catch (error) {
    const e = error as { stdout?: string; stderr?: string };
    return { ok: false, out: e.stdout ?? '', err: e.stderr ?? '' };
  }
}

/** The table the generator makes from made-up inputs, as name → place. */
function tableFrom(files: { zoneTab: string; backward?: string; countries: string; overrides?: string; version?: string }): Run & { places: Map<string, string> } {
  const dir = mkdtempSync(join(tmpdir(), 'tally-places-'));
  writeFileSync(join(dir, 'zone.tab'), files.zoneTab);
  writeFileSync(join(dir, 'backward'), files.backward ?? '');
  writeFileSync(join(dir, 'countries.tsv'), files.countries);
  writeFileSync(join(dir, 'overrides.tsv'), files.overrides ?? '');
  writeFileSync(join(dir, 'version'), files.version ?? '1999z\n');
  const run = generate(['--inputs', dir, '--stdout']);
  const places = new Map<string, string>();
  for (const [, place, names] of run.out.matchAll(/^ {2}([a-z_]+): '([^']*)',$/gm)) {
    for (const name of (names ?? '').split(' ').filter((n) => n !== '')) places.set(name, place ?? '');
  }
  return { ...run, places };
}

const ZONE_TAB = [
  '# a comment',
  'IS\t+6409-02151\tAtlantic/Reykjavik',
  'CI\t+0519-00402\tAfrica/Abidjan',
  'IN\t+2232+08822\tAsia/Kolkata',
  'RU\t+4310+13156\tAsia/Vladivostok\tMSK+07 - Amur River',
  'TW\t+2503+12130\tAsia/Taipei',
  'AQ\t-7750+16636\tAntarctica/McMurdo\tNew Zealand time - McMurdo, South Pole',
  '',
].join('\n');
const COUNTRIES = [
  '# code\tplace\tname\tgroup',
  'IS\tnorthern_europe\tIceland\tNorthern Europe',
  'CI\tsub_saharan_africa\tCôte d’Ivoire\tSub-Saharan Africa / Western Africa',
  'IN\tsouthern_asia\tIndia\tSouthern Asia',
  'RU\teastern_europe\tRussian Federation\tEastern Europe',
  'TW\t-\t\t(not in the listing)',
  'AQ\t-\tAntarctica\t(no region in the listing)',
  '',
].join('\n');
const OVERRIDES = '# code\tplace\treason\nTW\teastern_asia\tthe owner\nAQ\tother\tthe owner\n';

describe('the generator, on made-up inputs', () => {
  it('takes a name’s country from the zone table, even when a link points it at another country', () => {
    const t = tableFrom({ zoneTab: ZONE_TAB, backward: 'Link\tAfrica/Abidjan\t\tAtlantic/Reykjavik\n', countries: COUNTRIES, overrides: OVERRIDES });
    expect(t.err).toBe('');
    expect(t.places.get('Atlantic/Reykjavik')).toBe('northern_europe');
    expect(t.places.get('Africa/Abidjan')).toBe('sub_saharan_africa');
  });
  it('follows a link for a name the zone table does not have', () => {
    const t = tableFrom({ zoneTab: ZONE_TAB, backward: '# old names\nLink\tAsia/Kolkata\t\tAsia/Calcutta\n', countries: COUNTRIES, overrides: OVERRIDES });
    expect(t.places.get('Asia/Calcutta')).toBe('southern_asia');
    expect(t.places.get('Asia/Kolkata')).toBe('southern_asia');
  });
  it('follows a link to a link', () => {
    const t = tableFrom({ zoneTab: ZONE_TAB, backward: 'Link Asia/Kolkata Asia/Middle\nLink Asia/Middle Asia/Oldest\n', countries: COUNTRIES, overrides: OVERRIDES });
    expect(t.places.get('Asia/Oldest')).toBe('southern_asia');
  });
  it('prefers the target the links file itself names after "#=" to the one it had to use', () => {
    // The real file: "Link Africa/Abidjan Iceland #= Atlantic/Reykjavik".
    const t = tableFrom({ zoneTab: ZONE_TAB, backward: 'Link\tAfrica/Abidjan\t\tIceland\t#= Atlantic/Reykjavik\n', countries: COUNTRIES, overrides: OVERRIDES });
    expect(t.places.get('Iceland')).toBe('northern_europe');
  });
  it('leaves out a name whose link leads to no country, and a link that leads nowhere', () => {
    const t = tableFrom({ zoneTab: ZONE_TAB, backward: 'Link Etc/UTC UTC\nLink Etc/UTC Zulu\nLink Asia/Loop Asia/Loop\n', countries: COUNTRIES, overrides: OVERRIDES });
    expect(t.ok).toBe(true);
    expect([...t.places.keys()].sort()).toEqual(['Africa/Abidjan', 'Asia/Kolkata', 'Asia/Taipei', 'Asia/Vladivostok', 'Atlantic/Reykjavik']);
  });
  it('reads only Link lines of the links file: a zone written there is not an old name', () => {
    const t = tableFrom({ zoneTab: ZONE_TAB, backward: 'Zone\tAsia/Kolkata\t5:30\t-\tIST\nLink Asia/Kolkata Asia/Calcutta\n', countries: COUNTRIES, overrides: OVERRIDES });
    expect(t.places.has('5:30')).toBe(false);
    expect(t.places.get('Asia/Calcutta')).toBe('southern_asia');
  });
  it('fails its check, and says what to run, when the committed table is not what the inputs make', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tally-places-'));
    for (const file of ['zone.tab', 'backward', 'countries.tsv', 'version']) writeFileSync(join(dir, file), read(join(INPUTS, file)));
    // The real inputs with one more decision: Russia somewhere else.
    writeFileSync(join(dir, 'overrides.tsv'), `${read(join(INPUTS, 'overrides.tsv'))}RU\tnorthern_europe\ta test\n`);
    const stale = generate(['--inputs', dir, '--check']);
    expect(stale.ok).toBe(false);
    expect(stale.err).toContain('node tools/tally-places/generate.mjs');
  });
  it('lets an override decide a country, and leaves out a country overridden to other', () => {
    const t = tableFrom({ zoneTab: ZONE_TAB, countries: COUNTRIES, overrides: OVERRIDES });
    expect(t.places.get('Asia/Taipei')).toBe('eastern_asia');
    expect(t.places.has('Antarctica/McMurdo')).toBe(false);
  });
  it('lets an override win over the countries file', () => {
    const t = tableFrom({ zoneTab: ZONE_TAB, countries: COUNTRIES, overrides: `${OVERRIDES}RU\tnorthern_europe\ta test\n` });
    expect(t.places.get('Asia/Vladivostok')).toBe('northern_europe');
  });
  it('writes one line per place in the contract’s order, names sorted, and names the release', () => {
    const t = tableFrom({ zoneTab: ZONE_TAB, backward: 'Link Asia/Kolkata Asia/Calcutta\n', countries: COUNTRIES, overrides: OVERRIDES, version: '2031c\n' });
    expect(t.out).toContain("export const PLACE_TABLE_RELEASE = '2031c';");
    expect(t.out).toContain("  southern_asia: 'Asia/Calcutta Asia/Kolkata',\n");
    const keys = [...t.out.matchAll(/^ {2}([a-z_]+): '/gm)].map((m) => m[1]);
    expect(keys).toEqual(PLACES.filter((p) => p !== 'other'));
  });
  it('stops when a country has no place and no override', () => {
    const t = tableFrom({ zoneTab: ZONE_TAB, countries: COUNTRIES, overrides: 'AQ\tother\tthe owner\n' });
    expect(t.ok).toBe(false);
    expect(t.err).toContain('TW');
  });
  it('stops when the zone table has a country the countries file does not', () => {
    const t = tableFrom({ zoneTab: `${ZONE_TAB}XX\t+0000+00000\tEurope/Nowhere\n`, countries: COUNTRIES, overrides: OVERRIDES });
    expect(t.ok).toBe(false);
    expect(t.err).toContain('XX');
  });
  it('stops on a place that is not one of the seventeen, in either file', () => {
    const inCountries = tableFrom({ zoneTab: ZONE_TAB, countries: COUNTRIES.replace('southern_asia', 'south_asia'), overrides: OVERRIDES });
    expect(inCountries.ok).toBe(false);
    expect(inCountries.err).toContain('south_asia');
    const inOverrides = tableFrom({ zoneTab: ZONE_TAB, countries: COUNTRIES, overrides: OVERRIDES.replace('eastern_asia', 'east_asia') });
    expect(inOverrides.ok).toBe(false);
    expect(inOverrides.err).toContain('east_asia');
  });
  it('stops on an override for a country the zone table does not have', () => {
    const t = tableFrom({ zoneTab: ZONE_TAB, countries: COUNTRIES, overrides: `${OVERRIDES}ZZ\tother\tnobody\n` });
    expect(t.ok).toBe(false);
    expect(t.err).toContain('ZZ');
  });
  it('refuses "other" in the countries file: only an override may send a country there', () => {
    const t = tableFrom({ zoneTab: ZONE_TAB, countries: COUNTRIES.replace('IS\tnorthern_europe', 'IS\tother'), overrides: OVERRIDES });
    expect(t.ok).toBe(false);
    expect(t.err).toContain('IS');
  });
});

const sha256 = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');

describe('the committed inputs', () => {
  it('are the two files of the named release, byte for byte', () => {
    // From tzdata2026f.tar.gz (tools/tally-places/SOURCES.md). A different hash means a
    // different release: update SOURCES.md, the release name and these together.
    expect(read(join(INPUTS, 'version')).trim()).toBe('2026f');
    expect(sha256(join(INPUTS, 'zone.tab'))).toBe('e2e8e31c4e10f44576c79345e76060591dbb3eef6ce14e006afc8a373caa9593');
    expect(sha256(join(INPUTS, 'backward'))).toBe('b8296b9ef1ece72d813878132c0f17e2c52b26af6004eeb9c37d049b64cd9401');
  });
  it('hold exactly the owner’s two overrides', () => {
    const rows = read(join(INPUTS, 'overrides.tsv')).split('\n').filter((l) => l !== '' && !l.startsWith('#')).map((l) => l.split('\t'));
    expect(rows.map(([code, place]) => `${code} ${place}`)).toEqual(['TW eastern_asia', 'AQ other']);
    for (const row of rows) expect(row[2]?.length, row[0]).toBeGreaterThan(20);
  });
  it('give every country in the zone table one row, and leave only the two overridden without a place', () => {
    const codes = new Set(read(join(INPUTS, 'zone.tab')).split('\n').filter((l) => l !== '' && !l.startsWith('#')).map((l) => l.split('\t')[0]));
    const rows = read(join(INPUTS, 'countries.tsv')).split('\n').filter((l) => l !== '' && !l.startsWith('#')).map((l) => l.split('\t'));
    expect(codes.size).toBe(247);
    expect(rows.map((r) => r[0]).sort()).toEqual([...codes].sort());
    expect(rows.filter((r) => r[1] === '-').map((r) => r[0])).toEqual(['AQ', 'TW']);
  });
});

const placeByName = new Map<string, string>(
  Object.entries(PLACE_ZONES).flatMap(([place, names]) => names.split(' ').map((name) => [name, place] as const)),
);
const at = (zone: string): string => placeByName.get(zone) ?? 'other';

describe('the committed table', () => {
  it('is exactly what the generator makes from the committed inputs', () => {
    const run = generate(['--stdout']);
    expect(run.err).toBe('');
    expect(run.out).toBe(read(join(root, 'src/tally/place-table.ts')));
  });
  it('passes its own check, which is what a person runs after changing an input', () => {
    expect(generate(['--check']).ok).toBe(true);
  });
  it('names its release', () => {
    expect(PLACE_TABLE_RELEASE).toBe('2026f');
  });
  it('has one line for each place but other, in the contract’s order', () => {
    expect(Object.keys(PLACE_ZONES)).toEqual(PLACES.filter((p) => p !== 'other'));
  });
  it('puts no name in two places, and keeps each line sorted', () => {
    const all = Object.values(PLACE_ZONES).flatMap((names) => names.split(' '));
    expect(new Set(all).size).toBe(all.length);
    for (const [place, names] of Object.entries(PLACE_ZONES)) {
      const list = names.split(' ');
      expect([...list].sort(), place).toEqual(list);
      expect(list.length, place).toBeGreaterThan(0);
    }
  });

  it.each([
    ['America/Chicago', 'northern_america'],
    ['America/Mexico_City', 'central_america'],
    ['America/Havana', 'caribbean'],
    ['America/Sao_Paulo', 'south_america'],
    ['Europe/London', 'northern_europe'],
    ['Europe/Berlin', 'western_europe'],
    ['Europe/Lisbon', 'southern_europe'],
    ['Europe/Warsaw', 'eastern_europe'],
    ['Africa/Cairo', 'northern_africa'],
    ['Africa/Lagos', 'sub_saharan_africa'],
    ['Asia/Dubai', 'western_asia'],
    ['Asia/Tashkent', 'central_asia'],
    ['Asia/Kolkata', 'southern_asia'],
    ['Asia/Tokyo', 'eastern_asia'],
    ['Asia/Bangkok', 'south_eastern_asia'],
    ['Pacific/Auckland', 'oceania'],
    ['Antarctica/Troll', 'other'],
  ] as const)('has a zone in every place: %s is %s', (zone, place) => {
    expect(at(zone)).toBe(place);
  });

  it('reaches every place, so no line of the list is empty by accident', () => {
    expect(new Set(placeByName.values()).size).toBe(16);
  });

  it('gives an old name and its new name the same place', () => {
    for (const [old, now, place] of [
      ['Asia/Calcutta', 'Asia/Kolkata', 'southern_asia'],
      ['Asia/Saigon', 'Asia/Ho_Chi_Minh', 'south_eastern_asia'],
      ['Europe/Kiev', 'Europe/Kyiv', 'eastern_europe'],
      ['America/Buenos_Aires', 'America/Argentina/Buenos_Aires', 'south_america'],
      ['America/Godthab', 'America/Nuuk', 'northern_america'],
      ['US/Pacific', 'America/Los_Angeles', 'northern_america'],
    ] as const) {
      expect(at(old), old).toBe(place);
      expect(at(now), now).toBe(place);
    }
  });

  it('keeps a zone in its own country when the database links it to another country’s zone', () => {
    // Link-first would put Reykjavik in Africa (it is a link to Africa/Abidjan) and Oslo in
    // Western Europe (a link to Europe/Berlin).
    expect(at('Atlantic/Reykjavik')).toBe('northern_europe');
    expect(at('Europe/Oslo')).toBe('northern_europe');
    expect(at('Iceland')).toBe('northern_europe');
    expect(at('Africa/Abidjan')).toBe('sub_saharan_africa');
  });

  it('places all of Russia in Eastern Europe, its Asian zones included', () => {
    // THE OWNER'S DECISION of 2026-12-22, not an oversight: the United Nations grouping
    // assigns the country, whole, to Eastern Europe, and places follow countries. Do not
    // "fix" Vladivostok into Eastern Asia.
    expect(at('Asia/Vladivostok')).toBe('eastern_europe');
    expect(at('Asia/Kamchatka')).toBe('eastern_europe');
    expect(at('Europe/Moscow')).toBe('eastern_europe');
    const russian = read(join(INPUTS, 'zone.tab')).split('\n').filter((l) => l.startsWith('RU\t')).map((l) => l.split('\t')[2] ?? '');
    expect(russian.length).toBeGreaterThan(20);
    for (const zone of russian) expect(at(zone), zone).toBe('eastern_europe');
  });

  it('places Taiwan in Eastern Asia (the owner’s decision: it is not in the United Nations listing)', () => {
    expect(at('Asia/Taipei')).toBe('eastern_asia');
    expect(at('ROC')).toBe('eastern_asia');
  });

  it('places every Antarctic zone in other (the owner’s decision: the listing gives it no sub-region)', () => {
    const antarctic = read(join(INPUTS, 'zone.tab')).split('\n').filter((l) => l.startsWith('AQ\t')).map((l) => l.split('\t')[2] ?? '');
    expect(antarctic.length).toBeGreaterThanOrEqual(10);
    for (const zone of antarctic) expect(placeByName.has(zone), zone).toBe(false);
  });

  it('has no place for a name with no country, or for something that is not a zone name', () => {
    for (const name of ['UTC', 'Etc/UTC', 'Etc/GMT+5', 'GMT', 'Zulu', 'Universal', '+00:00', '']) expect(placeByName.has(name), name).toBe(false);
  });

  it('counts Macquarie Island with Australia: its zone is named for Antarctica and its country is not', () => {
    expect(at('Antarctica/Macquarie')).toBe('oceania');
  });

  it('KNOWN LIMIT: a name kept only as a link is counted where the link leads', () => {
    // Not what anyone would choose, and not hidden: the rule follows a link for a name the
    // zone table lacks, and the database links these to a zone in another country. Only the
    // first is a name a browser engine reported (Chromium, for Atikokan in Canada). Changing
    // any of them is a new row in overrides.tsv, which is the owner's to add.
    expect(at('America/Coral_Harbour')).toBe('central_america'); // Canada; a link to America/Panama
    expect(at('Atlantic/Jan_Mayen')).toBe('western_europe'); // Norway; a link to Europe/Berlin
    expect(at('Antarctica/South_Pole')).toBe('oceania'); // a link to Pacific/Auckland
    // Abbreviations with no country of their own, each now a link to one country's zone.
    expect([at('EST'), at('MST'), at('HST')]).toEqual(['central_america', 'northern_america', 'northern_america']);
    expect([at('CET'), at('MET'), at('EET'), at('WET')]).toEqual(['western_europe', 'western_europe', 'southern_europe', 'southern_europe']);
  });

  it('holds every name of the zone table that has a place, and the links to them', () => {
    // 418 names in the zone table, less Antarctica's; the rest are old names.
    const inZoneTab = read(join(INPUTS, 'zone.tab')).split('\n').filter((l) => l !== '' && !l.startsWith('#')).map((l) => l.split('\t'));
    expect(inZoneTab.length).toBe(418);
    const kept = inZoneTab.filter((row) => row[0] !== 'AQ');
    for (const row of kept) expect(placeByName.has(row[2] ?? ''), row[2]).toBe(true);
    expect(placeByName.size).toBeGreaterThan(kept.length);
  });
});

interface EngineZones { readonly measured: string; readonly engines: Record<string, string>; readonly zones: readonly string[] }
const engineZones = JSON.parse(read(join(root, 'tests/fixtures/tally/places/engine-zones.json'))) as EngineZones;
const onPurpose = new Map(
  read(join(root, 'tests/fixtures/tally/places/other-on-purpose.tsv')).split('\n').filter((l) => l !== '' && !l.startsWith('#')).map((l) => {
    const [name = '', reason = ''] = l.split('\t');
    return [name, reason] as const;
  }),
);

describe('every name the three browser engines can report', () => {
  it('is the measured list: 464 names, from three named engines on a named day', () => {
    expect(engineZones.zones.length).toBe(464);
    expect(new Set(engineZones.zones).size).toBe(464);
    expect(Object.keys(engineZones.engines).sort()).toEqual(['chromium', 'firefox', 'webkit']);
    expect(engineZones.measured).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('has a place, or is on the list of names that are other on purpose', () => {
    const unaccounted = engineZones.zones.filter((zone) => !placeByName.has(zone) && !onPurpose.has(zone));
    expect(unaccounted).toEqual([]);
  });
  it('is never both: a name on the list has no place', () => {
    expect([...onPurpose.keys()].filter((zone) => placeByName.has(zone))).toEqual([]);
  });
  it('is the only kind of name on the list, each with one of three reasons', () => {
    expect([...onPurpose.keys()].filter((zone) => !engineZones.zones.includes(zone))).toEqual([]);
    for (const [zone, reason] of onPurpose) {
      expect(['no-country', 'antarctica', 'not-a-zone'], zone).toContain(reason);
      if (reason === 'antarctica') expect(zone, zone).toMatch(/^Antarctica\//);
      else expect(zone, zone).toMatch(/^(UTC|Etc\/GMT[+-]\d+)$/);
    }
  });
  it('leaves 427 names with a place and 37 as other: ten Antarctic, 26 fixed offsets and UTC', () => {
    expect(engineZones.zones.filter((zone) => placeByName.has(zone)).length).toBe(427);
    const reasons = [...onPurpose.values()];
    expect(reasons.filter((r) => r === 'antarctica').length).toBe(10);
    expect(reasons.filter((r) => r === 'no-country').length).toBe(27);
    expect(onPurpose.size).toBe(37);
  });
});
