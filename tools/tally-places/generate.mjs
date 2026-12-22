// Makes src/tally/place-table.ts: which of the contract's places each time zone name
// belongs to (docs/TALLY-CONTRACT.md § 2, "Places"). Plain Node, no dependencies.
//
//   node tools/tally-places/generate.mjs            write the table
//   node tools/tally-places/generate.mjs --check    exit 1 if the committed table is stale
//   node tools/tally-places/generate.mjs --stdout   print it instead
//   … --inputs <dir>                                read the five input files from <dir>
//
// Inputs, beside this file (SOURCES.md says where each came from):
//   version        the IANA time zone database release the next two are from
//   zone.tab       that release's zone table: country code, coordinates, zone name
//   backward       that release's links from old names to current ones
//   countries.tsv  country code → place, kept by hand from the United Nations M49 listing
//   overrides.tsv  the owner's decisions where the listing does not speak; these win
//
// The rule:
//   1. A name's country is the zone table's.
//   2. A link is followed only for a name the zone table does not have. Where the links
//      file says after "#=" what a link's target really is, that target is followed.
//   3. A country's place is its override, or else its row in countries.tsv.
//   4. A name that reaches no country, and a country whose place is `other`, is left out:
//      a name the table does not hold is `other`.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUTPUT = join(HERE, '..', '..', 'src', 'tally', 'place-table.ts');

// The contract's places, in its order (PLACES in src/tally/contract.ts; a test holds the
// two together). `other` has no line: it is what a name is when it has none.
const PLACES = [
  'northern_america', 'central_america', 'caribbean', 'south_america',
  'northern_europe', 'western_europe', 'southern_europe', 'eastern_europe',
  'northern_africa', 'sub_saharan_africa',
  'western_asia', 'central_asia', 'southern_asia', 'eastern_asia', 'south_eastern_asia',
  'oceania',
];
const OTHER = 'other';
const NO_PLACE = '-';

const dataLines = (text) => text.split('\n').filter((line) => line.trim() !== '' && !line.startsWith('#'));

/** zone.tab: zone name → country code. */
function readZoneTab(text) {
  return new Map(dataLines(text).map((line) => {
    const [code, , name] = line.split('\t');
    return [name, code];
  }));
}

/** backward: link name → the name it stands for (the "#=" target where the file gives one). */
function readLinks(text) {
  const links = new Map();
  for (const line of dataLines(text)) {
    const [body, comment = ''] = line.split('#');
    const [word, target, name] = body.trim().split(/\s+/);
    if (word !== 'Link') continue;
    links.set(name, comment.startsWith('=') ? comment.slice(1).trim() : target);
  }
  return links;
}

/** A tab-separated file of `code, place, …` rows as code → place. */
function readPlaces(text, file, allowed) {
  return new Map(dataLines(text).map((line) => {
    const [code, place] = line.split('\t');
    if (!allowed.includes(place)) throw new Error(`${file}: ${code} has the place "${place}", which is not one of ${allowed.join(', ')}`);
    return [code, place];
  }));
}

/** The country of a name: the zone table's, or the one its link leads to, or none. */
function countryOf(name, zoneTab, links) {
  let at = name;
  // A chain of links is short; the bound only stops a file that links a name to itself.
  for (let step = 0; step < 8 && !zoneTab.has(at); step += 1) {
    const next = links.get(at);
    if (next === undefined) return null;
    at = next;
  }
  return zoneTab.get(at) ?? null;
}

function generate(inputs) {
  const zoneTab = readZoneTab(inputs.zoneTab);
  const links = readLinks(inputs.backward);
  const countries = readPlaces(inputs.countries, 'countries.tsv', [...PLACES, NO_PLACE]);
  const overrides = readPlaces(inputs.overrides, 'overrides.tsv', [...PLACES, OTHER]);
  const codes = new Set(zoneTab.values());
  for (const code of overrides.keys()) {
    if (!codes.has(code)) throw new Error(`overrides.tsv: ${code} is not a country in zone.tab`);
  }
  const placeOfCountry = (code) => {
    const place = overrides.get(code) ?? countries.get(code);
    if (place === undefined) throw new Error(`countries.tsv has no row for ${code}, which zone.tab has`);
    if (place === NO_PLACE) throw new Error(`${code} has no place in countries.tsv and no row in overrides.tsv`);
    return place;
  };
  for (const code of codes) placeOfCountry(code);

  const byPlace = new Map(PLACES.map((place) => [place, []]));
  for (const name of new Set([...zoneTab.keys(), ...links.keys()])) {
    const code = countryOf(name, zoneTab, links);
    if (code === null) continue;
    byPlace.get(placeOfCountry(code))?.push(name);
  }
  const release = inputs.version.trim();
  const lines = PLACES.map((place) => `  ${place}: '${byPlace.get(place).sort().join(' ')}',`);
  return [
    '// GENERATED by tools/tally-places/generate.mjs. Do not edit by hand: change an input beside',
    '// the generator and run it again. A test fails when this file is not what it makes.',
    `// From the IANA time zone database ${release} (zone.tab and backward) and the United Nations`,
    '// M49 grouping of countries, with the overrides in tools/tally-places/overrides.tsv.',
    '// One line per place: every time zone name counted there. A name not here is `other`.',
    '',
    '/** The IANA time zone database release the table was made from. */',
    `export const PLACE_TABLE_RELEASE = '${release}';`,
    '',
    'export const PLACE_ZONES: Readonly<Record<string, string>> = {',
    ...lines,
    '};',
    '',
  ].join('\n');
}

function main(args) {
  const at = args.indexOf('--inputs');
  const dir = at === -1 ? HERE : args[at + 1];
  const read = (file) => readFileSync(join(dir, file), 'utf8');
  const text = generate({
    version: read('version'),
    zoneTab: read('zone.tab'),
    backward: read('backward'),
    countries: read('countries.tsv'),
    overrides: read('overrides.tsv'),
  });
  if (args.includes('--stdout')) {
    process.stdout.write(text);
  } else if (args.includes('--check')) {
    if (readFileSync(OUTPUT, 'utf8') !== text) {
      console.error('src/tally/place-table.ts is stale: run node tools/tally-places/generate.mjs');
      process.exitCode = 1;
    }
  } else {
    writeFileSync(OUTPUT, text);
    console.log(`wrote ${OUTPUT}`);
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
