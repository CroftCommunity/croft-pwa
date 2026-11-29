# Tally increment 1.2: the client core — a ledger of what has been sent, two transports, and the package export

**Status:** Phases 1–6 built 2026-11-29 on `claude/tally-core`; PR open, not merged. Pass 1,
a reduced Pass 2 (one independent reviewer; twelve findings, all folded in) and Pass 3 ran
first. Parent:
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
3. It does its work when the module is imported (clock read at lines 104–107, storage read
   at 109–113, listeners attached by the call at line 198), with croft-pwa's own registry
   compiled in. Another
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

### The ledger, in full (revised after Pass 2)

Two `localStorage` keys per app, so that recording can never overwrite the state of a send:

```
tally:<app>:counts   written by record (and prune, stopSharing)
{ v: 1, periods: { "<period>": { counted: {name: n}, local: {name: n} } },
  events: [ { name, at, page } … at most 50 ] }

tally:<app>:sends    written only while holding the send lock (and by stopSharing)
{ v: 1, periods: { "<period>": { sent: {name: n}, refused: {name: n},
                                 why: {reason: n}, flight: null | { ticket, counts } } },
  lastSentAt: <ms> | null, lost: <n>,
  last: null | { at: <ms>, period, outcome: "sent"|"refused"|"waiting", reason?: string } }
```

- `counted`: recorded while sharing was on. `local`: recorded while sharing was off, or moved
  there when sharing was turned off; shown, never sent. `sent`: confirmed by the receiver.
  `refused`: not added, for good, with `why` saying how many for which reason. `flight`: the
  one report awaiting an answer.
- **Waiting** for a name is `max(0, counted − sent − refused − flight.counts)`.

| Operation | Key(s) | Effect |
|---|---|---|
| `record(name, period, sharing, event)` | counts | `counted[name] += 1` if sharing, else `local[name] += 1`; append the event, keep the last 50. |
| `openReport(period, ticket)` | sends | If a `flight` exists, return it unchanged. Otherwise take the waiting counts, at most 1000 per name and 512 names; none → no report; else store them as `flight`. |
| `settle(period, ticket, outcome, now)` | sends | Flight absent or another ticket → change nothing at all. `mark-sent`: names the reply lists as dropped go to `refused` with `why` `expired` or `undeclared`, a discarded report goes there whole with `why` `discarded`, the rest to `sent`; clear `flight`; set `lastSentAt = now`. `drop-and-show`: all to `refused` with the receiver's reason; clear `flight`. `keep-and-retry`: flight stays. Each writes `last`. |
| `prune(today)` | both | A period whose last day is more than 35 days before today is removed from both keys; its waiting and in-flight counts are added to `lost`. |
| `stopSharing()` | both | For every period: whatever is waiting or in flight moves from `counted` to `local`; `flight` is cleared. Contract § 5 "Sharing off". |

Every use reads the key, applies one operation, writes the key. Nothing is kept in memory
between uses (R18).

**Sending is serialised across tabs.** `flush` runs inside
`navigator.locks.request('tally:<app>', { ifAvailable: true })`: one tab sends at a time, and a
tab that cannot get the lock skips this round (the other tab is doing the work). The lock is
held from `openReport` through the reply to `settle`. Where the browser has no Web Locks, the
tab writes its flight, re-reads it, and posts only if the stored ticket is its own; that
narrows the window without closing it, and the plan says so rather than claiming otherwise.
The lock is a port (`lock`) so tests share one between simulated tabs.

**Nothing is posted unless the flight is on disk.** After writing a flight the tab reads the
key back; if the ticket is not there (storage full, or blocked) it posts nothing. With storage
unavailable the page counts in memory for display and sends nothing.

**Why this shape survives the cases that matter:**

- *No answer.* `flight` stays; the next attempt posts the identical body; a receiver that
  already has it answers "repeat".
- *Counts recorded while a report is in flight.* They raise `counted` in the other key;
  `flight` cannot be touched by `record`.
- *A stale write from a tab that read long ago.* It can only rewrite `counted`/`local`, so the
  worst case is losing increments made in between: an under-count, clamped at zero waiting.
- *Two tabs loading together.* One gets the lock and sends; the other skips.
- *More than 1000 of one name.* 1000 go; the rest waits for the next round.
- *Midnight.* The period is computed in UTC at the moment of `record`.
- *A hung request.* The transport abandons it after 15 seconds; the flush ends and the lock
  is released.

