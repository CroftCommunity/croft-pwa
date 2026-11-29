# Tally increment 1.2: the client core — a ledger of what has been sent, two transports, and the package export

**Status:** Pass 1 drafted with its gap-analysis step, 2026-11-29. Reduced Pass 2 (one
independent reviewer, on the ledger) and Pass 3 gates recorded below. Parent:
`discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md` § M1, increment 1.2.
Previous increment: `plans/2026-11-29-plan-tally-contract-and-rename.md` (landed, #32).

## Problem Statement

Alice opens three recipes on Monday. Her browser should tell the receiver "three recipe
views, Monday" once, and if she opens a fourth on Monday evening, "one more" — never "four"
on top of the three. If the message gets no answer it must be repeated exactly, so the
receiver can recognise it and not count it twice. And if she has two tabs open, neither may
lose or repeat the other's counts.

Today's client (`src/tally/measure.ts`) can do none of that. Read at `fb96282`:

1. It keeps one running total per month and reports the whole total every time
   (`serialiseFlush` returns `store.countsOnly()`): a receiver that adds would double-count.
2. It has no record of what was sent, so it cannot send a difference.
3. It does its work when the module is imported (clock read, storage read, listeners
   attached at lines 107–116 and 201), with croft-pwa's own registry compiled in. Another
   app cannot use it.
4. It reads storage once at page load and writes its own copy back on every record: two tabs
   overwrite each other.
5. It "flushes" on both `visibilitychange→hidden` and `pagehide`, so one leave logs twice,
   and it sends as the page is put away — the moment a browser is least likely to finish a
   request.
6. A month rollover silently discards the old month's counts (`loadState`).
7. Its storage keys are not scoped to an app; two apps on one origin would share them.
8. Nothing sends: the only transport is a console line.
9. `package.json` exports only `./pds-walker`; `tsconfig.lib.json` emits only that tree.

## Approach

Four pieces, each test-first, then croft-pwa's own pages move onto them:

1. **A ledger**: pure functions over one stored object per app that records, per period,
   what was counted, what the receiver confirmed, and at most one report in flight.
2. **Two transports** behind one port: a console one (the default; nothing leaves) and an
   acknowledged one that posts per the contract and turns each reply into one of the
   contract's three client actions.
3. **A factory**, `createTally(...)`, that an app calls with its registry, storage, clock,
   transport and "is sharing on" function. Nothing happens at import.
4. **The export** `croft-pwa/tally`, emitted to `lib/` beside pds-walker.

Then croft-pwa's pages import the export, the Metrics page shows what is waiting and what was
last sent, and the version-1 code is deleted.

## Reasoning

### The ledger, in full

One `localStorage` key per app, `tally:<app>`, holding:

```
{ v: 1,
  periods: { "<period>": { counted: {name: n}, sent: {name: n}, refused: {name: n},
                           local: {name: n}, flight: null | { ticket, counts: {name: n} } } },
  lastSendAt: <ms> | null,
  lost: <n>,
  last: null | { at: <ms>, period, outcome: "sent"|"refused"|"waiting", reason?: string },
  events: [ { name, at, page } … at most 50 ] }
```

- `counted` is everything recorded while sharing was on. `local` is everything recorded
  while sharing was off: shown to the user, never sent. `sent` is what the receiver
  confirmed. `refused` is what the receiver refused for good. `flight` is the one report
  awaiting an answer.
- **Waiting to be sent** for a name is `counted − sent − refused − flight.counts`.

The operations, each a pure function `(ledger, …) → ledger`:

| Operation | Effect |
|---|---|
| `record(name, period, sharing, event)` | `counted[name] += 1` if sharing, else `local[name] += 1`; append the event, keep the last 50. |
| `openReport(period, ticket)` | If a `flight` exists, return it unchanged (a retry is the same report with the same ticket). Otherwise take the waiting counts, at most 1000 per name and 512 names; if none, no report; else store them as `flight` with the new ticket. |
| `settle(period, ticket, action)` | If `flight` is absent or has a different ticket, change nothing (another tab already settled it). `mark-sent`: `sent += flight.counts`, clear `flight`. `drop-and-show`: `refused += flight.counts`, clear `flight`. `keep-and-retry`: change nothing. All three write `last`. |
| `prune(today)` | A period whose last day is more than 35 days before today is removed; its waiting and in-flight counts are added to `lost`. |

Every use is: read the key, apply one operation, write the key. Nothing is held in memory
between uses (R18).

**Why this shape survives the cases that matter:**

- *No answer.* `flight` stays. The next attempt posts the identical body. If the first
  attempt did arrive, the receiver answers "repeat" and the client marks it sent: added once.
- *Counts recorded while a report is in flight.* They raise `counted`; `flight` is never
  edited; they go in the next report after this one settles.
- *Two tabs.* Tab A opens flight F and posts. Tab B reads the key, finds F, posts F again
  with the same ticket: the receiver adds one of them. Whichever reply lands first settles F;
  the other finds the ticket gone and changes nothing.
- *More than 1000 of one name.* The report carries 1000; the rest stays waiting.
- *A refusal for good.* The counts move to `refused`, so they are neither retried nor
  silently called sent, and the Metrics page can say how many and why.
- *Midnight.* The period is computed from the clock at the moment of `record`, in UTC, so a
  page left open across midnight files each count under its own day.

**What it does not survive, stated:** two tabs doing read-apply-write in the same instant can
lose one increment. `localStorage` has no transaction; the window is one synchronous
read-then-write. The parent plan accepted this (R18: "re-read from storage every use"). The
loss is an under-count of one, never a double count, and never touches `flight`.

### When a report is sent

`flush()` runs on page load and on return to view (`visibilitychange → visible`), never as the
page is put away. It does nothing unless sharing is on. It prunes, then walks periods oldest
first; a period is due if it is not the current one and has anything waiting or in flight, or
it is the current one, has anything waiting or in flight, and five minutes have passed since
`lastSendAt` (or there has been no send). It stops at the first `keep-and-retry`, so a
receiver that is down gets one request per flush, not one per period. A flush already
running in this tab is not started again. `flushNow()` is the user's button: it skips the
five-minute rule and nothing else.

### Sharing, in this increment only

The app passes `sharing: () => boolean`. croft-pwa keeps its existing switch (default off,
key `croft-measure-consent`) unchanged. Counts recorded while it is off go to `local` and are
never sent, including after it is turned on. The rest of R11 — default on, the privacy
signal, "turning off marks what is waiting as not-to-send", the clear control — is increment
1.3, which owns the panel those controls live in.

### The console transport marks a report sent

The parent's wiring test for this increment is "record, flush, record again: the second
payload carries only the difference", on croft-pwa's Metrics page, on the console transport.
That requires the console transport to acknowledge. The consequence, accepted: counts
"sent" to the console before croft-pwa is pointed at a real receiver (M4) are not sent again
later. They predate collection.

### Where the acknowledged transport is proved

In unit tests through the package export, with `fetch` replaced by a fake receiver built on
`judgeReport` — the same function all 65 contract cases run through — that can also withhold
a reply, be absent, or answer 5xx. Not in a browser in this increment: croft-pwa's build
allows connections only to a fixed list of hosts and has no receiver to name, so a browser
test here would need a test-only switch in shipped code. The cross-site browser test, on the
D2 harness, is M4's and is where "built" becomes "observed" for this transport.

### Decided by agent (override freely)

- **The local "device" and "session" identifiers are removed.** They were generated only to
  be displayed with "local only, never sent". Nothing used them. A library whose promise is
  "no identity" is easier to believe with none in storage.
- **Old trial data is discarded, not converted.** `croft-measure-state`, `-device`,
  `-lastflush` are removed on first run. They are running monthly totals that were never sent
  anywhere and cannot honestly be turned into per-day differences. The sharing choice key is
  left alone (1.3 decides its future once).
- **`refused` is its own bucket**, not folded into `sent`.
- **`TALLY_VERSION` is `0.1.0` and unreleased**; the tag `tally-v0.1.0` is cut when M1 ends.
- **The dependency-gate rule and the `license` field leave this increment** for their own
  plan and PR ("1.2b"). Reason: they change `.github/scripts/dep_gate.py`, enforcement code
  that is the workspace's CI reference and needs a real CI run against a blocking and a
  passing lockfile; and the licence identifier is the owner's to choose (the `LICENSE` file is
  AGPL-3.0; a `claude/gpl2-or-later` branch exists upstream). Nothing in 1.2–1.4 needs them;
  M5 and M6 do.

