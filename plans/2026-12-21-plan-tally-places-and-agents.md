# Plan — tally: sub-regions in place of six regions, and three counts of the browser's own description

**Status:** DRAFT, NOT READY. Pass 2 (two independent reviews, 2026-12-21) found that the
design as written does not deliver what the owner chose: § Pass 2 in the Review Log. Six
questions it raised are the owner's and are being walked; the design sections above the
Review Log are NOT yet rewritten to match and must not be built from. Nothing is built.

Parent: `discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md`. Contract:
`docs/TALLY-CONTRACT.md` (version 2). Base: croft-pwa `origin/main` `d469bdc`; croft-stack
`origin/main` at the commit that carries croft-tally 0.2.1.

## The problem

The overview page (`https://tally.croft.ing/overview/`, croft-tally 0.2.0) shows where use
comes from as six regions, and says nothing about what kind of device or browser the apps
are used on. The owner, 2026-12-21, walking the open questions:

- On a finer geographic view, offered six regions (A), 15 to 20 sub-regions (B) or countries
  (C): "if we can do B fine, and I'd also like to include some representation of user agent
  along w/ the representatino of tiem zone".
- On how the user agent is represented, offered three separate once-a-day counts not combined
  with anything (A), one combined count (B), or combined with sub-region (C): "A".

So two additions, both made the way the region counter already is: **the browser reduces
something it knows about itself to one word from a short closed list, and sends only that
word, once per day of use.** The receiver still never reads a time zone, a `User-Agent`
header or an address.

1. **Place:** about seventeen sub-regions, in place of the six regions.
2. **Agent:** three independent counts per device-day: browser family, system, device type.
   No versions. Not combined with each other or with place.

Each is a new word a person can be put in, so each is a change to what the apps disclose,
not only to a page.

## What exists (read 2026-12-21)

- Contract § 2: five kinds. The region kind is declared as `active_day` and sent as
  `active_day__<region>`, one of `africa`, `americas`, `asia`, `europe`, `pacific`, `other`,
  taken from the first word of `Intl.DateTimeFormat().resolvedOptions().timeZone` by a
  six-row table. It goes up by one the first time the app is used on a UTC day.
- `src/tally/contract.ts` `REGIONS`; `src/tally/kinds.ts` `regionOf(zone)`;
  `src/tally/tally.ts:327-345` counts the region after the first count of a day, when the
  registry declares a metric of type `region`. The built library is 84 KB unminified in all.
- croft-stack `croft-tally/src/contract.rs`: `REGIONS`, and a registry type enum
  (`page`, `feature`, `timing`, `move`, `region`) that says which wire names a declared
  metric expands to. A name with no declaration is dropped and counted as
  `dropped_undeclared`. `judge.rs` accepts wire `"v": 2` only; a registry is `"v": 1`.
- Both sides run the same hand-written cases, `tests/fixtures/tally/v2/fixtures.json`.
- The contract's own rule: "Until the receiver's first release, a change is made here
  together with its cases; after that release, a change is a new version beside this one."
  The receiver has released (0.1.0, 0.2.0, 0.2.1).
- Two apps send: croft-pwa and arecipe, each with `active_day` declared and disclosed
  ("one of six broad regions"). The receiver holds a copy of each registry
  (croft-stack `tally/deploy/registries/`), converged before a site sends a new name.
- The overview page reads `active_day__*` for its "Active devices" tile and its "Where,
  roughly" row (`croft-tally/overview/overview.js` `REGIONS`).
- The system zone table here lists 418 zones with a country each
  (`/usr/share/zoneinfo/zone.tab`). No app code reads `navigator.userAgent` today.

## The design

### Four new kinds, one rule

| Kind | Declared as | Names on the wire | Values |
|---|---|---|---|
| place | `active_place` | `active_place__<place>` | the sub-regions below |
| browser | `active_browser` | `active_browser__<browser>` | `chrome`, `safari`, `firefox`, `edge`, `other` |
| system | `active_system` | `active_system__<system>` | `android`, `ios`, `windows`, `macos`, `linux`, `other` |
| device | `active_device` | `active_device__<device>` | `phone`, `tablet`, `desktop` |

Each follows the region counter's rule exactly: it goes up by one the first time the app is
used on a UTC day, on the same trigger, with the same behaviour for sharing-off days and for
clear. An app declares any subset. The existing `region` kind stays in the contract and in
the receiver, unchanged, so nothing already stored or sent becomes invalid.