**Limits, stated:**
- Two tabs recording in the same instant can lose one increment (R18 accepted this).
- A reply lost just before the receiver restarts is added twice on retry: the receiver keeps
  tickets in memory only (contract § 6, R17, accepted by the owner). The client cannot prevent
  it. The interleaving test's "never more than recorded" holds for a receiver that does not
  restart, and says so.
- A retry that reaches the receiver after its period passed the look-back gets 410 and is
  shown as refused although the first attempt may have been added. `lost` and `refused` can
  therefore overstate; they never understate.

### When a report is sent

`flush()` runs on page load and on return to view (`visibilitychange → visible`), never as the
page is put away. It always prunes first, sharing on or off. Then, only if sharing is on and
it gets the lock, it walks periods oldest first. A period is due if it has anything waiting
or in flight and either it is not the current period, or five minutes have passed since
`lastSentAt` — the last **confirmed** send (contract § 5) — or there has been none, or
`lastSentAt` is in the future (a clock that was set back). It stops at the first
`keep-and-retry`, so a receiver that is down gets one request per flush. `flushNow()` is the
user's button: it skips the five-minute rule and nothing else; the contract gains a line
allowing it, and the receiver's rate limit bounds it.

### Sharing, in this increment

The app passes `sharing: () => boolean` and calls `stopSharing()` when its switch is turned
off. croft-pwa keeps its existing switch (default off, key `croft-measure-consent`). Counts
recorded while it is off go to `local`; turning it off moves what is waiting there too;
nothing in `local` is ever sent. Left for 1.3: default on, the privacy signal, the clear
control, and the panel as an export.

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
  `-lastflush` (localStorage) and `croft-measure-session` (sessionStorage) are removed on
  first run. They are running monthly totals that were never sent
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
- 14 files import `tally/measure` (`src/nav.ts`, 13 under `src/pages/`); 14 record calls, one
  outside a page entry (`src/nav.ts:65`, the theme toggle).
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

### Pass 2 (reduced): one independent reviewer — 2026-11-29
One fresh-context reviewer, briefed to refute the ledger, the contract fit, the verified
claims and the tests. Read-only; ran nothing. Each finding re-checked here before use.
**Folded in (design):**
- F1 a `record` in one tab could overwrite a posted flight, re-sending it under a new ticket
  → two keys; `record` never writes send state.
- F2 two tabs flushing together each opened a flight for the same counts → the send lock.
- F3 storage that refuses writes re-sent the same counts every load → post only after the
  flight is read back; no sending without storage.
- F5 a hung request blocked every later flush → transport timeout (already built in Phase 3),
  flag cleared in `finally`, a "never answers" test.
- F6 `lastSendAt` undefined → `lastSentAt`, set by a confirmed send only; a future value is
  "no send"; contract line for the user's button.
- F7 sharing off did not mark waiting counts not-to-send → `stopSharing()` now, not in 1.3.
- F8 pruning only while sharing → prune first, always.
- F9 a refusal's reason overwritten → `why` per period; `last` written only on a ticket match.
- F10 a 200 that drops names shown as sent → dropped and discarded go to `refused`.
**Folded in (claims and tests):** F11 three wrong statements about version 1 corrected. F12
test list extended in Phases 2, 4 and 5: interleaving at the level of read, write, post and
reply; the import test stubs the globals; the e2e seeds the old keys before asserting they are
removed; one request per flush when the receiver is down; settle after prune; oldest first;
a period over 1000 drains across rounds; corrupt stored value starts empty without adding to
`lost`.
**Stated, not fixed:** F4 a reply lost just before a receiver restart is added twice (R17).
**Reviewer could not verify:** how each engine refreshes a tab's view of `localStorage`. The
design no longer depends on it for send state.

### Pass 3: Quality gates — 2026-11-29 (same session; not a fresh context)
- **Wiring:** every phase names its entry-point test; Phases 2 and 3 are proved through the
  export in Phase 4, the page in Phase 5.
- **Tests that can fail:** the import test stubs globals; the e2e seeds before asserting
  removal; the interleaving test's steps are finer than one operation; case counts pinned.
- **Observability:** `view()` carries waiting, sent, refused with reasons, lost, and the last
  attempt; console lines are `[tally]`, debug except a refusal (warning).
