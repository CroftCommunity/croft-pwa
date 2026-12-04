# Tally increment 1.3: the sharing choice, the clear control, and the panel as an export

**Status:** built 2026-12-04; evidence `RUN-TALLY-03-SUMMARY.md`. Parent:
`discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md` § M1, increment 1.3
(rules R11, R14; defect 4 and the panel half of defect 9).

## Problem Statement

A visitor to a Croft app should be counted without being interrupted, should be able to see
everything that is counted and sent, and should be able to stop it or wipe it in one tap.
Today, in croft-pwa:

- **Sharing is off until someone finds the switch.** The owner decided the opposite
  (R11, 2026-11-29): sending is on by default, with the disclosure and the off switch in
  settings, because at these audience sizes an opt-in yields too few reports to read.
  Since 2026-12-03 the published site really sends, so the default now decides whether
  the receiver gets anything at all.
- **The browser's privacy signal is ignored.** R11 and the contract (§ 5) say Global
  Privacy Control sets the default to off when the visitor has made no choice.
- **There is no clear control** (defect 4; contract § 5 defines "Clear").
- **The page does not say why sharing is on or off.** The design standard
  (`docs/DESIGN.md` Foundations) requires the surface to name which of the three is in
  force: the visitor's choice, the browser's signal, or the default.
- **The panel is croft-pwa's own page code** (`src/pages/metrics.ts`) styled by
  croft-pwa's stylesheet. arecipe and fun (M5, M6) cannot install it, so each would
  write its own disclosure, and the three would drift.
- **Settings has no "Usage data" entry** (R11 names it).

## Approach

Three additions to the library `croft-pwa/tally`, then croft-pwa moves onto them.

1. **`createSharing`**: the sharing choice as a stored value with the R11 precedence.
   It answers "is sharing on, and because of what" and takes an explicit choice.
2. **`tally.clear()`**: removes everything the library stored for this app except the
   sharing choice.
3. **`renderPanel`** and a stylesheet shipped beside it: the whole disclosure (sharing
   and why, the next report, counts, what is counted, recent events, clear) as one
   element an app mounts.

croft-pwa's Metrics page becomes a thin mount of `renderPanel`; its `tally-consent.ts`
is deleted; a visitor's earlier explicit choice is carried over; Settings gains a "Usage
data" entry that opens the Metrics page.

## Reasoning

### The sharing choice

- **A separate object, not an option folded into `createTally`.** `createTally` keeps
  `sharing: () => boolean`. *Why:* the ledger's rule ("asked at every record and every
  flush") stays as proved in increment 1.2, and the new object is small and tested alone.
  (Pass 2 corrected the count given here first: nine `createTally` call sites, not 36.)
- **Off for any reason withdraws, and the core enforces it** (Pass 2, finding 3). With
  the default on, sharing can become off without anyone pressing the panel's switch:
  the privacy signal appears, another tab chooses off, an app calls the object itself.
  If only the switch called `stopSharing()`, counts would sit "waiting" beside a page
  saying "off", and be sent if sharing came back. So `createTally` itself withdraws
  whenever it is asked to record, flush or show a view and finds sharing off with
  anything waiting or in flight. `stopSharing()` stays public and becomes redundant for
  a caller who forgets it. This reverses a behaviour increment 1.2 left open (a test
  comment reads "the app has not called stopSharing yet"); that test is rewritten first.
  *Rejected:* `createTally({ sharingDefault })` owning the state: it rewrites the core's
  interface in the same change that flips a live default, and the rule above removes
  the hazard that argued for it.
- **Stored as a value.** Key `tally:<app>:sharing`, values `on` or `off`. Anything else,
  or nothing, is "no choice". Turning sharing back on stores `on`; it never removes the
  key (`docs/DESIGN.md`: a removed key reads as "never chose" and would hand the
  decision back to the default or the signal).
- **Precedence, in order:** the stored choice; else off if
  `navigator.globalPrivacyControl === true`; else the app's default, which is on unless
  the app passes `defaultOn: false` (roadmap: "per-app setting in the library").
- **What it reports:** `{ on, because: 'you' | 'privacy-signal' | 'default' }`. The panel
  turns that into a sentence.