**Sub-regions (seventeen):** `northern_america`, `central_america`, `caribbean`,
`south_america`, `northern_europe`, `western_europe`, `southern_europe`, `eastern_europe`,
`northern_africa`, `sub_saharan_africa`, `western_asia`, `central_asia`, `southern_asia`,
`eastern_asia`, `south_eastern_asia`, `oceania`, `other`. These are the United Nations
geoscheme's sub-regions with the four Pacific groups joined as `oceania` and the four
sub-Saharan groups joined as one. Every one holds tens of millions of people.

**How a zone becomes a sub-region.** A table in the library from each zone name to its
sub-region, built once by a script that is kept in the repo with its inputs named and
dated, and whose output is a committed file a person can read. Its inputs: the zone table
(zone to country), the time zone database's list of links (so an old name such as
`Asia/Calcutta` gets the sub-region of the name it now points to: engines disagree on which
they report), and the geoscheme (country to sub-region). A test holds the table to every
name the three engines say they can report (the 464 measured), each either mapped or
listed by name as `other` on purpose. A zone not in the table, or anything
that is not a zone name (`UTC`, `+00:00`), is `other`. The table is never fetched.

**How a browser describes itself.** One pure function from what the page can read
(`navigator.userAgentData` where it exists: its brands, platform and mobile flag; else the
`navigator.userAgent` string, with `navigator.maxTouchPoints` to tell an iPad from a Mac) to
the three words. The rules are written in the contract as an ordered table and pinned by
cases, as the zone table is. The string itself is never stored, sent or logged. Known
limits, stated in the contract and on the panel's page: a browser built on Chrome that does
not say otherwise counts as `chrome`; every browser on an iPhone or iPad is Apple's engine
underneath, and is counted by the name it gives.

### The contract document

By its own rule this is a new version: `docs/TALLY-CONTRACT.md` becomes version 3, with § 2
extended and a note of what changed. **The report's shape does not change** (`"v": 2` on the
wire; a report is still an app, a day, a ticket and names with numbers), and neither does
the registry's (`"v": 1`; it gains four values for `type`). Decided by agent, for the
reviewer to attack: the document's version and the wire's `v` are different things, and
bumping the wire number would make every deployed page's reports refused for no change in
their shape. The v2 cases stay and run; a `v3/` cases file adds the new kinds.

### What each side does

- **Library (croft-pwa `src/tally/`):** the four closed lists in `contract.ts`; the zone
  table as its own module so an app that declares no `place` metric does not pay for it
  (measured, not assumed: § Phase 0); `placeOf(zone)` and `agentOf(reading)` in `kinds.ts`;
  `tally.ts` counts each declared kind beside the region; the panel needs no change, since
  it lists what the registry declares.
- **Receiver (croft-stack `croft-tally`):** four registry types and their value lists. No
  new route, no new stored field. A release (0.3.0).
- **Apps (croft-pwa site, arecipe):** each declares the four with a disclosure sentence
  (the owner's words, Q2), and **stops declaring `active_day`** in the same change, so a
  device is not counted in two place counters. Their usage pages say, where they describe
  what is counted, that the device's time zone and the browser's description are each
  reduced to one word on the device.
- **Overview page:** "Where, roughly" shows the seventeen in a fixed west-to-east order,
  grouped under the six continents' headings, and still shows the six-region row for days
  before the change; an "On what" card shows the three lists. "Active devices" is the
  place count from the change onward and the region count before it. Its caption gains:
  "and from the browser's own description of itself, reduced to a family, a system and a
  device type on the device."

### Order of landing (the rule that has held all feature long)

1. Contract v3, the cases, the library. Merged; changes no deployed site.
2. Receiver 0.3.0 released, pinned and converged (ask, with the dry run). It now accepts
   the new kinds and still accepts everything it did.
3. The receiver's copies of both registries updated and converged (the same converge).
4. croft-pwa's site, then arecipe (repinned to the library), each sending the new names.
5. The overview page (in the 0.3.0 release, so step 2 carries it).

## Reasoning

- **Why new kinds and not more values for `region`.** A closed list that grows changes the
  meaning of a name already stored. Seventeen sub-regions under a new name leaves every
  `active_day__europe` ever counted meaning what it meant.
- **Why the apps stop declaring `active_day`.** Two place counters for one device-day would
  double the "active devices" figure wherever both are summed, and would disclose the same
  fact twice at two grains.
- **Why three counts and not one.** The owner's choice. Each alone has at most six values.
  Joined they would be ninety, and joined with place over fifteen hundred: at today's
  traffic that is one device per cell.
- **Why no versions.** A version is the most identifying part of a browser's description
  and the least useful at this scale.
- **Why the table is built by a script and committed.** A hand-typed table of 418 rows is
  where an error hides; a fetched one is a network dependency in a library that has none.
- **Rejected:** deriving place from the connection's address (the receiver keeps none, by
  contract); a country (the owner chose sub-regions; more identifying, and a zone is not a
  country); reading the `User-Agent` header at the receiver (the contract says it is never
  read).

