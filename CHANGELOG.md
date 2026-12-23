# Changelog — croft-pwa

What changed for a reader of the site and for the repos that treat it as the reference
(`docs/CI.md`, `docs/WEB-TESTING.md`, `docs/ACCESSIBILITY.md`, `docs/MOBILE-FIRST.md` are
canonical for the workspace). It deploys from `main` (Pages), so landing *is* releasing:
sections are months, each entry dated by its landing. Per `CroftC/.claude/CHANGELOGS.md`,
the branch that changes something a consumer runs adds its entry here before it lands.
Started 2026-08-29; earlier history is in `git log`.

Contexts: site · pds-walker · tally

## 2026-12

- **site:** (2026-12-23) a publish that is waiting for another to finish is no longer cancelled
  when a third arrives (`queue: max` on both writers of `gh-pages`). `docs/CI.md` § 4 has the
  reason; a site with its own publish job needs the same line.
- **site:** (2026-12-23) the package also carries `scripts/pages-deploy.sh` and
  `tools/serve.mjs`, so another site can run the publish script and the test server from its
  pinned copy of croft-pwa instead of keeping its own. Both are unchanged. The publish script
  has tests for the first time. `docs/PREVIEWS.md` § Using this from another site.
- **site:** (2026-12-22) `docs/DESIGN.md` § Copy says when *Sign in with Bluesky* is allowed:
  on a button that goes straight to Bluesky's own sign-in page, never as a heading. The
  survey row for forage describes its current sign-in card.
- **site:** (2026-12-22) `docs/CI.md` rule 7 says how to retry a browser install for real: stop
  the `apt-get` the timed-out attempt leaves behind, and prefer many short attempts. From
  three fun shards that went red with a retry already in place.
- **tally:** (2026-12-22) on the usage panel "Turn sharing off" is now the button that stands
  out (`classes.primaryButton`), as the roadmap asks. "Send now" had that place; it and
  "Turn sharing on" are ordinary buttons. The Metrics page changes with it. An app takes the
  change with its next pin.
- **tally:** (2026-12-22) the two sentences about the usage receiver are exported, as
  `RECEIVER_SCOPE` and `ONCE_A_DAY_NOTE`, so an app no longer copies them. `renderPanel`
  gains one option, `countersNote`: a sentence shown directly under the list of counters, as
  `data-tally="counters-note"`. The Metrics page uses all three and reads as before. An app
  that changes nothing sees no change.
- **site:** (2026-12-22) the site makes five new once-a-day counts, and the Metrics page
  lists each with its sentence: on the first use of a day, which of seventeen parts of the
  world the device's time zone setting is in (`active_place`), and which kind of browser,
  browser engine, system and device it is (`active_browser`, `active_engine`,
  `active_system`, `active_device`), one word each with no version. The count of six broad
  regions (`active_day`) is no longer made; one already waiting on a device is still shown
  and still sent. The Metrics page gains two sentences: near the top, "This page is about
  what the usage receiver gets and keeps. The host that serves these pages is separate, and
  sees what any web host sees."; and under the list of counters, "Each of these is worked
  out on this device and reaches the usage receiver as a single word. The receiver never
  reads or stores the time zone or the browser's full description." A device already
  counted on the day this lands counts the new five from the next day.
- **tally:** (2026-12-22) two sentences of the panel are reworded, for every app that mounts
  it, so that each stays true for an app that counts the type of device and the kind of
  browser. Under "The next report": "No ordering, no times, and nothing that names you."
  where it said "No ordering, no times, nothing about you or this device." The note under
  the send button now says a request carries "your browser’s own description of itself and
  its language" (it said "your browser’s name and language"), that none of what a request
  carries is in the report, and what the usage receiver does with each: it never reads or
  stores the description or the language, checks the site against the app's own, and uses
  the address only to limit reports, storing neither (it said "a receiver built to this
  contract does not keep them"). The two elements gain `data-tally="next-whole"` and
  `data-tally="request-note"`. Drafts for the owner; see `docs/TELEMETRY.md`.
- **tally:** (2026-12-22) `createTally` counts the five new kinds for an app that declares
  them. The first count of a UTC day adds one to each declared once-a-day name (region,
  place, browser, engine, system, device) under the one day stamp the region already used,
  and not again that day. To turn a kind on, add a name of its `type` to the registry
  (`active_place: { type: 'place', … }` and so on); nothing else is needed. `createTally`
  gains one option, `agent` (default: `navigator.userAgent` and `navigator.maxTouchPoints`),
  beside `timeZone`; both are for tests. The receiver must hold the new names first, or it
  drops them. On the day an app adds a kind, a device already counted that day counts it
  from the next day. An app whose registry does not change sends what it sent before.
- **site:** (2026-12-22) every page's script is 4.3K larger compressed (the home page
  9.0K to 13.3K): the tally library now carries its table of time zones and its browser
  rules, though this site does not use them yet. The build's per-page ceiling moves from
  20K to 24K for it (`docs/PRACTICES.md`). Nothing the site sends or shows changes.