### Alternatives rejected

- *IndexedDB or the Web Locks API for the ledger.* Real transactions, but asynchronous: every
  `record` would become a promise, pages would have to await or risk losing counts on
  navigation, and the trial's synchronous call sites (14 files) would change shape. The
  failure it would prevent is an under-count of one.
- *Send a period's running total with a sequence number instead of a ticket per report.*
  The receiver would need per-device state to know what it already had. R1 forbids it.
- *Keep version 1 alive behind the new code.* Pre-1.0, no compatibility layers.

## Verified Assumptions

Read or run 2026-11-29 at `origin/main` `fb96282`.

- `src/tally/measure.ts` behaves as the Problem Statement lists (read in full).
- 14 files import `tally/measure` (`src/nav.ts`, 13 under `src/pages/`); two record calls sit
  outside page entries (`src/nav.ts:65` theme toggle).
- `tsconfig.lib.json` `include` is `["src/pds-walker"]`; `package.json` `exports` has one
  entry and `files` is `["lib"]`. `tests/unit/pds-walker-export.test.ts` is the pattern for
  proving an export: import by package name, load in plain Node, dry-run pack.
- `src/pds-walker/index.ts` writes `.js` on every relative import; `src/tally/judge.ts`
  writes `./contract` without one, so it will not load in plain Node until changed.