## Verified assumptions

| Claim | How | When |
|---|---|---|
| The region kind's rule and code | contract § 2; `tally.ts:327-345`; `kinds.ts` | 2026-12-21 |
| The receiver expands wire names from a registry type | `contract.rs` type enum | 2026-12-21 |
| Wire `v` is 2 and registry `v` is 1, each checked | `judge.rs:212`, `contract.rs:333` | 2026-12-21 |
| 418 zones, each with a country | `zone.tab` on this machine | 2026-12-21 |
| **Engines disagree on a zone's name.** Given `Asia/Kolkata`, Chromium 149 reports `Asia/Calcutta`; WebKit 26.5 reports `Asia/Kolkata`. Likewise `Asia/Saigon` / `Asia/Ho_Chi_Minh`, `Europe/Kiev` / `Europe/Kyiv`, `Asia/Katmandu` / `Asia/Kathmandu`, `America/Godthab` / `America/Nuuk`, `America/Buenos_Aires` / `America/Argentina/Buenos_Aires`. So the table must hold the old names AND the new. | Playwright, each engine, `timezoneId` set, reading `Intl…resolvedOptions().timeZone` | 2026-12-21 |
| What an engine can report: Chromium 418 names, WebKit and Firefox 445 each, 464 in the union. 19 of Chromium's and 27 of the others' are not in the system zone table (old aliases; `Etc/GMT±N`). Every name in the zone table is reported by at least one engine. | `Intl.supportedValuesOf('timeZone')` in each, compared with `zone.tab` (tzdata 2026f here; `tzdata.zi` there lists 253 links) | 2026-12-21 |
| Non-zones: `GMT` is reported as `+00:00` by Chromium and `UTC` by WebKit; `Etc/UTC` as `UTC` by both. These are `other`. | same probe | 2026-12-21 |
| `navigator.userAgentData` does not exist in WebKit or Firefox, and was absent in headless Chromium on a blank page (it needs a secure context). So the rules must reach all three words from the `userAgent` string alone, and treat `userAgentData` as a refinement where present. | same probe | 2026-12-21 |
| **NOT verified:** `userAgentData` in a real Chrome on a secure origin, desktop and Android; an iPad (no iOS device is registered) | Phase 0, on `localhost` and the registered phone with sharing off | — |
| **NOT verified:** the table's size in the built library, and that an app not declaring a place does not ship it | Phase 0, measured when the table exists | — |

## Phases (to be sized in the gap-analysis step)

- **Phase 0, discovery.** D1: what `Intl` reports as a zone in each engine for a sample of
  settings, including old alias names; the table must cover them. D2: `userAgentData` and
  `userAgent` in Chromium, WebKit and Firefox on desktop, and Chrome on the registered
  Android phone (with sharing off, per the standing rule); an iPad cannot be observed (no
  iOS device is registered) and is stated as such. D3: the table's size, and tree-shaking.
- **Phase 1, contract v3 and cases.** The document, `tests/fixtures/tally/v3/`, the judge.
- **Phase 2, the table and the two pure functions**, each with cases on both sides of every
  rule (a zone in each sub-region, an alias, a non-zone; each browser, system and device,
  and the orderings that matter: Edge before Chrome, Chrome-on-iOS, an iPad that says Mac).
- **Phase 3, the library counts them**, with the wiring test through `createTally` and the
  report the panel shows.
- **Phase 4, receiver 0.3.0** (croft-stack): types, cases, release.
- **Phase 5, the overview page** (in 0.3.0): the two cards, captured and approved.
- **Phase 6, registries, converge, sites.** External-write tier.
- **Phase 7, the record.**

