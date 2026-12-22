# Plan — tally: seventeen sub-regions, and four counts of what the browser is

**Status:** DONE and observed, 2026-12-22 (§ Execution Log). Passes 1, 2 and 3 were done
first; the owner's eight answers (2026-12-21 and -22) are in § Decisions, and the design
below was rewritten to them and to pass 2 before anything was built. History, including the
design this replaced, is in the Review Log.

Parent: `discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md`. Contract:
`docs/TALLY-CONTRACT.md` (version 2). Base: croft-pwa `origin/main` `d469bdc`; croft-stack
`origin/main` with croft-tally 0.2.1 deployed.

## The problem

The overview page (`https://tally.croft.ing/overview/`) shows where use comes from as six
regions, and nothing about what the apps are used on. The owner asked for a finer place and
for "some representation of user agent along w/ the representatino of tiem zone".

Both are made the way the region counter already is: **the browser reduces something it
knows about itself to one word from a short closed list, and that word is what reaches the
usage receiver, once per day of use.**

## Decisions (the owner's, in order; each was offered with alternatives recorded in the Review Log)

1. **Place: seventeen sub-regions**, the United Nations grouping with the Pacific as one
   and Sub-Saharan Africa as one.
2. **What the browser is: separate once-a-day counts**, no versions: the browser as it
   names itself, the engine underneath, the system, and the device type.
   ("why not count both distinctly", on naming a browser by its name or by its engine.)
3. **Linkage is accepted.** At a handful of devices a day, a day's non-zero names can
   describe one device, to the operator and in the public file. The owner: "at the
   datapoints and scale here, it's still anon enough by the time the telemtry receiver sees
   it and crutually we are incrememtning counts server side, not collecting user data". No
   sampling, no extra hiding of small counts.
4. **Scope of every promise: the usage receiver.** "we are talkinga bout what is persisted
   and seen by the telemtry server, not the serving http server (which is github pages atm)".
5. **No notice beyond the list itself** when counters are added. The list is complete and
   public; the change is in each app's changelog.
6. **Russia whole in Eastern Europe; Taiwan in Eastern Asia; Antarctica in Other.**
7. **Awkward browsers are counted as what they call themselves**, and the engine counter
   says what is underneath. ChromeOS is system `other`.
8. Decided by agent, the owner may overrule: every app that installs the library carries
   the zone table (about 3.5 KB compressed on an 84 KB library); all three apps will
   declare a place, and a second export to avoid it for nobody is machinery without a user.
   A phone asking for the desktop site counts as a desktop, because it says it is one; a
   device that is none of the three types counts as a desktop.

## The words a visitor reads (approved; exact)

Per counter, in each app's public list and on its usage page:

- place: "That the app was used on a given day, and in which of seventeen parts of the
  world, taken from this device's time zone setting (never from its address)."
- browser: "That the app was used on a given day, and in which kind of browser (Chrome,
  Safari, Firefox, Edge or another), with no version."
- engine: "That the app was used on a given day, and on which browser engine (Chromium,
  WebKit, Gecko or another), with no version."
- system: "That the app was used on a given day, and on which kind of system (Android,
  iOS, Windows, macOS, Linux or another), with no version."
- device: "That the app was used on a given day, and whether on a phone, a tablet or a
  desktop."

Under them, on each usage page: "Each of these is worked out on this device and reaches the
usage receiver as a single word. The receiver never reads or stores the time zone or the
browser's full description."

Near the top of each usage page: "This page is about what the usage receiver gets and keeps.
The host that serves these pages is separate, and sees what any web host sees."