- `tests/e2e/metrics.spec.ts` pins version 1 (`payload.v` is 1, month period, the
  `[croft-measure]` tag, sharing default off). It is rewritten first, in Phase 5.
- The contract's client rules (§ 5) and reply table (§ 4) are the source for the transport;
  `client_action_for_status` in the cases file has ten rows.
- `fetch` with a `text/plain` body cross-site needs no preflight and its reply is readable
  with the header (M0 D2, three engines). Not observed: any real receiver. Carried as M4's.
- Not verified here: behaviour on real Safari or iOS (no device registered).

## Documentation Impact

- `docs/TELEMETRY.md` — "The shape" section describes version 1 (one registry module, month
  bucket, opt-in flush to console). Rewritten in Phase 5, which makes it stale.
- `docs/TALLY-CONTRACT.md` — no change expected; a contradiction found while building is
  fixed there with a case, and logged.
- `CLAUDE.md` § Structure — the `src/tally/` line gains the export name. Phase 1.
- `README.md` — check for a packages list; add `croft-pwa/tally` if pds-walker is listed.
  Phase 1.
- `CHANGELOG.md` — `tally` entries. Close-out.
- `metrics.html` — meta description unchanged.
- Parent plan in discovery — Execution Log and Next pass. Close-out, separate PR.

## Delivery shape

One PR to croft-pwa from `claude/tally-core`, merge commit, owner asked before merging; claim
file for "landing on main" at merge time. Gate `npm run test` (Node 22 via fnm). The site
deploys from `main`: after this lands, a visitor's Metrics page shows the new panels, and the
three old storage keys are removed from their browser. Nothing is sent anywhere. Rollback is
reverting the merge commit; a browser that already ran the new code keeps a `tally:croft-pwa`
key the old code ignores. A small discovery PR records the result. "1.2b" (dependency gate,
licence field) is its own plan and PR and waits on the owner's choice of licence identifier.

## Concurrency Map

All phases sequential: each builds on the module the previous one adds.

## Phases

### Phase 1: The export exists

**Goal:** `import … from 'croft-pwa/tally'` works in the repo's tests and in plain Node.
**Changes:**
- [ ] `src/tally/index.ts`: `TALLY_VERSION`, and re-exports of what exists (`judgeReport`,
      `checkShape`, the contract constants and types).