- **Size:** Phase 5 is the largest (a rename-like unit plus two files); acceptable as the
  deletions and import lines are mechanical.
- **Validation:** moderate on Phase 5 (by hand in a browser); browser proof of the HTTP
  transport is M4's.

## Execution Log

### Phases 1–6 — built 2026-11-29 (evidence: `RUN-TALLY-02-SUMMARY.md`)

- **Phase 1 delivered** `09ebdff`: the export. **Phase 3** `2aad88c`: transports and the fake
  receiver (built before Phase 2, while the review of the ledger ran). **Phase 2** `b82a1f5`:
  the ledger, to the revised design. **Phase 4** `be0a0ac`: `createTally`. **Phase 5**
  `caa6791`: croft-pwa on its own export, version 1 deleted. **Phase 6**: mutation testing,
  three rounds.
- Gate `npm run test`: exit 0 — 520 unit tests, 123 e2e (run on the final commit; see the
  PR's `gate` check).

**Test-first, stated honestly.** Each phase's test file was written before its module.
Red runs seen: the export (`Missing "./tally" specifier`), the transports (`actionForStatus
is not a function`), `periodOf`, and the Metrics page (4 of 5 failing against the version-1
page). For the ledger and `createTally` the suites were first run only after the module
existed, so their first run was green apart from two tests whose expectations were mine and
wrong (the five-minute rule after a retry; a clock advanced before a reply was settled).
Mutation testing is therefore the evidence that those suites can fail, and it found real
weaknesses: assertions written with `toMatchObject({ x: {} })`, which match any value.

**Added beyond the plan (each with a test):**
- A reply is a verdict only when it is the receiver's own JSON and agrees with its status
  (captive portals). Contract § 4 amended.
- A period that has not started by tomorrow (a device clock that was set back) is held, not
  sent to be refused as `future`.
- `start()` resolves with the first flush so a page can redraw.
- The registry type carries an optional `disclosure`.

**Deviations:** `README.md` was not changed (it names pds-walker only in passing; the package
list is updated when `tally-v0.1.0` is cut). croft-pwa's registry is two files
(`src/tally-registry.ts` data, `src/tally-app.ts` instance) so a unit test can read the data
without a browser. Validation "by hand in a browser" was a scripted real-browser run at
390px with the stored values printed and the page captured and read, not a person clicking.

**Mutation testing** (`npx --no-install stryker run --mutate
'src/tally/ledger.ts,src/tally/transport.ts,src/tally/tally.ts'`): round 1, 501 mutants, 79
survived and 51 uncovered; round 3, 581 mutants, 17 survived and 3 uncovered, 96.67%.
Real gaps closed between rounds: exact assertions in place of ones that matched anything;
the default logger, lock and ticket; half-verdict replies; ordering of periods that start on
the same day (and the hand-written comparators replaced by one helper); a store that ignores
writes after earlier sends; a cleared counts key; log wording and levels; `start` inside the
five-minute wait; a tab with no browser lock. The 20 that remain:
- *Equivalent* — `parse`: a null or non-object value throws inside the `try` and lands on the
  same empty result (3); `split`: the sentinel default is not a name (2); `settle`: an
  `undefined` reason is the same stored JSON (1), `nothingAdded` already implies a reason
  exists (3); `duePeriods`: `now − null` is a large number, which is "not held" (1);
  `write`: a second failing `setItem` is caught the same way (1); `nextReports`: an empty
  options object means "nothing held", which `force` also means (1); transport: an unparseable
  or non-object reply falls through to the same "unreadable reply" (2).
- *Unreachable in one tab* — `openReport` returning no flight for a period `duePeriods` just
  listed (4), and a stored period name that is not a period surviving `prune` (2). Both need
  another tab to write between two reads; kept as guards.

**Not done here, by plan:** the dependency gate and `license` field ("1.2b", waits on the
owner); default-on sharing, the privacy signal, the clear control, the panel as an export
(1.3); timings, region, moves (1.4); the HTTP transport in a browser against a real receiver
(M4).

## Next pass

This plan is complete once its PR merges (owner's call). Next, each with its own plan:
increment 1.3 (`/phase-plan pass1 tally M1 increment 1.3 in croft-pwa — parent plan /Users/cpettet/git/chasemp/CroftC/discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md`),
"1.2b" once the owner names the licence identifier, and M2 (the receiver, croft-stack).