## Delivery shape

PRs per repo in the order of § Order of landing; merge commits; claims before landing on a
main and before the converge; every converge asked with its dry run; previews removed after
merge. Check visits to published sites are made with sharing off, except the one supervised
visit per site that proves the new names arrive (owner, 2026-12-21).

**Concurrency:** sequential across repos by the landing order; within croft-pwa, phases 1
to 3 are sequential.

## Documentation impact

`docs/TALLY-CONTRACT.md` (v3), `docs/TELEMETRY.md`, `CHANGELOG.md`, the Metrics page copy;
arecipe `src/tally/registry.ts`, `docs/SECURITY.md` § Usage counts, the user guide's usage
entry, `CLAUDE.md` § Usage counts; croft-stack `croft-tally/README.md`, both registry copies,
`CHANGELOG.md`, the deploy test's pinned name counts; CroftC `.claude/DECISIONS.md`
(counting usage); the discovery roadmap log. Reverse search owed in the gap-analysis step.

## Open Questions

- **Q1, ANSWERED by the owner 2026-12-21: the seventeen as listed** ("A"), offered beside
  Mexico moved into Northern America, about twelve plainer groups, or his own grouping. The
  reason given with the recommendation: a recognised standard needs no defending, and the
  table can be generated from it with no hand edits.
- **Q2, ANSWERED by the owner 2026-12-21: the four sentences as written, plus one line
  under them** ("A"). The sentences, exactly:
  - place: "That the app was used on a given day, and in which of seventeen parts of the
    world, taken from this device's time zone setting (never from its address)."
  - browser: "That the app was used on a given day, and in which kind of browser (Chrome,
    Safari, Firefox, Edge or another), with no version."
  - system: "That the app was used on a given day, and on which kind of system (Android,
    iOS, Windows, macOS, Linux or another), with no version."
  - device: "That the app was used on a given day, and whether on a phone, a tablet or a
    desktop."
  - the line under them, on each app's usage page: "Each of these is worked out on this
    device and sent as a single word. The time zone and the browser's full description are
    never sent."
  That a browser built on Chrome is usually counted as Chrome is said in the contract and
  the documentation, not in the sentence a visitor reads (the owner accepted this with A).
- **Q3 (ADVISORY; decided by agent): browsers built on Chrome count as `chrome`** unless they
  say otherwise; no extra families (Samsung Internet, Brave, Opera) in the first list.
- **Q4 (ADVISORY; decided by agent): the six-region counter is retired from both apps in
  the same change**, not run alongside.
- Decided by agent: wire `v` stays 2; four new kinds, not more values for `region`; the
  table committed and generated by a kept script.

## Review Log

### Pass 1: drafted — 2026-12-21

Written by the session that built the overview, late in a long session and after context
compaction: not a fresh context. The gap-analysis step is not yet run.

### Pass 1: owner walk and local probes — 2026-12-21

Q1 and Q2 walked one per message and answered ("A" to each); the answers are written into
§ Open Questions with the options that were offered. Phase 0's local probes were run on the
three engines Playwright carries (Chromium 149, WebKit 26.5, Firefox 151) on blank pages:
the zone-name and self-description rows of § Verified assumptions. Firefox refused the old
alias names as a setting, so its reporting of them is not measured.

### Pass 1: Gap-analysis step — 2026-12-21

Reverse search terms over croft-pwa, arecipe, croft-stack, fun, `discovery/alpha/plans` and
`CroftC/.claude` (shared checkouts at their mains, plans and session trails excluded):
`active_day` 29 files, `REGIONS` 11 (three of them arecipe's unrelated seasonality
regions), "six broad regions" / "six regions" 14, `regionOf` 5.
Base: croft-pwa `d469bdc`.
**Found:**
- croft-stack keeps its OWN COPY of the cases and the example registry
  (`croft-tally/tests/fixtures/fixtures.json`, `registry.example.json`), a registered copy
  (`CroftC/.claude/SHARED-CODE.md`). The plan said "both sides run the same file" as if it
  were one file. A `v3/` cases file here means a second copy there, in the receiver's phase,
  with the register's row updated.
- The receiver's tests pin name counts per app (`tally_deploy.rs`: 43 and 96 wire names).
  Retiring `active_day` (6 names) and adding four kinds (17 + 5 + 6 + 3 = 31) moves each by
  +25; both numbers and their comments change in the registry-copy step.