- **When storage is blocked** the choice cannot be read, so the default applies; the
  core already sends nothing in that state (increment 1.2). A choice made on such a page
  is held in memory for the page, so tapping "off" still holds until it is left.
- **A failed save is said out loud** (Pass 2, finding 7). With the default on, a choice
  of "off" that cannot be stored fails in the unsafe direction: it holds for this page
  and the next page shares again. The object reports `saved: false` and the panel says
  the choice could not be saved and will not outlast the page.
- **The stored choice and the privacy signal are both read at each ask, never cached**,
  so a choice made in one tab is seen by the next ask in another and the object needs no
  lifecycle. Tests pass it in; Chromium does not have the property (contract D7).

### What flipping the default does to people who already visited

- A visitor who pressed the switch has `croft-measure-consent` stored as `on` or `off`
  (that key was only ever written by the switch). **That choice must win.** croft-pwa
  carries it into the new key and removes the old one. This is app code
  (`src/tally-app.ts`), not library code: the old key is croft-pwa's history. The rules
  (Pass 2, finding 2), each with a test:
  - It runs on **every page load, whenever the old key is present**, with no "done"
    flag: a tab left open across the release still runs old code and can write the old
    key again.
  - **An old `off` always wins.** An old `on` is carried only if the new key holds no
    choice (an `off` chosen since, in a new tab, is the later word).
  - **The old key is removed only after the new key reads back** with the carried
    value. If it cannot be stored, the old key stays and is honoured for the page.
  - It runs **before** `createTally` and `start`, so the first count of the page is
    recorded under the carried choice.
- A visitor who never pressed it has nothing stored and is, from this release, sharing
  by default (or not, under the privacy signal). A tab opened before the release keeps
  running the old code until it is reloaded, and goes on saying "Sharing: off" and
  recording locally meanwhile: it under-counts and never over-sends. **Counts recorded
  before the release
  were recorded with sharing off, so they stay local for good**: the ledger decided that
  at record time (`record(..., sharing)`), and nothing here revisits it. Only what is
  counted after the release can be sent.

### Clear

- **It removes both of the library's stored values for the app**, not only "local
  history and unconfirmed counts" as contract § 5 words it. *Why:* the two cannot be
  separated safely. What is waiting is `counted − sent`; removing `counted` while
  keeping `sent` would leave the next counts of the same names swallowed until they
  exceeded the old `sent`. Removing everything is also the plainer promise: after
  "Clear", this browser holds nothing about what you did. The contract sentence is
  widened to say so; the receiver is unaffected.
- **A report in flight is dropped, not finished.** If its answer arrives afterwards,
  `settle` ignores it (it already ignores an answer whose ticket is not the period's
  flight). If the receiver had added it, it stays added: clearing is local.
- **The sharing choice is kept.** Clearing history is not "ask me again".
- **It does not take the send lock.** A clear that lands while a report is being
  posted is safe: the answer is ignored and the next report is built from empty counts.
  (Pass 2, finding 6: the "stored but not yet posted" window the first draft named does
  not exist; those two steps are adjacent and synchronous.)
- **It empties the page's in-memory copy too** (finding 4), or a later storage failure
  would bring the cleared counts back into view.
- **A send that finishes after a clear writes nothing back** (finding 5): `sendPeriod`
  skips the write when the answer changed nothing, so the keys stay gone.
- **One race is accepted and pinned by a test.** If another tab is in the middle of
  recording (it has read the counts and not yet written them) at the instant of a
  clear, its write brings back the old counts with no record of what was sent, and those
  are sent again: an over-count at the receiver. The window is one synchronous
  read-then-write in another process. Before this increment the same race could only
  lose a count. Closing it needs a stored generation number; not done, said in
  `docs/TELEMETRY.md` Known limits.

### The panel

- **One function, `renderPanel(options) → HTMLElement`**, redrawing itself after each
  action. Options: the tally, the sharing object, the registry, and two strings the
  library cannot know: where reports go, and what this build does about requests.
- **Styles ship as a file, `croft-pwa/tally/panel.css`**, not injected. *Why:* every
  Croft app's content policy is `style-src 'self'`; a `<style>` element or a `style`
  attribute would be blocked. The app links or concatenates the file.
