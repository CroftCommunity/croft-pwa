# RUN-TALLY-01-SUMMARY — tally increment 1.1: contract home, checker, rename

date: 2026-11-29 · plan: `plans/2026-11-29-plan-tally-contract-and-rename.md` · parent:
`discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md` § M1 · branch
`claude/tally-contract` · session https://claude.ai/code/session_01F8QPfmUCW9jdRcTEbBeisb

## What happened, in order

1. **Rename** (`810aba5`). `src/measure/` → `src/tally/`, two unit tests renamed, 14 import
   lines, `docs/TELEMETRY.md` paths, `CLAUDE.md` structure line. Behaviour unchanged.
2. **Contract home** (`6fd9a2f`). `docs/TALLY-CONTRACT.md`; `tests/fixtures/tally/v2/`
   (`fixtures.json`, `registry.example.json`). Prose conditions became fields; 28 boundary
   cases added by hand.
3. **The contract as a function** (`7646790`). `src/tally/contract.ts`, `src/tally/judge.ts`,
   `tests/unit/tally-contract.test.ts`.
4. **Mutation testing and close-out.** Two rounds; one more case (65 total).

## Red → green

| Step | Red | Green |
|---|---|---|
| Rename | the two renamed tests: `Failed to load url ../../src/tally/store` | 12 passed |
| Cases file moved | `ENOENT … tests/fixtures/tally/v2/fixtures.json` | — |
| Cases file structured | 3 of 9 failed (registries as prose; `given` without `state`; ticket reuse) | 9 passed |
| `judgeReport` missing | `Failed to load url ../../src/tally/judge` | — |
| `judgeReport` accept-everything stub | 64 of 64 cases failed | 64 of 64 passed on the first run of the real function |

## Gate

`npm run test` on Node 22 (fnm): exit 0 — see the PR's `gate` check for the run on the final
commit. Unit: 30 files, 331 tests. e2e: 121 passed.

## Mutation testing

Recorded in the plan's Execution Log: round 2, 328 mutants, 7 survivors, all classed
equivalent with the reason for each.

## Files

| Path | Change |
|---|---|
| `src/measure/*` → `src/tally/*` (5 files) | renamed |
| `src/nav.ts`, `src/pages/*.ts` (13) | import path |
| `tests/unit/measure-*.test.ts` → `tally-*.test.ts` (2) | renamed |
| `src/tally/contract.ts`, `src/tally/judge.ts` | new |
| `tests/unit/tally-contract.test.ts`, `tally-fixtures.test.ts`, `tally-fixtures.ts` | new |
| `spike/tally-m0/contract/*` → `docs/TALLY-CONTRACT.md`, `tests/fixtures/tally/v2/*` | moved, extended |
| `spike/tally-m0/README.md`, `docs/TELEMETRY.md`, `CLAUDE.md`, `CHANGELOG.md` | pointers and entry |
| `stryker.config.json`, `vitest.stryker.config.ts` | scope widened to `src/tally/` |
| `plans/2026-11-29-plan-tally-contract-and-rename.md` | new |