- **tally:** (2026-12-22) two new pure functions, exported. `placeOf(timeZone)` gives one of
  seventeen parts of the world for a browser's time zone setting, from a table generated
  out of the IANA time zone database 2026f and the United Nations grouping of countries
  (`PLACE_TABLE_RELEASE` names the release; `tools/tally-places/` holds the generator and
  its inputs). `agentOf({ userAgent, maxTouchPoints })` gives `{ browser, engine, system,
  device }` as one word each, with no version, by the ordered rules of the contract § 2.
  The table adds about 9.4 KB to the library (3.7 KB compressed). Neither function is
  called until an app declares a kind that needs it.
- **tally:** (2026-12-22) the contract is version 3 (`docs/TALLY-CONTRACT.md`): five new
  kinds a registry may declare, each counted once per day of use like the region. They are
  `place` (one of seventeen parts of the world), `browser`, `engine`, `system` and `device`,
  with no version in any of them. The library exports their lists (`PLACES`, `BROWSERS`,
  `ENGINES`, `SYSTEMS`, `DEVICES`, `ONCE_A_DAY`, `REGISTRY_TYPES`) and `registryProblem`,
  which says what would make a receiver refuse a registry. `expandRegistry` gives each new
  kind its names. The report's shape and `"v": 2` are unchanged, and so is every version 2
  case; `tests/fixtures/tally/v3/` adds cases for the new kinds. Nothing an app sends
  changes until it declares one of them, and a receiver must know version 3 first.
- **tally:** (2026-12-21) two wording changes in the panel, and one addition an app must
  use to get the second. (1) With no choice made, `sharingSentence` says "Sharing is on.
  This is the default; you can turn it off." (and the parallel sentence for a default of
  off) where it said "Sharing is on by default. You have not chosen." (2) A build with no
  receiver no longer says "sent" for a report that was only written to the console:
  `renderPanel` takes an optional `delivers` (boolean, default `true`), and with `false`
  its count lines say "logged 1", the last report reads "logged to the console at …", and
  Clear says "what was logged". `Destination` (what `destinationFor` returns) gains
  `delivers: boolean`, true only with a receiver; pass `delivers: destination.delivers`.
  An app that does not pass it keeps today's words. Nothing stored or sent changes.
- **site:** (2026-12-04) a PR preview and a local build keep their usage counts, sharing
  choice and remembered page apart from the published site's. Before, a visit to a preview
  was counted into the same stored counts and sent by the published site's next report.
  The published site's own stored keys are unchanged.
- **tally:** (2026-12-04) `createTally` and `createSharing` take `storageName`: with it,
  every stored key and the lock sit under `tally:<app>:<name>`; without it, exactly as
  before. `storagePrefix(app, name)` is exported. `browserArrival` and `watchPage` take
  `except`, addresses inside the scope that belong to another build, so a visit from one is
  not a move. Contract § 5.
- **tally:** (2026-12-04) the library now exports `readTallyEndpoint` (the build-time check
  of the `TALLY_ENDPOINT` setting) and `destinationFor` (console or receiver, with the words
  a usage page shows). Both were this site's own code; an app that installs the library no
  longer copies them. No behaviour change for the site.
- **site:** (2026-12-04) the site counts three more kinds of thing, each listed on the
  Metrics page: how long a page took to load and to paint (as one of seven broad ranges),
  that the site was used on a day with one of six broad regions taken from the device's
  time zone, and two page-to-page moves (home to the guide, home to the standards). The
  receiver's copy of the registry is updated first (croft-stack).