- **Its own class names (`tally-…`), its own layout rules, no colours of its own.** It
  reads the host's custom properties with plain fallbacks (`var(--border, currentColor)`)
  so it is legible unstyled and takes the host's skin where there is one (fun's skin
  rule: restyle anything, restructure nothing). `tests/unit/brand-nohex.test.ts` keeps
  hex out.
- **Buttons are at least 44px tall in the panel's own CSS**, so the tap floor does not
  depend on the host.
- **No headings above `h2`**, and the top level is an option for a host that mounts the
  panel under its own `h2`. The host page owns `h1`.
- **The pressed button keeps focus across a redraw** (Pass 2, finding 13): the panel
  redraws after each action, and three apps inherit that.
- **The module touches no DOM when imported**, so the package still loads in plain Node.
- **The "on, because…" sentence is an export of its own** (`sharingSentence`), so the
  Settings entry and the panel cannot drift (finding 10).
- **Wording is the library's**, so the three apps say the same thing. The sentence
  about what any web request carries stays; the destination sentence is the app's.
- *Rejected:* a web component. It would bring shadow-DOM styling questions to every
  host skin for no gain at this size.

### The settings entry

R11 says settings carry "a plainly named 'Usage data' entry that opens the panel".
croft-pwa is pages, not modals, so the entry is a panel on the Settings page with one
sentence saying whether sharing is on and why, and a link to the Metrics page.

### Decided by agent (override freely)

- The panel lives on the existing Metrics page and the nav label stays "Metrics".
- `clear()` asks for no confirmation: it is undoable only in the sense that counting
  starts again, and nothing clear removes is of value to the visitor.
- The "Send now" button stays in the panel; it is how a visitor sees a report leave.

## Verified Assumptions

- `settle` ignores an answer for a ticket that is not the period's flight
  (`src/tally/ledger.ts`, read 2026-12-04). So a clear during a send cannot resurrect
  counts.
- `record` decides sent-or-local at record time (`ledger.ts` `record`, the `sharing`
  input). So flipping the default cannot send old counts.
- The only writers of `croft-measure-consent` are `setConsent` (the switch) and one e2e
  test. Reverse search 2026-12-04.
- `tsconfig.lib.json` inherits `lib: ["ES2022","DOM","DOM.Iterable"]`, so a DOM-building
  module compiles into `lib/`. `tsc` does not copy `.css`: `build:lib` needs a copy step.
- jsdom is already a dev dependency and one unit suite uses it
  (`tests/unit/feed-parse.test.ts`).
- The build concatenates `tokens.css` and `styles.css` into one served stylesheet under
  a gzip budget (`build.mjs`, step 2). The panel's CSS joins that concatenation.
- `navigator.globalPrivacyControl` is absent in Chromium 149, present in WebKit and
  Firefox (contract § 5, D7). Not re-measured.
- **Not verified:** how the panel looks under fun's skins and arecipe's stylesheet.
  That is M5 and M6; this increment proves it unstyled and under croft-pwa.

## Documentation Impact

- `docs/TELEMETRY.md` — the Sharing bullet, "What runs here today", Known limits. Phase 4.
- `docs/TALLY-CONTRACT.md` § 5 — the Clear sentence widened; the storage key named.
  Phase 2. The cases file is untouched, so the receiver's pin holds.
- `CHANGELOG.md` — one `tally` entry and one `site` entry. Phase 5.
- `CLAUDE.md` § Structure — the `src/tally/` line gains the panel. Phase 3.
- `README.md` — grepped for "tally" and "Metrics": check in Phase 5.
- `plans/2026-11-29-plan-tally-dep-gate.md` — still says the live probe is "still owed
  after merge"; it was done (arecipe #114, run 46319377830). Fixed in Phase 5.
- `plans/2026-11-29-plan-tally-core.md`, `RUN-TALLY-02-SUMMARY.md` — name
  `tally-consent.ts`; historical, left as written.
- Parent roadmap in discovery — Execution Log and Next pass. Close-out, separate PR.
- croft-stack `tally/deploy/registries/croft-pwa.json` — no change: no counter is added.