- The overview page has the six regions in three files (`overview.js`, `index.html`'s
  caption, `capture.mjs`'s fixture) and its tests in a fourth.
- Apps' own tests pin `active_day` and the phrase "six broad regions" (arecipe six files,
  croft-pwa nine). Each app's change carries them.
- fun does not count yet: nothing to change there, and M6 should start from the new kinds.
**Concurrency:** no changes; sequential by the landing order.
**Changed:** this entry; § The design now names the links input and the 464-name test.
**Confirmed:** no file outside the three repos names the region counter; nothing reads
`navigator.userAgent` today.

### Pass 2: independent review — 2026-12-21

Two reviewers in fresh contexts, given the plan, the code of all three repos and the method
file, and not the author's conclusions. Both read code; neither ran or changed anything.

**Privacy and the contract. One blocker.**

- **B1. The four words arrive and are stored together, so "three separate counts, not
  combined" does not hold at this traffic.** A device's first report of a day carries every
  waiting name (`ledger.ts:139`); the receiver writes a report as one transaction
  (`service.rs:205`); the overview serves exact rows including today, so two reads minutes
  apart, each family up by one, is one device's place, browser, system, device and the pages
  it opened; and the public file writes zero exactly and 1 to 4 as "fewer than 5"
  (`publish.rs:27-31`), so on a one-device day the non-zero names ARE that device's tuple,
  in public. About 1,530 cells against a handful of devices a day. Splitting the counts
  into separate reports does not help: the day's marginals still give the tuple. What does:
  sending place plus exactly ONE of the three agent kinds, chosen at random per device-day
  (each agent count becomes a one-in-three sample; shares stay unbiased; the combination
  never leaves the device), and a floor that hides non-zero presence for these kinds on the
  overview and in the public file. **The owner's question (QA below).**
- S1. The line the owner approved under the four sentences is false as worded: the
  `User-Agent` header travels with the same request (contract line 69). **Owner's (QB).**
- S2. Sentences already shown that become untrue: the panel's "nothing about you or this
  device" (`panel.ts:131-133`) and "your browser's name … not in the report" (`:154-156`);
  arecipe's "arecipe sends nothing about you" (`src/pages/settings.ts:406`) and
  `docs/SECURITY.md:203,224`; contract `:69`, `:286`; `docs/TELEMETRY.md:60-62`. The plan
  said the panel needs no change. It does.
- S7. Nothing tells a visitor who left sharing on that four new facts are now sent: the
  panel lists the registry with no "new" marker and records nothing about what was seen.
  **Owner's (QC).**
- S8. Drop `userAgentData`: it exists in one engine, needs a secure context, and its
  brands would make two code paths disagree. An ordered rule table from the string alone
  was proposed; its judgement calls are the **owner's (QE)**.
- N1. "Tens of millions of people" was the wrong population: for these apps several
  sub-regions will sit at zero or one, and `other` is a small distinctive bin, not a refuge.

**Feasibility and delivery. Three blockers.**

- B1. Removing `active_day` from the receiver's copies would drop counts already on
  devices (unsent counts live 35 days; cached old bundles keep producing them; the receiver
  drops an undeclared name and the client then marks it refused for good). The copies keep
  `active_day` for at least 35 days after each site's change, a deliberate divergence
  recorded in `SHARED-CODE.md`, with a dated removal step. Pinned counts move by +31.
- B2. The deployed receiver (0.2.1) will not START on a registry with an unknown `type`
  (`contract.rs:374`, `main.rs:56-58`). So: code and release first with the delivered
  copies untouched; then ONE commit carrying the pin and both copies; rollback is that
  whole commit, never the pin alone.
- B3. Phases were unsized. A ten-phase list with write-sets was proposed and is adopted
  when the design is rewritten.
- S1. "An app that declares no place does not pay for the table" cannot hold as designed:
  one export, a runtime decision. Measured: about 9 KB, 3.5 KB compressed, on an 84 KB
  library. Either every app pays it, or the app passes the function in
  (`croft-pwa/tally/place`). **Owner's (QF), or decided by agent.**