- **tally:** (2026-12-04) the library gains `tally.time(name, ms)`, `tally.timer(name)`,
  `tally.arrive(page, arrival)`, the pure rules `timingBucket`, `regionOf` and `moveFor`,
  and the browser helpers `browserArrival`, `watchPage` and `commonTimings`. New options:
  `session` (the tab's storage, for moves), `timeZone`, `elapsed`. `view()` gains
  `previousPage`. Behaviour change for an app that declares a `region` metric: the first
  count of a UTC day adds `active_day__<region>` with no call. Contract § 2 states when a
  move counts.
- **site:** (2026-12-04) usage sharing is **on by default**, with no first-visit prompt.
  It is off for a visitor who turned it off, and off by default for a browser that sends
  Global Privacy Control. Settings has a "Usage data" entry; the Metrics page says which of
  the three is in force, and has a clear control. A choice made with the earlier switch is
  kept. Counts made before this change stay on the device.
- **tally:** (2026-12-04) the library gains `createSharing` (the stored choice, the privacy
  signal, the app's default, and which one is in force), `sharingSentence`, `tally.clear()`,
  and `renderPanel` with `croft-pwa/tally/panel.css` (the whole disclosure as one element).
  Behaviour changes: sharing that is off for any reason withdraws what was waiting, without
  `stopSharing()` being called; a period more than 35 days old is removed even when nothing
  in it was unsent. Contract § 5 says what clear removes.
- **site:** (with tally) (2026-12-03) the published site sends usage reports to
  `https://tally.croft.ing/v1/report`, for visitors who have turned sharing on (it is still
  off by default). The Metrics page names the host and says a request is made. PR previews
  and the gate's build still send nothing.

## 2026-11

- **tally:** (2026-11-29) the usage-count report format is written down and checkable.
  `docs/TALLY-CONTRACT.md` is version 2 of the contract (accepted by the owner);
  `tests/fixtures/tally/v2/` holds 65 hand-written reports with the answer each must get,
  readable by a program in any language; `src/tally/contract.ts` and `src/tally/judge.ts`
  are the contract as pure functions. `src/measure/` is now `src/tally/`. Nothing a visitor
  sees changes: the Metrics page still builds the trial's version-1 payload and sends it
  nowhere.
- **tally:** (2026-11-29) the client core, as the library `croft-pwa/tally` (unreleased
  `0.1.0`): `createTally({ registry, storage, transport, sharing })` keeps a ledger of what
  was counted and what the receiver confirmed and sends only the difference, one report per
  period with a one-time ticket, retried unchanged until answered; `consoleTransport()` and
  `httpTransport({ endpoint })`; one tab sends at a time; nothing is sent unless the report
  was stored first; `stopSharing()` withdraws what is waiting.
- **tally:** (2026-11-29) the contract says what a second implementation found it silent
  on, with 23 more hand-written cases (88): period shape and years 0000–0099, an app named
  like a built-in property, a ticket reused under another period, counts of the wrong JSON
  type, a byte-order mark, anything after the JSON value, a repeated key, the size limit to
  the byte, and "no log line per report". Two bugs in `judgeReport` found by the new cases
  and fixed (a year below 100 was read as 19xx; an app named `constructor` threw).
- **site:** (2026-11-29) the Metrics page shows the exact next report, each day's counts and
  what became of them (sent, waiting, not added and why, not shared), and the last attempt.
  Still nothing leaves the device. The trial's stored running totals and its local device
  and session identifiers are removed from the browser; the sharing choice is kept.

- **site:** (2026-11-29) CI standard: the dependency gate (`.github/scripts/dep_gate.py`,
  run by every repo through `security-reusable.yml`) now reads where a package in a
  `package-lock.json` came from. A production dependency pinned by git to this org is our own
  code and no longer blocks as `UNKNOWN`; a registry package, another org's repository, a
  bundled dependency and a package not in the lockfile still do. `package.json` states the
  licence, `AGPL-3.0-or-later`.
- **tally:** (2026-11-30) a build can be pointed at a receiver. With the `TALLY_ENDPOINT`
  environment variable set at build time the site posts its reports there, allows that one
  origin in its content security policy, and the Metrics page's send button names the host.
  Unset, nothing changes: reports go to the console and nothing leaves the device, which is
  still how the deployed site is built. `node tools/tally-local.mjs /path/to/tally` runs the
  whole loop on one machine against the real receiver.

## [pds-walker 0.1.0] — 2026-09-08

The first release of the `croft-pwa/pds-walker` package (tag `pds-walker-v0.1.0`; consumers
pin the tagged commit's sha per `CroftC/.claude/SHARED-CODE.md` rule 1). What it is:

- **pds-walker:** `createWalker({ transport, store, policy?, now?, log? })` walks an account's
  social rings direct from the data servers — no relay, no AppView: ring 1 awaited, mutuals
  and the outer rings (`hop` = everyone your mutuals follow, `hop2` = everyone your follows
  follow) filling in the background; a rev-gated `refresh()` that re-lists only what moved;
  hosts reported as unknown rather than rings shrunk; `load()` for a warm start; events
  (`ring`, `host`, `progress`) for a page to draw from.
- **pds-walker:** `createFetchTransport()` — DID resolution, `getLatestCommit`,
  paged `listRecords` over `app.bsky.graph.follow`, all unauthenticated, honest on failure,
  under a per-host limiter that honours `RateLimit-*` headers.
- **pds-walker:** `memoryStore()` and `indexedDbStore(name)` behind one `Store` seam.
- **pds-walker:** the pure core — `rings()`, `decide()`, `defaultPolicy`/`due()`/`ring2Targets()`.
- **pds-walker:** the emitted ESM carries `.js` on every import, so plain Node and unbundled
  browsers load the tree; the package is proven in plain Node by the gate.
- **pds-walker:** mutation-tested (stryker) to 99–100% per module; the reference page is
  `rings.html` on this site.


## 2026-09

- 2026-09-08 **site:** **Rings** — a new standards page (`rings.html`): enter a handle and
  watch that account's social rings walked live from the data servers, no relay and no
  AppView in the middle; each ring says when it was read and whether every server answered,
  and the Hosts panel names what could not be reached. It is the pds-walker library's
  reference page and imports the walker through the package's own export path. The page
  alone carries a `connect-src https:` policy (the one per-page CSP exception —
  `docs/SECURITY.md`). A guide chapter explains rings, "as of", and unknown hosts.
  (plan 2026-09-08, G6)
- 2026-09-08 **pds-walker:** the walker lands — `createWalker()` walks your rings direct from
  PDSs: ring 1 awaited, mutuals and the outer rings filling in the background as each followee
  is listed, a rev-gated `refresh()` that re-lists only what moved, hosts reported as
  unknown rather than rings shrunk, events for a page to draw from. Mutation-tested to 99%.
  The emitted files now carry `.js` on every import so plain Node and unbundled browsers can
  load the package. (plan 2026-09-08, G5)
- 2026-09-08 **pds-walker:** the store lands — `Store` is the persistence seam, `memoryStore()`
  for tests and scripts, `indexedDbStore(name)` for the browser, proven in a real Chromium
  through the site's own CSP (snapshots survive a reload; the newer of two always wins).
  (plan 2026-09-08, G4)
- 2026-09-08 **pds-walker:** the fetch transport lands — `createFetchTransport()` resolves a
  DID to its PDS, reads a repo's rev, and lists its follows page by page, all unauthenticated,
  each honest on failure (an `unknown` with a readable reason, never a partial list), under a
  per-host limiter that respects `RateLimit-*` headers. Mutation-tested to 98% (two real
  defects found that way). Proven once against bsky.app's real PDS. (plan 2026-09-08, G3)
- 2026-09-08 **pds-walker:** the pure core lands — `rings()` computes five nested rings from
  repo snapshots (`hop` is everyone your mutuals follow, `hop2` everyone your follows follow),
  `decide()` is the rev gate (keep / relist / unknown), and `defaultPolicy` · `due()` ·
  `ring2Targets()` are the cadence. Mutation-tested to 100% (stryker, dev-only; `qs`
  overridden to 6.16.0 for its advisories). No network yet. (plan 2026-09-08, G2)
- 2026-09-08 **pds-walker:** croft-pwa is now also a **package**. `npm run build:lib` emits
  `lib/pds-walker/` (the gate runs it first), `package.json` exposes it as
  `croft-pwa/pds-walker` through `exports`, ships only `lib/` through `files`, and builds it on
  install through `prepare`; consumers pin `github:CroftCommunity/croft-pwa#<sha>`
  (`CroftC/.claude/SHARED-CODE.md` rule 2). The library's own version clock is `VERSION`
  (0.1.0), released by `pds-walker-vX.Y.Z` tags through `release-pds-walker.yml`; this file
  now declares two contexts. The walker itself follows (`plans/2026-09-08-plan-pds-walker.md`).

## 2026-08

- 2026-08-30 **site:** Sign in at **Bluesky** from the sheet works. The Bluesky row failed with
  "protected-resource failed: 404": `bsky.social` is an entryway — the sign-in server for a
  fleet of data servers — and does not publish the document a single-host provider (Blacksky,
  EuroSky, Northsky) does. Discovery now reads the entryway as the sign-in server when that
  document is missing, the order the reference atproto client uses. This file is the
  reference `fun` ported; fun carries the same fix (fun#78). (signin-entryway)

- 2026-08-29 **site:** The atproto page signs in through the workspace **sign-in sheet**: "Choose
  your atmo provider" — Bluesky, Blacksky and EuroSky with Create account + Sign in,
  Northsky (invite only) and a handle field behind **Another provider**. A provider tap
  starts OAuth at that server with no handle; the DID comes from the token. The CSP now
  admits each registered provider. `docs/DESIGN.md` grew into the design standard
  (foundations · components · flows · copy) with this flow as its first pattern.
- 2026-08-29 **site:** The dependency gate decides **inbound licences** as well as CVEs, from one
  osv-scanner run and one rung-2 verdict: a licence term attaches on distribution, so
  "does this reach a shipped artifact" answers both. All 40 licence violations here are
  unshipped — the LGPL-2.1 `jna` sits in the test harness while the `jna` that ships
  reports a compatible licence — so no per-package exception was needed anywhere. The
  allowlist is a constant in `dep_gate.py`, not a caller input: one outbound licence
  means one inbound list. Callers get this without editing a line.
- 2026-08-29 **site:** The gate no longer reports "could not run" against a lockfile that
  legitimately has no dependencies. osv-scanner exits 128 for "no package sources
  found" and 127 for a rejected argument, both with empty stdout; treating every
  non-zero code as broken conflated them.
- 2026-08-29 **site:** The dependency gate reads `requirements.txt` too. It did not, and
  discovery's one pinned Python build dependency was going unscanned — it carried
  GHSA-5wmx-573v-2qwq (CVSS 7.5). An ecosystem nobody scans is not a clean one.
- 2026-08-29 **site:** `docs/CI.md` rule 9 — the shared security workflow, and the dependency
  gate beside the secret one. The gate applies SUPPLY-CHAIN rule 5 rung 2 rather than
  a severity threshold: croft's Android scan reports 43 advisories, 19 High, and none
  of them reach the APK. Both scanner binaries are now checksum-verified.
- 2026-08-29 **site:** `.github/workflows/security-reusable.yml` — the workspace secret-scanning
  gate every repo calls. It scans the PR's commit range, not its head commit, because
  a secret added and reverted inside one PR is invisible to the head-only form.
- 2026-08-29 **site:** Relicensed MIT → AGPL-3.0, matching the rest of the workspace (owner decision).
- 2026-08-29 **site:** Accessibility requirement 4: an axe exclusion must match something — a scope
  that matches nothing is a scan that silently grades a different page.
- 2026-08-29 **site:** The `ing.croft.croftpwa.*` lexicon register (workspace LEXICONS dimension).
- 2026-08-28 **site:** `docs/PWA-INSTALL.md` — what an installed PWA does between the tap and the
  first frame; the splash you control is a page, not a manifest field.
- 2026-08-26 **site:** The tap-target floor is 44px (WCAG 2.5.5), and a `scrollWidth` overflow check
  is recorded as unsound under `overflow-x: clip` — measure element geometry instead.