## Delivery shape

One PR to croft-pwa from `claude/usage-measurement-panel`, merge commit; the owner said
"merge at will" for this feature (2026-11-30); claim file for "landing on main" at merge
time. Gate: `npm run test` on Node 22 via fnm. **Landing deploys**: the site publishes
from `main`, so from the merge every visitor without a stored choice and without the
privacy signal sends reports to `tally.croft.ing`. Rollback is reverting the merge
commit: the default returns to off for anyone who has not chosen, and a choice stored
under the new key is then unread (the old code reads the old key, which the migration
removed). That loss on rollback is accepted and stated here.

## Concurrency Map

All phases sequential: each builds on the module the previous one adds.

## Phases

### Phase 1: The sharing choice

**Goal:** the library can say whether sharing is on and why, and store a choice.
**Write-set:** `src/tally/sharing.ts` (new), `src/tally/index.ts`,
`tests/unit/tally-sharing.test.ts` (new); `tests/unit/tally-export.test.ts` (its list of
packed modules gains `sharing.js`).
**Behaviours tested:** no choice and no signal → on, because default; `defaultOn: false`
→ off, because default; signal true and no choice → off, because privacy-signal; a
stored `on` beats the signal; a stored `off` beats a default of on; choosing on after
off stores `on` (the key is never removed); an unreadable stored value is no choice;
reads that throw → the default, and a choice made then holds for the page; writes that
throw → the choice holds for the page and the state says it was not saved; the key is
scoped by app; the signal is read at each ask; a choice made through a second object
over the same storage is seen by the first at its next ask; each of the three reasons
has its sentence.
**Done when:** an app can build the object from the package export and get the right
answer in each state. `npm run build:lib && npx vitest run tests/unit/tally-sharing.test.ts tests/unit/tally-export.test.ts`.
**Validation:** unit.

### Phase 2: Off withdraws, and clear

**Goal:** sharing that is off for any reason withdraws what was waiting; one call
removes everything the library stored for the app except the choice.
**Write-set:** `src/tally/tally.ts`, `tests/unit/tally-core.test.ts`,
`docs/TALLY-CONTRACT.md`.
**Behaviours tested, withdraw:** counts waiting when sharing becomes off without
`stopSharing()` are local after the next record, flush or view, and are not sent when
sharing returns (the 1.2 test that left this open is rewritten first); a report in
flight then is dropped and its late answer ignored; with nothing waiting, no write is
made.
**Behaviours tested, clear:** after clear the view has no periods, no events, no last
attempt, nothing next; the two keys are gone from storage and stay gone when a send
that was under way finishes; the sharing key is untouched; counts recorded after a
clear are sent in full (not swallowed by an old `sent`); a clear while a report is
being posted: the answer changes nothing and the next report is built from what was
counted after; record, clear, then storage starts failing: the view stays empty; clear
on a page whose storage is already blocked empties the view and does not throw; the
accepted race, pinned: another tab's stale write after a clear brings the old counts
back and they are sent again.
**Done when:** as above through the export.
`npm run build:lib && npx vitest run tests/unit/tally-core.test.ts`.
**Validation:** unit, against the fake receiver.

### Phase 3: The panel

**Goal:** an app mounts one element and gets the whole disclosure.
**Write-set:** `src/tally/panel.ts` (new), `src/tally/panel.css` (new),
`tests/unit/tally-panel.test.ts` (new, jsdom); with `package.json` (`exports`,
`build:lib` copy), `src/tally/index.ts`, `tests/unit/tally-export.test.ts` (packed
modules, `panel.css` resolves and is packed), `tests/unit/brand-nohex.test.ts` (a
`panel.css` case: it reads only `styles.css` today) and `CLAUDE.md` as the atomic
export unit.
**Behaviours tested:** the sharing sentence for each of the three reasons; the switch
turns sharing off and withdraws what was waiting, then on again sends only what is
counted after; the next report is shown exactly, or the right empty sentence; counts by
period with each state's label; every registry entry with its disclosure and expiry; the
destination and request sentences are the app's strings; clear empties the panel;
"Send now" sends and the last-attempt line updates; no element carries a `style`
attribute and no `<style>` is created; no heading above `h2`, and the level option
moves them down; every button has a name; the pressed button still has focus after the
redraw; a choice that could not be saved is said; importing the module in plain Node
does not throw.
The package boundary: `croft-pwa/tally/panel.css` resolves and is packed.
**Done when:** a consumer importing only `croft-pwa/tally` renders the panel in jsdom.
`npm run build:lib && npx vitest run tests/unit/tally-panel.test.ts tests/unit/tally-export.test.ts tests/unit/brand-nohex.test.ts`.
**Validation:** unit; axe and tap size are checked in Phase 4 in a real browser.