- [ ] `.js` suffix on the relative import in `src/tally/judge.ts`.
- [ ] `tsconfig.lib.json` `include` gains `src/tally/index.ts` (only what the index reaches
      is emitted, so the version-1 files do not ship in the interim).
- [ ] `package.json` `exports["./tally"]`.
- [ ] `tests/unit/tally-export.test.ts`: resolves by package name; loads in plain Node;
      the pack holds `lib/tally/index.js` and `.d.ts` and nothing from `src/`.
- [ ] `tests/unit/tally-contract.test.ts` imports through `croft-pwa/tally`;
      `vitest.stryker.config.ts` aliases it to `src/tally/index.ts`.
**Call chain:** test → package `exports` → `lib/tally/index.js` → `judge.js` → `contract.js`.
**Wiring test:** `tally-export.test.ts`, RED: `croft-pwa/tally` does not resolve.
**Write-set:** `src/tally/index.ts` (+ the one-line `judge.ts` suffix); the package pair
(`package.json`, `tsconfig.lib.json`); `tests/unit/tally-export.test.ts` (+ the import line in
`tally-contract.test.ts` and the alias).
**Done when:** 1. a consumer can import the contract functions by package name. 2.
`npm run build:lib && npx vitest run tests/unit/tally-export.test.ts tests/unit/tally-contract.test.ts`.
**Validation:** narrow.

### Phase 2: The ledger

**Goal:** the table in Reasoning, as pure functions.
**Changes:**
- [ ] `src/tally/ledger.ts`: `emptyLedger`, `record`, `openReport`, `settle`, `prune`,
      `waiting(ledger, period)`, `parseLedger(text)` (anything unreadable or of another
      version is an empty ledger), and `periodOf(day, grain)` in `contract.ts`.
- [ ] `tests/unit/tally-ledger.test.ts`, written first. Named cases: the first report carries
      everything; the second only the difference; a retry returns the same ticket and counts;
      counts recorded during a flight are not in it and are in the next; settle with another
      ticket changes nothing; 1001 of one name sends 1000 then 1; 513 names send 512 then 1;
      refused counts are never reopened; sharing-off counts never appear in any report;
      prune at exactly 35 days keeps, at 36 removes and adds to `lost`; a week and a month
      period prune on their last day; `events` never exceeds 50; a corrupt or foreign-version
      stored value starts empty.
