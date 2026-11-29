# Tally increment 1.1: the report format in its permanent home, a checker driven by it, and the rename

**Status:** Phases 1–4 built 2026-11-29 on `claude/tally-contract`; PR open, not merged. Parent:
`discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md` § M1, increment 1.1.

## Problem Statement

Alice opens a page of a Croft app; the app counts that and, later, tells a small server
"three recipe views today". The parent plan settled what that message may contain (R1–R23)
and M0 wrote it down as a draft: a contract document, 36 hand-written example reports with
the answer each must get, and an example registry. The owner accepted the draft on
2026-11-29.

Three things are wrong with where that leaves us:

1. The contract lives in `spike/tally-m0/contract/`, a folder whose own README says nothing
   depends on it. The receiver (parent M2, in croft-stack) cannot start until the contract
   has an address that will not move.
2. The 36 cases are partly prose ("the app's accept switch is off", "the same metrics as
   example, with grain week"). A person can read them; a test in TypeScript and a test in
   Rust cannot, so two implementations would each interpret them by hand.
3. Nothing checks a report against the contract. The only validator in the repo
   (`validateWirePayload` in `src/measure/store.ts`) knows the trial's version-1 shape, which
   the contract now says must be refused.

Separately, the code is still called "measure" in a directory the parent plan renamed
"tally" (R14), and every later increment touches those files. Renaming first keeps the later
diffs readable.

## Approach

Three steps and a close-out, one PR:

1. Rename `src/measure/` to `src/tally/` and its two unit tests, with no change in what the
   page does.
2. Move the contract to `docs/TALLY-CONTRACT.md` and the cases to
   `tests/fixtures/tally/v2/`, turning the prose conditions into fields a program can read
   and adding the boundary cases the parent plan names that the draft lacks.
3. Write the contract as a pure function, `judgeReport`, that takes a report and the
   receiver's situation and returns the status, reply and totals to add. Every case in the
   fixtures file is run through it.

## Reasoning

**Why a reference function in TypeScript when the receiver is Rust.** The parent plan's
test rules say croft-pwa's hermetic tests use "a fake receiver driven by the same fixtures:
it drops and refuses exactly the cases the contract lists". That fake needs a brain, and
1.2 needs it on day one. Writing the brain now, against all 36-plus cases, also proves the
cases are self-consistent and unambiguous before a second language reads them: any case
`judgeReport` cannot satisfy without a special rule is a contract defect found for the price
of a unit test. The client's own pre-send check (1.2) is the shape part of the same
function, exported separately as `checkShape`.

**Why the live page stays on version 1 in this increment.** Version 2 says `counts` are
"not yet confirmed, never running totals". The current client keeps one running total per
month and has no record of what was sent. Stamping `v: 2` on that would make the page's
preview lie. The sent-ledger that makes deltas true is increment 1.2; until then the page
shows what it actually would send, and the version-1 validator stays with it. Both are
deleted in 1.2.

**Why storage keys, the `[croft-measure]` console tag and the `.measure-list` class do not
change here.** Renaming a storage key discards what a visitor's browser already holds
(counts and the sharing choice). Increment 1.2 replaces those keys with the per-app,
per-period ledger (R18) and decides once what to do with old data; renaming twice would
discard twice. The tag is asserted by `tests/e2e/metrics.spec.ts:50` and changes with the
transport in 1.2. The class changes with the panel in 1.3.

**Where the files go, and why.** `docs/` holds this repo's standards in upper-case files
(`docs/TELEMETRY.md` already describes this feature), so the contract is
`docs/TALLY-CONTRACT.md`. `tests/fixtures/` already exists and is where test data lives;
`tests/fixtures/tally/v2/` puts the contract version in the path, so a future version 3
sits beside it rather than replacing it. croft-stack will take a copy pinned by content
hash under the workspace's shared-code rule (a register row plus the hash); that is M2's
change, not this one.

**Alternatives rejected.**
- *Keep the contract in `spike/`.* The spike README declares it disposable.
- *Put the fixtures in `src/tally/` and ship them in the package.* Apps do not need the
  receiver's test cases at run time; the package stays `lib/` only.
- *Do the bucket, region and reply-action functions now because their cases are in the same
  file.* They belong to 1.4 and 1.2, where something calls them. Built now they would be
  code with no caller. The fixtures test lists them as deferred by name so they cannot be
  forgotten: it fails if a `client_cases` key is neither exercised nor on the deferred list.
- *Generate the 513-name case by a helper in the test.* Then the expected input would be
  made by code. Instead the fixture carries a small recipe (`counts_generated`: a prefix and
  a count) that both languages expand the same trivial way, and the expectation stays
  hand-written.

**Decided by agent (override freely):**
- A week sent to an app whose grain is month is stored under the week as sent. The draft
  said only "a day into its ISO week or month". A week can straddle two months, so it
  cannot be folded honestly; this is the same reasoning as the existing
  `coarser-than-declared-stored-as-sent` case. Written into the contract and given a case.
- The contract document loses its "DRAFT" banner and gains "accepted 2026-11-29; changes
  until the receiver's first release are made here with their cases, after that they are a
  new version".
- `dropped` lists and `totals` are compared order-insensitively for totals, exactly for
  `dropped` (the contract says those are sorted).

## Verified Assumptions

All read or run on 2026-11-29 at `origin/main` `a3ea5cd`.

- `src/measure/` holds five files (`consent.ts`, `expiry.ts`, `measure.ts`, `registry.ts`,
  `store.ts`), 498 lines. Read in full.
- Importers of `src/measure/` (command: `command grep -rn "measure/" src tests`): `src/nav.ts`
  and the page entries under `src/pages/` (15 files import `../measure/measure`, counted at
  execution start and recorded in the Execution Log), `tests/unit/measure-registry.test.ts`,
  `tests/unit/measure-store.test.ts`.
- `tsconfig.json` has `resolveJsonModule: true` and includes `tests`; vitest picks up
  `tests/unit/**/*.test.ts` in the node environment. A unit test can read the fixtures.
- `stryker.config.json` mutates only `src/pds-walker/**`; `vitest.stryker.config.ts`
  includes only `tests/unit/pds-walker-*.test.ts`. Both must widen for the close-out's
  mutation run.
- `tests/fixtures/` exists. No file in the repo outside `spike/` mentions "tally" except
  `tests/e2e/mobile-fit.spec.ts` (an unrelated word match).
- The gate is `npm run test` on Node 22 via fnm; it was green on this tree's parent
  (121 e2e passed, PR #31).
- No open PR in croft-pwa; no worktree other than this one touches `src/measure/`
  (`git worktree list`, `gh pr list`).
- Not verified: nothing here touches an external system.

## Documentation Impact

Search: `command grep -rln -E "src/measure|measure-proof|spike/tally-m0/contract"` over the
repo, excluding `node_modules`, `dist`, `lib`.

- `docs/TELEMETRY.md` — five `src/measure/` paths become `src/tally/`; a paragraph points at
  the contract. Phase 1 (paths), Phase 2 (pointer).
- `docs/TALLY-CONTRACT.md` — new, moved from the spike. Phase 2.
- `spike/tally-m0/README.md` — its table row for the contract becomes "promoted to
  `docs/TALLY-CONTRACT.md` and `tests/fixtures/tally/v2/`". Phase 2.
- `CLAUDE.md` — Structure list gains `src/tally/`. Phase 1.
- `CHANGELOG.md` — one entry, new context `tally`. Close-out.
- `RUN-TELEMETRY-01-SUMMARY.md` and the dated plans that mention `src/measure/` are records
  of what was true when written and are not edited.
- Parent plan in discovery — Execution Log entry and Next pass. Close-out, separate PR.

## Delivery shape

One PR to croft-pwa from `claude/tally-contract`, merge commit, owner asked before merging
(saved preference: always PR, ask to merge). A claim file for "landing on main" is written
at merge time. Gate: `npm run test`. Nothing deploys except the site itself from `main`,
whose behaviour this increment does not change. Rollback is reverting the merge commit;
no stored data changes shape. A second, small PR to discovery records the result in the
parent plan.

## Concurrency Map

All phases sequential: Phase 2 and 3 both edit the fixtures and each phase's test reads
what the previous one wrote.

## Phases

### Phase 1: Rename `measure` to `tally`

**Goal:** the directory and test names say "tally"; the page behaves exactly as before.
**Changes:**
- [ ] `git mv src/measure src/tally`; `git mv` the two unit tests to
      `tests/unit/tally-registry.test.ts` and `tests/unit/tally-store.test.ts`.
- [ ] Import paths in `src/nav.ts` and every `src/pages/*.ts` that imports the module.
- [ ] `docs/TELEMETRY.md` paths; `CLAUDE.md` Structure line.
**Call chain:** every page entry → `src/tally/measure.ts` → `store.ts`, unchanged in shape.
**Wiring test:** `tests/e2e/metrics.spec.ts` (drives the built Metrics page, which imports
the renamed module). RED first: the two unit tests are renamed and re-pointed at
`src/tally/` before the directory moves, and fail to resolve.
**Depends on:** nothing.
**Write-set:** the rename as one atomic unit (the five moved files, two moved tests, the
import lines); `docs/TELEMETRY.md`; `CLAUDE.md`.
**Risks:** an import path missed. Typecheck and the build both fail on it.
**Done when:**
1. *Behavioural:* the Metrics page records and shows counts as before, and no file under
   `src/`, `tests/` or `docs/TELEMETRY.md` names `src/measure`.
2. *Verification:* `npm run test`; `command grep -rn "measure/" src tests` prints nothing.
**Validation:** narrow. The existing end-to-end suite is the proof.

### Phase 2: The contract and its cases in their permanent home

**Goal:** a program in any language can read every case without interpreting prose.
**Changes:**
- [ ] `git mv` `CONTRACT.md` → `docs/TALLY-CONTRACT.md`; `fixtures.json` and
      `registry.example.json` → `tests/fixtures/tally/v2/`.
- [ ] In `fixtures.json`: `registries` become objects (`file`, or `base` plus the fields
      that differ); each prose `given` gains a structured `state` beside it
      (`seen_tickets`, `accept`, `rate_limited`, `raw_bytes`); `counts_generated` for the
      name-cap cases.
- [ ] New cases, hand-written: body of exactly 65,536 bytes (not too large, then malformed);
      512 names (accepted, all dropped as undeclared) and 513 (refused); a name of 64
      characters and one of 65; ISO week periods at the look-back limit and past it; week 53
      of a year that has one and of a year that does not; a week sent to a month-grain app;
      a non-object JSON body; a missing field; `counts` as an array.
- [ ] Contract text: the week-into-month sentence; banner changed from draft to accepted;
      a § 7 describing the fixtures file's fields.
- [ ] `spike/tally-m0/README.md` row; `docs/TELEMETRY.md` pointer.
- [ ] `tests/unit/tally-fixtures.test.ts`: every case id unique; every ticket unique except
      where `state.seen_tickets` names it; every `state` key from the known set; every
      registry reference resolves; every `expect.status` is one the contract's table lists;
      `client_cases` keys are each exercised or on the named deferred list.
**Call chain:** `tests/unit/tally-fixtures.test.ts` → `tests/fixtures/tally/v2/fixtures.json`.
Phase 3's suite and croft-stack's (M2) read the same file.
**Wiring test:** `tally-fixtures.test.ts`, RED first against the unmoved, prose-only file
(the path does not exist; once moved, the structural assertions fail until the fields are
added).
**Depends on:** Phase 1 only for a quiet diff.
**Write-set:** the fixtures pair (`fixtures.json`, `registry.example.json`) as one unit;
`docs/TALLY-CONTRACT.md`; `tests/unit/tally-fixtures.test.ts`. The two one-line pointer
edits (`spike/tally-m0/README.md`, `docs/TELEMETRY.md`) ride with the move that makes them
stale.
**Risks:** a hand-written expectation that is itself wrong. Phase 3 is the check: a case the
function cannot meet is examined against the contract text, and whichever is wrong is fixed
with the reason logged. Expected values are never copied from the function's output.
**Done when:**
1. *Behavioural:* the cases file has no condition that exists only as a sentence.
2. *Verification:* `npx vitest run tests/unit/tally-fixtures.test.ts`.
**Validation:** narrow.

### Phase 3: `judgeReport`, the contract as a function

**Goal:** one pure function gives the contract's answer for any report.
**Changes:**
- [ ] `src/tally/contract.ts`: the numbers (look-back 35, 512 names, counts 1–1000, 65,536
      bytes, +1 day), the seven buckets and six regions, the name/app/ticket patterns,
      `parsePeriod` (day, ISO week, month; real calendar values only; first and last day),
      `isoWeekOfDay`, `expandRegistry` (declared names → wire names with their expiry), and
      `checkShape` (table steps 3, 7, 8, 11, 12).
- [ ] `src/tally/judge.ts`: `judgeReport({ today, origin, raw, registries, state })` →
      `{ status, reply, totals }`, the 17 steps in table order.
- [ ] `tests/unit/tally-contract.test.ts`: every fixture case through `judgeReport`;
      `iso_week_of_day` cases through `isoWeekOfDay`; direct boundary tests for
      `parsePeriod`.
**Call chain:** in this increment, the fixture suite → `judgeReport` → `checkShape` /
`parsePeriod` / `expandRegistry`. In 1.2: the hermetic fake receiver → `judgeReport`, and
the client's send path → `checkShape`. No page calls it yet, deliberately (see Reasoning:
the live page stays on version 1); this is recorded as the one module with no production
caller, to be removed from that list by 1.2.
**Wiring test:** `tally-contract.test.ts` over the whole fixtures file. Against a stub that
returns 200 for everything it fails on every refusal case; against one that refuses
everything it fails on every acceptance. A count of cases run is asserted against the
file's length so an empty or filtered loop cannot pass.
**Depends on:** Phase 2.
**Write-set:** `src/tally/contract.ts`, `src/tally/judge.ts`,
`tests/unit/tally-contract.test.ts`.
**Risks:** ISO week arithmetic at year ends; step order (a report wrong in two ways must
get the earlier step's reason). Both have named cases.
**Done when:**
1. *Behavioural:* every hand-written case gets exactly its expected status, reply and
   totals from one function with no per-case branches.
2. *Verification:* `npm run test`.
**Validation:** narrow, plus mutation testing in the close-out.

### Phase 4: Close-out

- [ ] Mutation testing (`stryker`) over `src/tally/contract.ts` and `src/tally/judge.ts`,
      config widened for it; each survivor classed equivalent or real, real ones closed with
      a case or a test. Committed green before each round.
- [ ] `CHANGELOG.md` entry; `RUN-TALLY-01-SUMMARY.md` with red→green evidence, gate output
      and the files ledger.
- [ ] Push, open the PR, record its checks. Parent plan Execution Log and Next pass in a
      discovery PR.

## Open Questions

None blocking. For the owner to override if wanted: the three "Decided by agent" items in
Reasoning.

## Review Log

### Pass 1: Gap-analysis step — 2026-11-29
Reverse search terms: `src/measure`, `measure/`, `croft-measure`, `measure-list`,
`spike/tally-m0/contract`, `tally`, `validateWirePayload`, `serialiseFlush`; this repo, all
file types; sibling repos for `spike/tally-m0` and `fixtures.json` sha (the parent plan's
Execution Log cites the old path and hash as a record of M0, which stays true as history).
Base: `origin/main` `a3ea5cd`.
**Found:**
- The draft contract does not say what happens to a week sent to a month-grain app.
- The draft cases cannot be run by a program: three `given` conditions and two registries
  are prose; the too-large case's body is a placeholder string.
- Boundaries the parent plan names and the draft lacks: names at the cap and one over; name
  length; the body size limit from below; ISO week periods at the look-back limit.
- `stryker.config.json` and `vitest.stryker.config.ts` are scoped to pds-walker only.
- `CLAUDE.md` § Structure would not mention the library's directory.
**Concurrency:** no changes — sequential confirmed.
**Changed:** all of the above written into Phases 2–4 and Reasoning.
**Confirmed:** no neighbour touches these files; the rename does not need a storage change;
`tests/fixtures/` and JSON imports are available.

### Pass 3: Quality gates — 2026-11-29 (same session; not a fresh context, and it wrote what it checks)
Independent review (Pass 2) skipped as a quick plan: the parent plan had all three passes
and this increment adds no external system and no write path.
- **Wiring:** Phases 1 and 2 have entry-point tests. Phase 3's module has no production
  caller in this increment; stated in its call chain with the increment that wires it,
  rather than claimed as wired.
- **Tests that can fail:** each wiring test says what it shows against a stub; the case
  count is asserted; expected values come only from the hand-written file.
- **Observability:** not applicable to a pure function; the fixture suite names the failing
  case id in its message.
- **Size:** each phase is within three files counting the rename and the fixtures pair as
  atomic units.
- **Validation calibration:** narrow throughout, with mutation testing on the logic.

## Execution Log

### Phases 1–4 — built 2026-11-29 (evidence: `RUN-TALLY-01-SUMMARY.md`)

- **Phase 1 delivered:** `810aba5`. 14 source files imported the module (the plan guessed
  15); two tests renamed. Gate green, 121 e2e.
- **Phase 2 delivered:** `6fd9a2f`. 36 cases became 64, then 65 in Phase 4.
- **Phase 3 delivered:** `7646790`. All 64 cases passed on the first run of the real
  function: no case and no sentence of the contract had to change to agree with the other.
- **Phase 4 delivered:** mutation testing, two rounds; changelog; run summary.

**Changes to the contract made during execution, beyond the plan (decided by agent; each has
its reason in the document):**
- Every reply carries `Access-Control-Allow-Origin: *`. The draft set the header only for a
  registered origin. A browser hides a reply without it, so a report refused for good
  (malformed, or from an unregistered origin) would have looked like "no reply" and been
  retried for 35 days.
- A field of the wrong JSON type is `malformed` (step 3), so `ticket: 12345` and
  `ticket: "short"` get different, predictable reasons.
- `3.0` for a whole number is declared unspecified rather than left silent.
- The example registry gained `feature_old` (expired) so a case can show two expired names
  coming back sorted.

**Deviations:**
- `tests/unit/tally-fixtures.ts` (a loader shared by the two suites) was not in Phase 2's
  write-set; it is test support for the fixtures pair.
- The worktree's `node_modules` was a link to the shared checkout's, which lacks the
  mutation tool; replaced with a real `npm ci` in the worktree. A first attempt with bare
  `npx stryker` fetched an unrelated old package of that name from the registry and failed
  to start; nothing from it was kept. Use `npx --no-install stryker`.

**Mutation testing** (`npx --no-install stryker run --mutate
'src/tally/contract.ts,src/tally/judge.ts'`): round 1, 318 mutants, 27 survived, 2 uncovered;
round 2 after fixes, 328 mutants, 7 survived, 97.91%. Round 1's real gaps, all closed with
tests or one case: no report with a wrong JSON type for `app`, `period` or `counts`; ticket
length and anchors; day arithmetic on a day that does not exist; registry expansion evaluated
while the test file loaded, so no test owned it; dropped lists never sent out of order. Two
findings were code, not tests: a `week < 1` guard and a month regex that could not change any
answer, both removed. The 7 that remain are equivalent:
- the day regex's two anchors — a string that matches without them fails the round-trip
  comparison on the next line;
- the week regex's two anchors — the week is named back from its Monday and compared to the
  whole input;
- `typeof n === 'number'` — `Number.isInteger` is already false for anything else;
- the `catch` body in `parseJson` — an empty block also yields `undefined`;
- the `?.` in `storedAs` — the period was parsed successfully two checks earlier.

**Not done here, by plan:** no page calls `judgeReport` or `checkShape` yet (increment 1.2);
`timing_bucket_ms`, `region_of_zone` and `client_action_for_status` tables are in the cases
file and deferred by name in `tests/unit/tally-fixtures.test.ts`.

## Next pass

This plan is complete once its PR merges (owner's call). Next is increment 1.2 (the factory,
the per-period ledger, the two transports, the package export), which gets its own plan:
`/phase-plan pass1 tally M1 increment 1.2 in croft-pwa — parent plan /Users/cpettet/git/chasemp/CroftC/discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md`.
M2 (the receiver, croft-stack) is unblocked by this increment and reads
`tests/fixtures/tally/v2/fixtures.json` at the merged commit.