### Phase 4: croft-pwa uses them

**Goal:** the site's Metrics page is the exported panel; the default is on; an earlier
choice wins; Settings has the entry.
**Write-set (two atomic units, split as 4a and 4b):**
- 4a: `src/tally-app.ts`, `src/pages/metrics.ts`, `src/tally-consent.ts` (deleted),
  `build.mjs` (concatenate the panel CSS), `styles.css` (drop `.measure-list` if unused),
  `tests/e2e/metrics.spec.ts`.
- 4b: `src/pages/settings.ts`, `tests/e2e/settings.spec.ts`, `docs/TELEMETRY.md`.
**Behaviours tested (e2e, built bundle):** a first visit shares by default and the page
says "on by default"; with the privacy signal injected, a first visit does not share and
the page says why; a stored old-key `off` stays off and the old key is gone; a stored
old-key `on` stays on; an old `off` beats a new `on`, and an old `on` does not replace a
new `off`; old key `off`, first load is the home page: `page_home` is local and no
report is made; counts waiting when the privacy signal appears are withdrawn; counts made before the flip (seeded as local) are not sent; off
then on sends nothing counted while off; clear empties the page and storage; the
existing "second report carries only the difference" and "no identifier stored" tests
still hold; axe passes and nothing overflows at 320/360/390 on Metrics and Settings;
the panel's buttons are at least 44px tall; Settings shows the entry with the state and
links to Metrics. The test "sharing is opt-in, persists, and defaults off" is deleted,
not skipped.
**Done when:** `npm run test` green.
**Validation:** broad — the gate, then the local receiver loop
(`tools/tally-local.mjs`) driven in a browser: a first visit with no stored choice
moves a number in `tally show`.

### Phase 5: Close-out

Mutation testing on `src/tally/sharing.ts` and the clear and withdraw paths
(`stryker.config.json` `mutate` gains them), each survivor classed; `CHANGELOG.md`; the stale line in the dep-gate plan;
`RUN-TALLY-03-SUMMARY.md`; the roadmap log (discovery PR). After the deploy: one visit
to the published site in a clean browser profile, and the count read on the host.

## Open Questions

None blocking. For the owner's eye after landing (ADVISORY): the wording of the three
sharing sentences, which every app will inherit.

## Review Log

### Pass 1: Gap-analysis step — 2026-12-04

