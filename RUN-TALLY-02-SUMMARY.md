# RUN-TALLY-02-SUMMARY — tally increment 1.2: the client core

date: 2026-11-29 · plan: `plans/2026-11-29-plan-tally-core.md` · parent:
`discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md` § M1 · branch
`claude/tally-core` · session https://claude.ai/code/session_01F8QPfmUCW9jdRcTEbBeisb

## What happened, in order

1. Plan drafted; one independent reviewer set to refute the ledger design while the export
   and transports were built. It returned twelve findings, three of them double-counts in the
   design as first written (a count in one tab erasing another tab's posted report; two tabs
   sending at once; storage that refuses writes). All folded into the plan before the ledger
   was written.
2. `09ebdff` the `croft-pwa/tally` export. `2aad88c` transports and a fake receiver built on
   `judgeReport`. `5b57c20` `periodOf`. `b82a1f5` the ledger. `be0a0ac` `createTally`.
   `caa6791` croft-pwa on its own export; version 1 deleted.
3. Mutation testing, three rounds, with test fixes between.

## Red → green

| Step | Red | Green |
|---|---|---|
| Export | `Missing "./tally" specifier in "croft-pwa" package` | 3 passed |
| Transports | `actionForStatus is not a function` | 43 passed |
| `periodOf` | 7 failed, `periodOf is not a function` | passed |
| Ledger | not run red: first run after the module existed | 35 passed |
| `createTally` | not run red; first run 80 of 82, both failures wrong expectations of mine | 102 passed |
| Metrics page (e2e) | 4 of 5 failed against the version-1 page | 5 passed |

The two "not run red" rows are covered by mutation testing instead; see the plan.

## Gate

`npm run test` on Node 22 (fnm): exit 0. Unit and e2e counts are in the PR's `gate` check on
the final commit.

## Seen in a real browser

Built site at 390px wide, Chromium, scripted: sharing turned on, three pages visited. Stored
values held only `tally:croft-pwa:counts`, `tally:croft-pwa:sends` and the sharing choice; no
identifier of any kind. The page showed the next report as
`{"v":2,"app":"croft-pwa","period":"2026-11-29","ticket":null,"counts":{…}}` and each count as
sent, waiting or not shared.

## Mutation testing

Round 3: 581 mutants, 17 survived, 3 uncovered (96.67%), each classed in the plan.

## Files

| Path | Change |
|---|---|
| `src/tally/index.ts`, `ledger.ts`, `transport.ts`, `tally.ts` | new |
| `src/tally/contract.ts`, `judge.ts` | `periodOf`, `.js` suffix, optional `disclosure` |
| `src/tally/measure.ts`, `store.ts`, `expiry.ts`, `registry.ts` | deleted |
| `src/tally/consent.ts` → `src/tally-consent.ts` | moved out of the library |
| `src/tally-app.ts`, `src/tally-registry.ts` | new |
| `src/nav.ts`, `src/pages/*.ts` (13) | import and call |
| `src/pages/metrics.ts` | rewritten on `view()` |
| `tests/unit/tally-{export,ledger,transport,core,app-registry}.test.ts`, `tally-fake-receiver.ts` | new |
| `tests/unit/tally-store.test.ts`, `tally-registry.test.ts` | deleted |
| `tests/unit/tally-contract.test.ts`, `tally-fixtures.test.ts` | through the export; table moved to exercised |
| `tests/e2e/metrics.spec.ts` | rewritten |
| `package.json`, `tsconfig.lib.json`, `vitest.stryker.config.ts` | export, emit, mutation scope |
| `docs/TELEMETRY.md`, `docs/TALLY-CONTRACT.md`, `CLAUDE.md`, `CHANGELOG.md` | updated |
