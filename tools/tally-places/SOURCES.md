# Where the place table's inputs came from

`generate.mjs` makes `src/tally/place-table.ts` from the files in this directory. This file
records where each came from, and when. Run `node tools/tally-places/generate.mjs` after
changing any of them; `tests/unit/tally-place-table.test.ts` fails if the committed table is
not what the generator makes.

## The time zone database: release 2026f

| File here | What it is |
|---|---|
| `version` | The release's own `version` file: `2026f`. |
| `zone.tab` | The zone table: country code, coordinates, zone name. 418 names, 247 countries. sha256 `e2e8e31c4e10f44576c79345e76060591dbb3eef6ce14e006afc8a373caa9593` |
| `backward` | Links from old or merged names to current ones. 252 links. sha256 `b8296b9ef1ece72d813878132c0f17e2c52b26af6004eeb9c37d049b64cd9401` |

All three are copied unchanged from one tarball:

- URL: `https://data.iana.org/time-zones/releases/tzdata2026f.tar.gz`
- sha256 of the tarball: `01b4a91cec5167ed48c11e8ab78f2048cead78ce94b0cafcad0ae8c5a3044d3d`
- Retrieved: 2026-12-22. The list of releases was read at
  `https://data.iana.org/time-zones/releases/` the same day; 2026f was the newest.
- Both data files are in the public domain, as each says in its own header.

To move to a newer release: replace the three files from one tarball, update the hashes
here and in the test, run the generator, and read the diff of the table.

## Countries: the United Nations M49 listing

`countries.tsv` gives every country code in `zone.tab` one place. It is kept by hand, from:

- United Nations Statistics Division, "Standard country or area codes for statistical use
  (M49)", the overview listing.
- URL: `https://unstats.un.org/unsd/methodology/m49/overview/`
- Retrieved: 2026-12-22 (the English table on that page; 248 rows).

Its header says how the listing's groups become the sixteen places. The listing has no
sub-region for Antarctica (`AQ`) and does not list Taiwan (`TW`); those two rows hold `-`.

## Overrides: the owner's decisions

`overrides.tsv` is the whole list, each row with its reason (owner, 2026-12-22): Taiwan is
`eastern_asia`; Antarctica is `other`. Russia needs no row: the listing puts the country in
Eastern Europe, so its zones in Asia are `eastern_europe` too. A new row is the owner's to
add.

## The names browsers report

`tests/fixtures/tally/places/engine-zones.json` is the union of
`Intl.supportedValuesOf('timeZone')` in the three engines Playwright 1.61.1 carries
(Chromium 149.0.7827.55, WebKit 26.5, Firefox 151.0), measured on a blank page on
2026-12-21: 464 names. `other-on-purpose.tsv` beside it lists the 37 of them that have no
place, each with its reason.

## What the browser is: the user-agent strings

`tests/fixtures/tally/v3/agents.json` holds the strings the browser, engine, system and
device rules are tested with. Each case names its own source: a vendor's documentation page
with the date it was read, or the engine it was observed in.