- S2, S3. The generator must take the zone table's country first and follow a link only for
  a name absent from it (106 of 418 names are links to a zone in ANOTHER country: Reykjavik
  to Abidjan, Oslo to Berlin). "No hand edits" was false: Taiwan is not in the UN list,
  Antarctica has no sub-region, and Russia's Asian zones fall in Eastern Europe.
  **Owner's (QD).** Inputs are committed from a named IANA release, with a test that
  regenerating equals the committed table.
- S4. One day stamp serves all kinds. On the day of the change a device already stamped by
  the old bundle gets none of the new words: an undercount for a day, never a double count.
  "Active devices" is the SUM of the old and new place counts for every day.
- S5, S6, S7. The overview matches kinds by type, not by name prefix; seventeen tiles do not
  fit a phone, so a ranked list; iPhone and iPad rows are "from documentation, not
  observed" with a device-queue item; the receiver's copied cases need a second pinned file.

**Sound, per both:** wire `v` staying 2; new names sent early are dropped with a 200, never
a refused report; stored history is unaffected; the receiver's memory links nothing.

**Open for the owner, to be walked one per message:** QA linkage; QB the corrected line;
QC how a visitor learns of the new counters; QD Russia, Taiwan, Antarctica; QE ChromeOS,
Samsung and Opera, in-app browsers; QF who pays for the table.

### Owner walk after pass 2 — 2026-12-21

- **QA (linkage), ANSWERED: ship as designed.** Offered: (A) place plus one of the three
  agent kinds at random per device-day, with small non-zero counts hidden; (B) sub-regions
  only, agent counts later; (C) as designed, accepting it, with the public file fixed;
  (D) no agent counts. The owner, quoting the public-file example back: "I'm not worried
  about this … at the datapoints and scale here, it's still anon enough by the time the
  telemtry receiver sees it and crutually we are incrememtning counts server side, not
  collecting user data". So: all four counters are sent as designed, on every device-day;
  no sampling; no change to how the public file or the overview show small counts. The
  reviewer's finding stands as a recorded property of the design (at a handful of devices a
  day, a day's non-zero names can describe one device), accepted by the owner. The
  consequence for wording is unchanged and still binding: no sentence a visitor reads may
  say the counts cannot be related to one another or to a device; the sentences say what
  is sent.

- **QB (the line under the four sentences), ANSWERED 2026-12-22.** The owner first set
  the scope: "let's be clear we are talkinga bout what is persisted and seen by the
  telemtry server, not the serving http server (which is github pages atm)". Then chose
  ("A") the line plus a scope sentence:
  - under the four: "Each of these is worked out on this device and reaches the usage
    receiver as a single word. The receiver never reads or stores the time zone or the
    browser's full description."
  - near the top of each app's usage page: "This page is about what the usage receiver gets
    and keeps. The host that serves these pages is separate, and sees what any web host
    sees."
  This scope governs every sentence the change touches (pass 2's S2 list): each is reworded
  as a statement about the usage receiver, not about the device or the request.

- **QC (how a visitor learns the list has grown), ANSWERED 2026-12-22: nothing extra**
  ("C"). Offered: (A) a date on each counter in the list; (B) that, plus holding the new
  counters back until the usage page has been opened once; (C) nothing extra, the list is
  complete and public and that is the disclosure. So no `since` field, no marker and no
  gating. The change is still written in each app's changelog, as every user-visible
  change is.

- **QD (places the standard does not settle), ANSWERED 2026-12-22: follow the standard
  where it speaks and fill the two gaps plainly** ("A"). Russia's eighteen `Asia/*` zones
  are `eastern_europe`, as the standard assigns the country; `Asia/Taipei` is
  `eastern_asia`; the ten `Antarctica/*` zones are `other`. Offered beside a geographic
  split of Russia with an eighteenth sub-region, or the owner's own placement. These three
  are the generator's whole overrides list, each with this line as its reason, and the
  overview notes that sub-regions follow the United Nations grouping by country.

## Next pass

Walk QE and QF, rewrite the design to the answers and to pass 2, then pass 3. Paste:
`/phase-plan pass2 /Users/cpettet/git/chasemp/CroftC/worktrees/usage-measurement/croft-pwa/plans/2026-12-21-plan-tally-places-and-agents.md`

- Risks for pass 2 to attack first: whether three agent counts plus a place count, sent in
  one report from one device on its first use of a day, re-identify that device to the
  receiver in practice even though they are stored separately (they arrive together); the
  wire `v` decision; the iPad case nobody can observe; alias zone names.
