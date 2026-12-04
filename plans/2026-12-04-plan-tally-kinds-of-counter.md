# Plan — tally increment 1.4: kinds of counter (timings, region, moves)

Date: 2026-12-04. Parent: `discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md`
(M1, increment 1.4; rules R3, R4, R15, R16). Contract: `docs/TALLY-CONTRACT.md` § 2.
Status: executed in one run; log at the end.

## Problem Statement

The library counts two kinds of thing: a page opened and a feature used. The contract
already names three more, and the receiver already accepts them, and no app can record
them:

1. **How the app feels.** Ana opens a recipe and it takes four seconds to appear. Nothing
   counts that today. The owner asked for "time to first paint" style numbers every app
   gets, plus timings an app declares for its own actions (R15).
2. **Roughly where the audience is.** The owner chose a counter the visitor can read over
   anything derived from the connection (R3): once a day, one of six broad regions taken
   from the browser's time zone.
3. **Which page leads to which.** For pairs an app declares, a move from one page to
   another is counted (R16). These are multi-page sites, so the library must remember the
   previous page across a full page load, on the device only.

## Approach

1. **Pure rules in one module, `src/tally/kinds.ts`:** `timingBucket(ms)`, `regionOf(zone)`
   and `moveFor({ previous, current, type, fromSameSite })`. No clock, storage or browser.
2. **Three methods on the tally an app already holds:**
   - `time(name, ms)` and `timer(name)` (returns a stop function) for a declared timing.
   - `arrive(name, arrival)` for a page view: counts the page, counts the move from the
     previous page when that pair is declared, and remembers this page.
   - The region counter needs no call: the first count of a UTC day also counts
     `active_day__<region>`, when the registry declares a `region` metric.
3. **Browser glue in `src/tally/browser.ts`**, kept apart so the core stays testable
   without a browser: `browserArrival(win)` reads how the page was reached,
   `watchPage(tally, name, win)` calls `arrive` now and again when the page is restored
   from the back/forward cache, and `commonTimings(tally, win)` records `time_load`,
   `time_fcp` and `time_lcp`.
4. **croft-pwa turns each on:** the three common timings, the region counter, and two
   declared moves (home to guide, home to standards). The receiver's copy of the registry
   is updated and converged before the site that sends the new names deploys.
5. **The panel shows the remembered previous page**, labelled as kept on the device and
   never sent.

## Reasoning

- **Everything stays a name and a whole number.** A timing of 840 ms is one more of
  `time_load__le_1000`; a region is `active_day__europe`; a move is
  `nav_home__to__guide`. The wire shape, the ledger, the retry rules and the receiver are
  untouched (R4, R16). That is why this increment is small: it only chooses names.
- **The app never passes a bucket.** `time` takes milliseconds and the library picks the
  bucket, so two apps cannot disagree about edges (R15).
- **A timing that is not a real duration is not recorded.** Negative, infinite or
  not-a-number means the measurement failed; putting it in `gt_8000` or `le_250` would be
  a made-up fact.
- **When a move counts (R16, Pass 2), as one pure function:**
  1. a reload counts nothing;
  2. arriving at the page already remembered counts nothing (this is also what a return
     from another site looks like, whether the page was restored or loaded again);
  3. a fresh navigation counts only when it came from this app's own pages. Without that,
     home, then another site, then a bookmark to the guide would count home to guide;
  4. ~~a back or forward step counts~~ **Changed after review:** a back or forward step
     counts nothing. See the log.
  *Rejected: writing the previous page as the page is put away.* That event does not fire
  reliably on phones; arrival always runs.
- **"From this app" is a path prefix, not an origin.** croft-pwa is served from an origin
  it shares with other project sites, so a same-origin referrer can be another app.
  `browserArrival` takes a `scope` (default: the origin) and croft-pwa passes its own
  directory.
- **A page restored from the back/forward cache runs no script**, so without `watchPage`
  it would count neither the view nor the move. `watchPage` listens for that restore.
  This also means a restored page now counts as a page view, which it did not before.
- **Region is counted on first use of a UTC day, by any count**, not only a page view, so
  an app that records only features still gets it. The day is kept under
  `tally:<app>:day` and removed by "clear". Two tabs opened in the same instant can both
  count the day; accepted, the same way the clear race was accepted in 1.3.
- **Common timings are skipped when the page starts in the background.** A tab opened
  behind another paints when it is brought forward; that number measures the visitor, not
  the app. Largest contentful paint is taken at first hide or ten seconds after load,
  whichever is first, as the contract says. A browser that lacks an entry records nothing.
- **An app turns a common timing on by declaring it.** No second switch to forget, and the
  published registry stays the complete statement of what is counted.

## Order (each test seen failing first)

1. `kinds.ts`: buckets (each edge and one either side), regions (every table row, bare
   `UTC`, `+00:00`, `other`), move rule (reload, back, return from another site, first
   page, undeclared pair).
2. Core: `time`, `timer`, `arrive`, the day counter, `view().previousPage`, `clear`.
3. Browser glue with fakes; then croft-pwa's registry and pages; e2e through the built
   site: a move counted, a reload not, the region once, a load timing present.
4. Panel line; contract paragraph; docs; mutation run over `kinds.ts` and `browser.ts`.

## Not in this run

- An app-declared timing in croft-pwa itself (no natural action; arecipe is the first user,
  M5). The helper is unit-tested.
- Publishing `tally-registry.json` from the build.
- Safari on a real device (the gate runs Chrome only).

## Decided by the agent, for the owner to override

1. The two declared moves: home to guide, home to standards.
2. A restored page counts as a page view.
3. Timings are not recorded for a page that starts hidden.
4. The wording of the six new disclosures in `src/tally-registry.ts`.

## Execution Log

### Built 2026-12-04

Order as planned; each test seen failing first except where the summary says otherwise
(`RUN-TALLY-04-SUMMARY.md`).

### Independent review, read-only, after the build — six defects, all fixed test-first

1. **A back step could count a move that came from another site** (guide, another site,
   home by its address, back twice). Rule 4 above was wrong: the last page of this app
   shown in the tab is not the page the visitor came from. A back or forward step now
   counts nothing. *Cost:* home, guide, back counts no "guide to home". *Why this way:*
   a move is counted only when it is known.
2. **An expired page left the remembered page stale**, so home, expired page, guide counted
   home to guide. The tab's page is now remembered even when it is not counted.
3. **First contentful paint recorded the visitor's absence** when a visible page was put
   in the background before it painted. Not recorded after a hide.
4. **The region was never sent on the day sharing was turned on**, because the day was
   marked while the count stayed on the device. It is now counted once more when sharing
   is on later that day.
5. **`watchPage` accepted any name.** It now takes the tally and holds the name to that
   registry's pages.
6. **Tab storage that reads and takes no writes** froze the remembered page and paired
   every later page with it. A move now counts only if this page could be remembered.

Left as they are, and written into the contract: clear lets the region count again that
day; at a week or month grain a report carries the number of days used; a link opened in a
new tab counts no move; another tab keeps its remembered page through a clear.

Found and not part of this increment: a PR preview is served under the published site's
directory on the same origin, so it shares the site's stored counts (filed in `TODO.md`).