Sentences already shown that this change makes untrue are reworded as statements about the
usage receiver (pass 2's list): the panel's "nothing about you or this device" and "your
browser's name … not in the report"; arecipe's Settings "arecipe sends nothing about you"
and `docs/SECURITY.md`; contract lines on the user-agent; `docs/TELEMETRY.md`. Their new
words are drafted in the phase that changes them and shown to the owner in that PR.

## The design

### Five new kinds, one rule

| Kind | Declared as | On the wire | Values |
|---|---|---|---|
| place | `active_place` | `active_place__<v>` | the seventeen below |
| browser | `active_browser` | `active_browser__<v>` | `chrome`, `safari`, `firefox`, `edge`, `other` |
| engine | `active_engine` | `active_engine__<v>` | `chromium`, `webkit`, `gecko`, `other` |
| system | `active_system` | `active_system__<v>` | `android`, `ios`, `windows`, `macos`, `linux`, `other` |
| device | `active_device` | `active_device__<v>` | `phone`, `tablet`, `desktop` |

Each goes up by one the first time the app is used on a UTC day, on the region counter's
trigger and under its ONE day stamp, for every kind the app declares. The `region` kind
stays in the contract and the receiver, unchanged.

**Sub-regions:** `northern_america`, `central_america`, `caribbean`, `south_america`,
`northern_europe`, `western_europe`, `southern_europe`, `eastern_europe`, `northern_africa`,
`sub_saharan_africa`, `western_asia`, `central_asia`, `southern_asia`, `eastern_asia`,
`south_eastern_asia`, `oceania`, `other`.

**The zone table.** Generated by a script kept in `tools/`, from inputs committed beside it:
the zone table and the list of links from one named IANA time zone database release (public
domain), and a hand-kept country-to-sub-region file with its source and date. Rule: a
name's country is the zone table's; a link is followed only for a name the zone table does
not have (106 of 418 names are links to a zone in another country, so link-first would put
Reykjavik in Africa). Overrides, the whole list: Taiwan `eastern_asia`; Antarctica `other`.
(Russia needs none: by country it is `eastern_europe`.) A name with no country, and anything
that is not a zone name (`UTC`, `+00:00`, `Etc/GMT+5`), is `other`. The output is a
committed, readable file: one line per sub-region. Tests: regenerating equals the committed
table; every name the three engines can report (a committed list of the 464 measured,
refreshed when Playwright is) is either mapped or named as `other` on purpose.

**What the browser is.** One pure function from `navigator.userAgent` and
`navigator.maxTouchPoints`, nothing else (`userAgentData` is not used: one engine has it,
it needs a secure context, and it would make two answers). Ordered rules, first match wins:

- browser: `EdgA` `EdgiOS` `Edg/` → edge; `OPR` `OPT` `SamsungBrowser` `; wv)` `FBAN` `FBAV`
  `Instagram` → other; `FxiOS` `Firefox/` → firefox; `CriOS` `Chrome/` → chrome; `Safari/`
  with `Version/` → safari; else other.
- engine: on iOS (see system) → webkit; `Gecko/` with `Firefox/` → gecko; `Chrome/` or
  `Chromium/` → chromium; `AppleWebKit/` → webkit; else other.
- system: `Android` → android; `iPhone` `iPad` `iPod`, or `Macintosh` with more than one
  touch point → ios; `Windows` → windows; `Macintosh` → macos; `CrOS` → other; `Linux`
  `X11` → linux; else other.
- device: `iPhone` `iPod`, or `Android` with `Mobile` → phone; `iPad`, a touch Macintosh,
  or `Android` without `Mobile` → tablet; else desktop.

Each row has a case with a real string. iPhone and iPad rows are marked "from
documentation, not observed" (no iOS device is registered) and cite the vendor's published
strings; a device-queue item is filed for them.

### The contract document

Version 3 of `docs/TALLY-CONTRACT.md`, by its own rule. The report's shape and wire `"v": 2`
do not change; the registry's `"v": 1` gains five values for `type`. § 3's name limit
arithmetic gains the five multipliers. The lines about the user-agent are reworded to the
header and the string. The v2 cases stay; `tests/fixtures/tally/v3/` adds the new kinds.

### Each side

- **Library:** the lists in `contract.ts`; the table and `placeOf`, `agentOf` in their own
  modules; `tally.ts` counts every declared once-a-day kind under the one stamp, and
  returns before stamping when the app declares none. The panel's two sentences change.
- **Receiver 0.3.0:** five registry types and their lists; its own copy of the v3 cases
  with a second pinned hash. No new route or stored field.
- **Apps:** declare the five, stop declaring `active_day`, add the two page sentences.
- **Receiver's registry copies:** gain the five kinds and KEEP `active_day` for 35 days
  after the later of the two sites changes (unsent counts live that long; cached old
  bundles keep producing them), then lose it on a dated step. A deliberate difference from
  the apps' own lists, recorded in `CroftC/.claude/SHARED-CODE.md`.
- **Overview:** kinds are matched by the `type` the route already returns, not by name
  prefix. "Active devices" is the sum of the old and new place counts for every day. "Where,
  roughly" is a ranked list of sub-regions under six continent headings from a fixed table,
  with the six-region row shown for days that have it, and a note that sub-regions follow
  the United Nations grouping by country. A new "On what" card has four ranked lists.

### On the day of the change

A device already stamped that day by the old bundle gets none of the new words that day:
an undercount for one day, never a double count. A device holding an unsent
`active_day__*` count sends it as before, and the receiver still accepts it.

## Order of landing

1. croft-pwa: contract v3, cases, table, functions, counting. Merged; no site changes
   what it sends (the site's registry is untouched).
2. croft-stack PR A: receiver code, version 0.3.0, the cases copy, the overview. The
   delivered registry copies are NOT touched (the running 0.2.1 will not start on a type
   it does not know).
3. Tag, release, pre-place the tarball.
4. croft-stack PR B, ONE commit: the pin, both registry copies, the pinned name counts
   (78 and 131; the plan first said 74 and 127, before the engine kind made the five kinds
   35 names). Dry run, the owner's word, converge. Rollback is that whole commit.
5. croft-pwa's site: registry, sentences, tests. Merge is deploy. One supervised visit.
6. arecipe: repin, registry, sentences, tests. Merge is deploy. One supervised visit.
7. The record; and, dated 35 days after step 6, `active_day` leaves the receiver's copies.

## Phases

| # | Repo | Goal | Write-set | Done when |
|---|---|---|---|---|
| P1 | croft-pwa | Contract v3 and its cases | `docs/TALLY-CONTRACT.md`, `tests/fixtures/tally/v3/` (cases + example registry), `src/tally/contract.ts` + `judge.ts` | every v2 and v3 case passes the judge; a case per kind and per refusal |
| P2 | croft-pwa | The zone table | `tools/` generator + committed inputs + overrides, the generated table module, its tests (one unit) | regenerate equals committed; the 464 names covered; the three overrides tested by name |
| P3 | croft-pwa | The two pure functions | `src/tally/place.ts`, `src/tally/agent.ts`, their tests | a case per rule row, both sides of each ordering (Edge before Chrome; Android before Linux; Chrome on iOS is webkit; a touch Macintosh is an iPad) |
| P4 | croft-pwa | Counting | `src/tally/tally.ts`, `index.ts`, core tests | through `createTally`: one stamp, every declared kind once, none declared means no stamp, GPC and sharing-off as for region |
| P5 | croft-pwa | The panel's sentences | `src/tally/panel.ts`, its tests, `docs/TELEMETRY.md` | owner sees the reworded sentences in the PR |
| P6 | croft-stack | Receiver 0.3.0 | `contract.rs`, the cases copy + pin, `tally_contract.rs` | both case files pass; a registry with an unknown type is still refused, by test |
| P7 | croft-stack | The overview | `overview.js`, `index.html`/css, tests + `capture.mjs` | gate job green; **the owner approves a capture** |
| P8 | croft-stack | Release, pin and copies, converge | tag; one commit: `group_vars`, both copies, `tally_deploy.rs` | observed on the host; a second converge at changed=0 |
| P9 | croft-pwa | The site sends them | `src/tally-registry.ts`, the Metrics page, tests | supervised visit: the new names arrive, nothing dropped |
| P10 | arecipe | arecipe sends them | pin, `src/tally/registry.ts`, `usage.ts`, Settings, tests, docs | the same |
| P11 | all | The record | docs and registers below; the dated removal filed | — |

Test edges named: a zone in each sub-region, an old alias and its new name giving the same
answer, the three overrides, a non-zone; each rule row; the day stamp at 23:59:59 and
00:00:00 UTC; a registry declaring one, three and all five kinds. P2, P3, P4 and P6 end
with the mutation step.

## Verified assumptions

| Claim | How | When |
|---|---|---|
| The region kind's rule and code; one day stamp | contract § 2; `tally.ts:327-345` | 2026-12-21 |
| A client sends what its ledger holds whatever the registry now says | `ledger.ts:139` (pass 2) | 2026-12-21 |
| The receiver expands wire names from a registry type, and will not start on an unknown one | `contract.rs:372-374`, `main.rs:56-58` (pass 2) | 2026-12-21 |
| Wire `v` 2 and registry `v` 1 are each checked, and neither needs to change | `judge.rs:212`, `contract.rs:333` | 2026-12-21 |
| Engines disagree on a zone's name (Chromium reports `Asia/Calcutta`, WebKit `Asia/Kolkata`; six such pairs measured) | Playwright, three engines | 2026-12-21 |
| 464 names across the engines; 106 of the zone table's 418 are links to another country's zone; 33 have no country | `Intl.supportedValuesOf`, `zone.tab`, `tzdata.zi` (2026f) | 2026-12-21 |
| The table is about 9 KB, 3.5 KB compressed | measured by the reviewer | 2026-12-21 |
| `userAgentData` is absent in WebKit and Firefox | same probe | 2026-12-21 |
| **NOT verified:** the rule rows' strings for Android Chrome and Samsung Internet on a real phone | P3, on the registered Samsung with sharing off | — |
| **NOT verified, and cannot be here:** iPhone and iPad | from documentation; device-queue item | — |

## Delivery shape

PRs per repo in the landing order; merge commits; a claim before landing on a main and
before the converge; the converge asked with its dry run; previews removed after merge.
Check visits to published sites with sharing off, except one supervised visit per site
(owner, 2026-12-21). Merges in this feature need no ask (owner, 2026-11-30).

**Concurrency:** sequential by the landing order.

## Documentation impact

croft-pwa: `docs/TALLY-CONTRACT.md`, `docs/TELEMETRY.md`, `CHANGELOG.md`, `CLAUDE.md`
§ Structure, `TODO.md`, the Metrics page. arecipe: `src/tally/registry.ts`,
`docs/SECURITY.md`, the user guide's usage entry, Settings, `CLAUDE.md` § Usage counts, six
test files. croft-stack: `croft-tally/README.md` (the public file gains up to 35 names a
day), both registry copies, `CHANGELOG.md`, `docs/RUNBOOK.md`, the overview's four files.
CroftC: `SHARED-CODE.md` (the cases rows; the copies' deliberate difference),
`DECISIONS.md`, generated `DEPLOYED.md`. discovery: the roadmap log.

## Open Questions

None blocking. Filed, not built: a notice when counters are added (the owner chose none);
sampling or hiding small counts (the owner accepted the linkage); a label for Samsung
Internet or ChromeOS if `other` proves large.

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

- **QE (awkward browsers), ANSWERED 2026-12-22.** Offered: (A) count each as what it calls
  itself; (B) by what is underneath; (C) add labels; (D) a mix. The owner: "I think a and
  b, why not count both distinctly". Read back to him as a fifth once-a-day counter, the
  engine (`chromium`, `webkit`, `gecko`, `other`), beside the browser as it names itself,
  with ChromeOS as system `other` and a fifth sentence; he answered "A is fine".
- **QF (who carries the table): decided by agent**, the owner may overrule: every app
  carries it.

### The design rewritten — 2026-12-22

Everything above the Review Log was replaced with a design that follows the eight answers
and pass 2. What the first design had that this one does not: four kinds (no engine);
`userAgentData`; link-following for every zone name; "no hand edits"; `active_day` removed
from the receiver's copies at once; the receiver's pin and copies described as "the same
converge" without "one commit"; a table an app could avoid paying for; a line under the
sentences that said the browser's description is "never sent".

### Pass 3: Quality Gates — 2026-12-22

Run in the authoring session (not a fresh context), after the rewrite. Deliverable anchor:
the overview shows sub-regions and four lists of what the apps are used on, from counts
both published sites send; observed by a supervised visit to each site and read back on the
host.
**Found and fixed:**
- P1 to P3 had no wiring test of their own: stated here that P4 is where each is driven
  through `createTally` and the report a visitor's panel shows, and P9 and P10 through a
  real visit; a function that exists but is not called from `tally.ts` fails P4.
- The docs were spread correctly except the changelog: each of P1 to P5 that changes what an
  installing app sees writes its own `CHANGELOG.md` entry (one context, `tally`), not P11.
- P7's capture fixture must include a day that has BOTH the old and the new place counts
  (the day of the change), since "Active devices" sums them.
- P8 names its read-backs: the binary's sha256, `tally show` listing no `dropped_undeclared`
  growth, both copies' hashes on the host, the second converge at changed=0.
**Confirmed:** every phase is test-first with named edges; P8 to P10 are the external-write
tier (dry run, supervised run with read-back); sequential; no hedge without an owner.

## Execution Log

### 2026-12-22: P1 to P10

Built in one day by the authoring session with four subagents (P1 to P5; P6 and P7; P9;
P10), each phase test-first with a commit-first mutation step, each reviewed by re-running
tests on the pinned toolchains. croft-pwa #44 (P1 to P5, main `6649151`) and #45 (P9);
croft-stack #73 (P6, P7) and #74 (P8, one commit); arecipe #121 (P10). The converge and
both supervised visits are in croft-stack `sessions/2026-12-22-tally-030-places-and-agents.md`.

Counts at the end: croft-pwa 1098 unit and 150 e2e; receiver 165 tests and 16 page tests
plus the browser checks; arecipe 1355 unit and 372 e2e. No dependency added anywhere.

**Observed:** both published sites send one name of each of the five kinds on the first use
of a day, the receiver adds them and drops nothing, a visit with sharing off makes no
request, and each usage page shows the two page sentences. On the day of the change
arecipe's totals hold both `active_day` and the new kinds, as planned.

**Differs from the plan:**

1. The five kinds are 35 names (17 + 5 + 4 + 6 + 3), not 31; the copies are 78 and 131.
2. Opera is matched on `OPR/` and `OPT/` with the slash: Android 8 build numbers begin
   `OPR`, and a bare match would count that Chrome as another browser.
3. Where the database marks a link `#= X`, X is followed; otherwise `Iceland` would land in
   Africa. Seven link-only names still land where their link leads and are wrong; one of
   them is ever reported by an engine (`America/Coral_Harbour`, Chromium's name for
   Atikokan in Canada, counted as `central_america`). They are in contract § 2 and pinned
   by a test named KNOWN LIMIT. Fixing them is a per-name overrides file, not built.
4. The library carrying the table grew every page of this site by 4.3 KB compressed; the
   page budget went from 20 KB to 24 KB, with the number recorded (`docs/PRACTICES.md`).
5. The second panel sentence is longer than drafted, because "never reads" would have been
   false for the connection's address (used to limit reports, not stored) and the site a
   report came from (checked, not stored). Owner-approved as built.
6. This site does not publish its `tally-registry.json` (`TODO.md` § 4), so the receiver's
   copy was made from the registry module, as before.
7. The overview lists sub-regions and the "On what" values in a fixed order, not ranked;
   the owner approved the capture with that.
8. arecipe's Settings sentence and a sentence in its user guide were reworded
   (owner-approved); its guide still says the totals have "nothing in them about you",
   filed in arecipe `TODO.md`.

**Not verified:** no phone or tablet made a supervised visit; iPhone and iPad rules rest on
documented strings (`TODO.md` § 5 has both device items).

**Left open, the owner's:** when, or whether, `active_day` leaves the receiver's copies
(croft-stack `TODO.md`: the overview draws only declared counters, so removing it takes
the six-region history off the page). A label for Samsung Internet or ChromeOS if `other`
proves large. The seven mis-placed link names.

## Next pass

None. What is left is the list above.