- [ ] A seeded interleaving test: two "tabs" sharing one stored value and one fake receiver,
      a transport that sometimes loses the request and sometimes the reply, 200 random steps
      per seed over 50 seeds. Invariants after every step: the receiver's total for each name
      is never more than what was recorded with sharing on; and after the fault injection
      stops and both tabs flush, it equals it exactly. (Uses Phase 3's fake receiver, so this
      test lands in Phase 4 with the factory; listed here because it is the ledger's proof.)
**Call chain:** Phase 4's `createTally` → these functions. Until then, the test.
**Wiring test:** arrives in Phase 4 (`tally-core.test.ts` through the export). This phase's
suite is the unit proof and is RED first against a missing module.
**Write-set:** `src/tally/ledger.ts`, `tests/unit/tally-ledger.test.ts`, and the `periodOf`
addition in `src/tally/contract.ts` with its rows in `tally-contract.test.ts`.
**Risks:** an off-by-one at the look-back edge; mutating the input object. Tests freeze
inputs (`Object.freeze`, deep) so a mutation throws.
**Done when:** 1. every row of the table behaves as written. 2. `npx vitest run tests/unit/tally-ledger.test.ts`.
**Validation:** narrow; mutation testing in close-out.

### Phase 3: Transports and the fake receiver

**Goal:** one port, two adapters, and a test double that refuses what the real thing refuses.
**Changes:**
- [ ] `src/tally/transport.ts`: `type Transport = (report) => Promise<Outcome>` where
      `Outcome` is `{ action: 'mark-sent' | 'drop-and-show' | 'keep-and-retry', reason? }`;
      `actionForStatus(status)`; `consoleTransport(log)`; `httpTransport({ endpoint, fetch })`
      posting exactly as contract § 5 "How" says.
- [ ] `tests/unit/tally-fake-receiver.ts`: a `fetch`-shaped function over `judgeReport` that
      keeps totals and seen tickets, and can be told `loseRequest`, `loseReply`, `status(503)`,
      `down`.
- [ ] `tests/unit/tally-transport.test.ts`, first: the `client_action_for_status` table (moved
      from deferred to exercised in `tally-fixtures.test.ts`); the request's method, body,
      content type, `referrerPolicy`, `credentials`, `cache`; a rejected fetch and an
      unparseable reply are `keep-and-retry`; a 400 carries the receiver's reason; the console
      transport logs one `[tally]` line containing the exact report and acknowledges.
**Call chain:** `createTally` (Phase 4) → `Transport`. The fake: tests only.
**Wiring test:** Phase 4's.
**Write-set:** `src/tally/transport.ts`, `tests/unit/tally-fake-receiver.ts`,
`tests/unit/tally-transport.test.ts` (+ the one-line move in `tally-fixtures.test.ts`).
**Done when:** 1. each reply the contract lists produces the action the contract lists. 2.
`npx vitest run tests/unit/tally-transport.test.ts tests/unit/tally-fixtures.test.ts`.
**Validation:** narrow.

### Phase 4: `createTally`

**Goal:** an app gets counting and sending from one call, with nothing done at import.
**Changes:**
- [ ] `src/tally/tally.ts`: `createTally({ registry, storage, transport, sharing, now,
      makeTicket?, log? })` → `{ record(name), flush(), flushNow(), view(), start(target) }`.
      `record` accepts only names declared as `page` or `feature` in the registry passed in
      (a compile error otherwise), drops an expired name with a debug line, and never throws
      into the page. `view()` returns what a page may show: per-period waiting, sent, refused
      and local counts, the report that would be sent next, `last`, `lost`, recent events.
      `start(target)` attaches the load and return-to-view triggers to the document it is
      given. Storage that throws degrades to memory for the page.
- [ ] Exported from `src/tally/index.ts`.
- [ ] `tests/unit/tally-core.test.ts`, first, **through `croft-pwa/tally`**: importing the
      package touches no storage and no clock (a storage double that throws on any call
      survives the import); record → flush → record → flush sends the difference; two tabs
      recording and flushing in turn lose nothing and re-send nothing; a lost reply is retried
      with the same ticket and added once; receiver down, counts stay and go up when it
      returns; a count at 23:59:59 UTC and one at 00:00:00 are sent under two days; sharing
      off sends nothing and what was counted while off is not sent after it is turned on; the
      five-minute rule holds for the current day and not for an older one; `flushNow` skips
      it; one flush at a time; an undeclared and an expired name are not recorded; plus the
      seeded interleaving test from Phase 2.
**Call chain:** app → `createTally` → `ledger` → `Transport`.
**Wiring test:** `tally-core.test.ts` through the export; RED: `createTally` is not exported.
**Write-set:** `src/tally/tally.ts` (+ export line), `tests/unit/tally-core.test.ts`.
**Risks:** a hidden clock or storage read at module scope; the test for it is first.
**Done when:** 1. the six parent-plan wiring behaviours hold against the fake receiver. 2.
`npm run build:lib && npx vitest run tests/unit/tally-core.test.ts`.
**Validation:** narrow here; the page is Phase 5.

### Phase 5: croft-pwa uses its own export; version 1 is deleted

**Goal:** the Metrics page shows what is waiting, what was sent, and the exact next report.
**Changes:**
- [ ] `tests/e2e/metrics.spec.ts` rewritten first: with sharing off the page says nothing is
      waiting and shows local counts; turn sharing on, reload, the next report is version 2
      with today's UTC date and `page_metrics: 1`; press send, the console has one `[tally]`
      line, the page shows it as sent and nothing waiting; reload, the next report is
      `page_metrics: 1` again, not 2; no request leaves the origin; the three old storage
      keys are gone after a visit; storage holds no `device` or `session` key.
- [ ] `src/tally-app.ts`: croft-pwa's registry in the contract's shape (the 13 pages and the
      theme switch, with their disclosures), the one instance (`consoleTransport`), old-key
      removal, `start(document)`. `src/tally-consent.ts`: the existing switch, moved out of
      the library directory.
- [ ] The 14 import lines; `src/pages/metrics.ts` panels on `view()`.
- [ ] Delete `src/tally/measure.ts`, `store.ts`, `expiry.ts`, `registry.ts`, `consent.ts` and
      `tests/unit/tally-store.test.ts`, `tally-registry.test.ts`; a registry test for
      `src/tally-app.ts` replaces the latter (every metric has a disclosure and a real expiry
      date; every name fits the contract's grammar; the expanded names are under the cap).
- [ ] `tsconfig.lib.json` `include` becomes `src/tally`; the pack test asserts no page or
      registry of croft-pwa's is in it.
- [ ] `docs/TELEMETRY.md` "The shape".
**Call chain:** page entry → `src/tally-app.ts` → `croft-pwa/tally` → ledger → console.
**Wiring test:** `tests/e2e/metrics.spec.ts`, RED against the version-1 page.
**Write-set:** the app pair (`src/tally-app.ts`, `src/tally-consent.ts`) with the 14 import
lines and the deletions as one unit; `src/pages/metrics.ts`; `tests/e2e/metrics.spec.ts`
(+ the registry test, `docs/TELEMETRY.md`, the `include` line).
**Risks:** the accessibility and mobile-fit suites cover `metrics.html`; new panels must pass
both. A reused stale server on port 4173 fails smoke specs (CLAUDE.md gotcha).
**Done when:** 1. on the built site, a second send carries only what was counted since the
first. 2. `npm run test`.
**Validation:** moderate — the gate, then the built site opened in a real browser and the
flow done by hand with the storage inspector open.

### Phase 6: Close-out

- [ ] Mutation testing on `ledger.ts`, `transport.ts`, `tally.ts`; survivors classed.
- [ ] `CHANGELOG.md`, `RUN-TALLY-02-SUMMARY.md`, this plan's Execution Log.
- [ ] PR; parent plan log in discovery.

## Open Questions

- **For the owner, not blocking this increment:** the `license` value for `package.json`
  (the file is AGPL-3.0; "only" or "or later"?). Needed by "1.2b", then M5 and M6.

## Review Log

### Pass 1: Gap-analysis step — 2026-11-29
Reverse search terms: `tally/measure`, `croft-measure`, `measure.`, `serialiseFlush`,
`validateWirePayload`, `getConsent`, `METRICS`, `isActive`, `pagehide`, `croft-pwa/tally`,
`lib/tally`; this repo, all file types. Sibling repos for `croft-pwa/tally`: none yet
(arecipe and fun adopt in M5/M6). Base `origin/main` `fb96282`. No open PR; no other
worktree on `src/tally`.
**Found:**
- `judge.ts` imports without `.js`; plain Node would fail on the emitted file.
- Widening `tsconfig.lib.json` to all of `src/tally` before version 1 is deleted would ship
  code that runs at import. Phase 1 includes only the index; Phase 5 widens.
- The e2e spec pins version 1 in four places.
- The local device and session identifiers have no reader.
- The dependency-gate work needs an owner decision and a different proof; moved out.
- The parent's "two tabs" and "dropped reply" tests cannot run in a browser here without a
  test-only switch; placed at the export boundary with the reason, browser proof named as M4's.
**Concurrency:** no changes — sequential.
**Changed:** as above, in Phases and Reasoning.
**Confirmed:** the contract needs no change for the client; all four `client_cases` tables
have an owner (one now, one in Phase 3, two in 1.4).

## Execution Log

## Next pass

Reduced Pass 2 in progress (one reviewer on the ledger), then execution in this session.
To resume: `/phase-plan execute /Users/cpettet/git/chasemp/CroftC/worktrees/usage-measurement/croft-pwa/plans/2026-11-29-plan-tally-core.md`
— branch `claude/tally-core`, worktree
`/Users/cpettet/git/chasemp/CroftC/worktrees/usage-measurement/croft-pwa`, base `fb96282`.
