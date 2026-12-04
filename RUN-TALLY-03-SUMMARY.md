# RUN-TALLY-03-SUMMARY — tally increment 1.3: the sharing choice, clear, the panel as an export

date: 2026-12-04 · plan: `plans/2026-12-04-plan-tally-panel-and-controls.md` · parent:
`discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md` § M1 · branch
`claude/usage-measurement-panel` · session https://claude.ai/code/session_01F8QPfmUCW9jdRcTEbBeisb

## What happened, in order

1. Plan drafted; one independent reviewer, read-only, told to break the default flip, the
   carry-over of earlier choices, clear, and the panel against the code. Thirteen findings.
   It found no way for counts made while sharing was off to be sent. It did find that the
   carry-over as first written could lose an explicit "off" four ways, and that sharing
   turned off by the privacy signal would not have withdrawn waiting counts. All folded in
   before any code.
2. `75be5a4` the sharing choice. `557e238` withdraw-when-off, clear, old periods removed.
   `511f52e` the panel and its stylesheet as exports. `9514334` the site on them, default
   on, earlier choices carried. `cfd35d8` the Settings entry. `2bd10ec` gaps from mutation
   testing.
3. Mutation testing, two rounds, with tests and one fix between.

## Red → green

| Step | Red | Green |
|---|---|---|
| Sharing choice | `createSharing is not a function` | 23 passed |
| Withdraw and clear | 11 failed | passed; then 1 existing test rewritten for the new rule |
| Old periods removed | failed against the built library | passed |
| Panel, packed stylesheet, no-hex | 21 failed | 25 passed |
| Carry-over of the old choice | module missing | 9 passed |
| Metrics page (e2e) | **not run red** against the old page | 14 passed |
| Settings entry (e2e) | failed: no heading; then failed: link 36px tall | passed |
| Clear with failing writes | 1 failed | passed |

## Gate

`npm run test` on Node 22, on the final code: exit 0 (632 unit, 132 e2e, including axe,
the 320/360/390 overflow check and the content-policy check on Metrics and Settings).

## By hand, against the real receiver on this machine

`tools/tally-local.mjs`, Chromium, 390px wide, two fresh profiles:

- No stored choice, no signal: the page said "Sharing is on by default. You have not
  chosen."; one report, `page_home: 1`, answered 200; `tally show` listed it. The visit
  to Metrics itself waited behind the five-minute floor, as designed.
- With Global Privacy Control injected: the page said so; no request to the receiver.
- No content-policy violation in either.

## Not established

- The panel under another app's stylesheet or fun's skins (M5, M6).
- Real Safari and iOS (unchanged from 1.2).
- The wording of the three sharing sentences has not been read by the owner.

## Files touched

| Path | Why |
|---|---|
| `src/tally/sharing.ts`, `panel.ts`, `panel.css`, `index.ts`, `tally.ts` | the library |
| `src/tally-app.ts`, `src/tally-carry-choice.ts`, `src/pages/metrics.ts`, `src/pages/settings.ts` | the site |
| `src/tally-consent.ts` | deleted |
| `build.mjs`, `styles.css`, `package.json`, `tools/copy-lib-assets.mjs` | stylesheet shipping, tap floor for links |
| `tests/unit/tally-{sharing,panel,carry-choice,core,export}.test.ts`, `brand-nohex.test.ts` | unit |
| `tests/e2e/metrics.spec.ts`, `settings.spec.ts` | browser |
| `docs/TELEMETRY.md`, `docs/TALLY-CONTRACT.md`, `CHANGELOG.md`, `CLAUDE.md`, `stryker.config.json` | docs, mutation scope |
| `plans/2026-11-29-plan-tally-dep-gate.md` | a stale "still owed" corrected |
