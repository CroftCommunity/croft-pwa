# RUN-TALLY-04-SUMMARY — tally increment 1.4: timings, a once-a-day region, declared moves

date: 2026-12-04 · plan: `plans/2026-12-04-plan-tally-kinds-of-counter.md` · parent:
`discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md` § M1 (R3, R4, R15,
R16) · branch `claude/usage-measurement-kinds` · session
https://claude.ai/code/session_01F8QPfmUCW9jdRcTEbBeisb

## What happened, in order

1. Plan written. The contract (§ 2) already fixed the names, the seven ranges and the six
   regions, and the receiver already accepts them, so the increment only chooses when
   each name is counted.
2. `257fa76` the pure rules (`kinds.ts`), the core methods (`time`, `timer`, `arrive`, the
   day counter), the browser side (`browser.ts`), the panel line, croft-pwa's registry and
   pages. `02d7a7e` gaps from the first mutation run. `2e65fe7` documents.
3. One independent reviewer, read-only, told to break privacy, move counting, the region,
   the timings in a real browser, the types, and the contract against the code. It found
   nothing that puts anything but a declared name and a whole number on the wire. It found
   six defects, each reproduced by running the real code; all six were fixed test-first
   (`8be40ad` "six defects from the independent review"; the plan's log lists them). The largest:
   a back or forward step no longer counts a move, because the page it came from cannot be
   known.
4. Mutation testing, four runs, with tests between.

## Red → green

| Step | Red | Green |
|---|---|---|
| Pure rules | 50 failed (`timingBucket is not a function`) | 50 passed |
| Core: timings, region, moves | 24 failed of 26 (two pinned behaviour that already held) | 26 passed |
| Browser side, and the packed file list | 33 failed | 36 passed |
| Panel line | 1 failed | 19 passed |
| croft-pwa registry | 4 failed | 7 passed |
| Browser tests on the built site | 5 failed of 6 against the previous build (the sixth asserts no move, which already held) | 6 passed; 110 passed over five repeats of the three tally specs |
| Review defects | 8 failed | 119 passed in the three files |

Not seen failing first: the tests added from mutation runs. They close gaps in tests of
code that was already right, so they passed when written; the mutation rerun is what
shows they bite.

## Tests that changed, and why

- `tally-core.test.ts` builds its tallies from the example registry without the region
  metric. Those tests are about counting and sending; the region would add a name to every
  first report. The region has its own tests.
- `metrics.spec.ts` runs in a browser that exposes no timing entries (an init script), for
  the same reason: the common timings land a moment after load, so exact report contents
  and "nothing is waiting" would depend on that moment. Two expectations gained
  `active_day__europe`.
- `playwright.config.ts` pins the time zone to Europe/Lisbon.

## Gate

`npm run test` on Node 22, on the final code: exit 0 (757 unit, 138 browser).

## Mutation testing

`npx --no-install stryker run --mutate` over `kinds.ts`, `browser.ts`, `tally.ts`.

- First run: 26 survived, 7 not covered. Real gaps closed: load time read before the page
  had loaded; a zone starting with `/`; the default clock and default time zone; the name
  of the stored day; the log lines; the two catch blocks. Three branches were simplified
  away instead of tested (a double-record flag that could not fire, a guard after
  disconnect, a redundant undefined check).
- After the review fixes: two more real gaps closed (the region each day while sharing
  stays off; tab storage that throws on write).
- Left: 9 in `tally.ts` from increments 1.2 and 1.3, unchanged. 14 new. Thirteen are
  equivalent: an optional chain inside a `try` (three), the default arrival's fields
  (two), a null check the registry lookup repeats (two), an empty `catch` that falls
  through to the same answer (two), `navigate` in the list of known arrival types, the
  observer-missing check (the constructor throws into the same `catch`), an undefined
  check `includes` repeats, and the fallback word for a zone with no slash. One is real,
  harmless and untested: a page declared without the `page_` prefix.

## Not established

- Largest contentful paint in a real browser. It is proved against a fake window; a real
  page would have to be hidden or wait ten seconds.
- The back/forward cache in a real browser. Headless Chromium loads the page again on a
  back step; the restore path is proved against the fake window.
- Safari and Firefox. The gate runs Chrome only.
- The new names arriving at the real receiver. That is checked after the receiver's copy
  of the registry is converged and this lands (the roadmap log records it).

## Files touched

- Library: `src/tally/kinds.ts`, `browser.ts` (new); `tally.ts`, `panel.ts`, `index.ts`.
- Site: `src/tally-registry.ts`, `src/tally-app.ts`, the thirteen `src/pages/*.ts`.
- Tests: `tests/unit/tally-kinds.test.ts`, `tally-kinds-core.test.ts`,
  `tally-browser.test.ts` (new); `tally-core`, `tally-panel`, `tally-export`,
  `tally-app-registry`; `tests/e2e/tally-kinds.spec.ts` (new), `metrics.spec.ts`;
  `playwright.config.ts`.
- Documents: `docs/TALLY-CONTRACT.md` (§ 2 when a move counts, § 5 what is stored),
  `docs/TELEMETRY.md`, `CHANGELOG.md`, `CLAUDE.md`, `TODO.md` § 4, the plan.