Reverse search terms, in croft-pwa (all file types, excluding `node_modules`, `dist`,
`lib`): `croft-measure-consent` (3 files), `tally-consent` (5), `getConsent|setConsent`
(4), `consent-toggle` (2), `stopSharing` (7), `globalPrivacyControl` (2),
`measure-list` (4), `opt-in|defaults off` (in TELEMETRY.md, metrics.spec.ts,
tally-consent.ts; the other hits are the pds-walker's unrelated wording). Sibling repos
`fun/src`, `arecipe/src`: no use of the consent key or the privacy signal. Base:
`origin/main` `306e583`. No open PR in croft-pwa; no other worktree on it.

**Found:**
- The Metrics e2e's "old keys" test asserts `croft-measure-consent` is **kept**; the
  migration removes it. That test is rewritten in Phase 4, not left failing.
- `tsc` will not emit `panel.css`; without a copy step the export would resolve to a
  missing file. Added to Phase 3 with a pack test.
- Phase 4 as first drafted touched seven files; split into 4a and 4b.
- Clear as the contract words it cannot be implemented safely (see Reasoning § Clear);
  the contract sentence changes in Phase 2.
- Rollback loses choices stored under the new key. Stated in Delivery shape.
**Concurrency:** no changes — sequential confirmed.
**Confirmed:** `settle`'s ticket guard; `record`'s record-time decision; the only
writers of the old consent key; the receiver's registry copy needs no change.

### Pass 2 (reduced): one independent reviewer — 2026-12-04

One reviewer, read-only, briefed on the six risk targets and told to break them against
the code. Thirteen findings; all folded in above and marked where they landed.

**It confirmed:** no path sends counts recorded while sharing was off; an old tab or old
bundle against new state under-counts and never over-sends; removing both ledgers is the
right clear; rollback behaves as stated; the gate and previews post nothing.
**Defects:** the export test's module list was in no write-set, so Phase 1 would have
left the gate red (1); the migration had no rule for a second run, for both keys
present, for a write that fails, or for ordering, and each could lose an explicit "off"
(2).
**Gaps that changed the design:** off by privacy signal never withdrew, so the page
and the ledger could disagree and withdrawn-looking counts could be sent later: the core
now enforces it (3). Clear left the in-memory copy (4); a finishing send re-created a
key (5); the clear-versus-send test described a window that does not exist, and the real
race is a stale write that now over-counts: accepted and pinned (6). A failed save of
"off" is now unsafe and must be said (7). The no-hex test did not cover the panel's CSS
(8). Every done-when command lacked `build:lib` (9). The sentence must be one export
(10).
**Not taken:** a Current-beside-Proposed mock for the changed page (13). The owner asked
for the build to continue; the wording is listed for their eye after landing.

### Pass 3: Quality gates — 2026-12-04 (same session; not a fresh context)

- Size: every phase is within three files or one atomic unit; Phase 4 is 4a and 4b.
- Each phase names behaviours, a command that includes `build:lib`, and a validation tier.
- Scope against the Problem Statement: nothing added beyond it except the core's
  withdraw rule, which Pass 2 showed the default flip requires.
- Rollback and the deploy-on-merge consequence are stated in Delivery shape.
- Verified Assumptions re-read after Pass 2: the claims the reviewer found wrong (the
  no-hex coverage, the call-site count) are corrected in place.

## Execution Log

### Phases 1–5 — built 2026-12-04 (evidence: `RUN-TALLY-03-SUMMARY.md`)

**Changed from the plan while building:**
- **A second behaviour fix in the core.** The withdraw test showed that a period past the
  look-back was removed only when something in it was unsent; one fully sent or only local
  stayed on the device for good. Fixed with its own test (increment 1.2's defect).
- **Withdraw runs before pruning**, or counts the visitor's sharing took back were
  reported as "dropped unsent".
- **`Sharing` and `Panel` members are plain functions**, not methods, so
  `sharing: sharing.on` is safe to write; the lint rule caught the first shape.
- **`a.btn` did not meet the 44px floor** (a link is inline); found by the Settings entry's
  test, fixed in `styles.css`.
- **Clear on a page whose writes are failing** left an earlier page's data in storage;
  found by mutation testing, fixed.
- **The migration is its own module** (`src/tally-carry-choice.ts`) with unit tests, where
  the plan put it inside `tally-app.ts`.

**Not done as planned:**
- The rewritten Metrics browser tests were not run against the old page first. The unit
  suites under them were seen red; mutation testing covers the library half.
- The panel was not mutation-tested (`panel.ts` is DOM building; its tests are behaviour
  checks in jsdom and the browser).

**Mutation testing** (`sharing.ts`, `tally.ts`): 358 mutants, 20 not killed on the first
run. Eleven were real gaps in the new code and now have tests (one was the clear bug
above). After: 356 mutants, 9 not killed. Eight are increment 1.2's, classed there
(`tally.ts` 173, 188, 217, 279, 283). One is new and equivalent: `withdrawIfOff` calling
`duePeriods` with `{}` — with no `force` and no `current`, no period is held back, the same
as `force: true`.

## Next pass

Built. After landing: one visit to the published site in a clean browser profile, the
count read on the host, and the roadmap log (discovery). Then increment 1.4 (kinds of
counter) and the second half of M3 (the `publish` timer), per the parent plan.
