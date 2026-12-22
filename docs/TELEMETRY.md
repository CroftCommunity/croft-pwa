# Telemetry posture

Croft telemetry is **counter-based and privacy-preserving**: accountability to a
trusted human and honest product signal, never surveillance. croft-pwa is the
testbed where the design (from arecipe's `measure-proof` proof-of-concept) is
trialled before it lands in other Croft apps. The live surface is the
**Metrics** page; the mechanics live in `src/tally/`.

The report an app may send, and what the receiver does with it, is
[`TALLY-CONTRACT.md`](TALLY-CONTRACT.md) (version 3, accepted 2026-12-22; version 2 was
2026-11-29). The client is the
library `croft-pwa/tally`, which other Croft apps install; croft-pwa uses it through the same
export (`src/tally-app.ts`, `src/tally-registry.ts`). Plans:
`plans/2026-11-29-plan-tally-contract-and-rename.md`, `plans/2026-11-29-plan-tally-core.md`.

## The shape

Alice opens three pages on Monday. Her browser keeps "three, Monday" and, when a report is
due, says exactly that once. If she opens a fourth that evening the next report says "one
more", never "four". If a report gets no answer it is repeated unchanged, so a receiver that
already has it does not add it twice.

- **A registry the app owns** (`src/tally-registry.ts` here). Each counter declares its
  `type`, the day it `expires`, and a plain-language `disclosure` shown to the user. Written
  `as const`, so recording an undeclared name is a compile error; the library also refuses it
  at run time, and stops recording a name after its expiry day.
- **A ledger** (`src/tally/ledger.ts`): per UTC day (or week or month, the app's choice),
  what was counted, what the receiver confirmed, what it refused and why, and at most one
  report awaiting an answer. Two stored values, so that recording a count can never
  overwrite the state of a send. Every use re-reads storage; two tabs share it.
- **One report shape** can leave the device: `{ v, app, period, ticket, counts }`, counts
  being what has not yet been confirmed. `checkShape` runs before anything is sent, so a
  report the receiver would refuse for good never leaves.
- **Two transports** (`src/tally/transport.ts`) behind one port: the console (nothing
  leaves; this is what croft-pwa uses) and HTTP per the contract. A reply is a verdict only
  when it is the receiver's own JSON, so a café network's sign-in page neither marks a report
  sent nor destroys it.
- **When**: on page load and on return to view, never as the page is put away; today's
  report at most every five minutes after a confirmed send; older days at once. One tab
  sends at a time (a browser-wide lock). Nothing is sent unless the report was stored first.
- **Sharing** (`createSharing`, `src/tally/sharing.ts`): counting is always on and always
  shown. Whether reports are sent is decided by, in order: the visitor's own choice, stored
  as `on` or `off`; the browser's Global Privacy Control signal, which means off; the app's
  default, which is **on**. The page says which of the three is in force. What is counted
  while sharing is off is never sent, and sharing going off for any reason withdraws
  whatever was waiting. A choice that cannot be stored holds for the page and says so.
- **Clear** (`tally.clear()`): removes everything the library stored for the app except the
  sharing choice.
- **The panel** (`renderPanel`, with `croft-pwa/tally/panel.css`): the whole disclosure as
  one element an app mounts. croft-pwa's Metrics page is that element; Settings has a "Usage
  data" entry that says the same sentence and links to it. With no choice made and no
  privacy signal the sentence is "Sharing is on. This is the default; you can turn it off."
  The panel says a count or a report was "sent" only where a receiver got it: an app passes
  `delivers` (from `destinationFor(…).delivers`, false when there is no receiver), and the
  panel then says "logged" (`page_home  logged 1`; "Last report: 2026-12-21, logged to the
  console at …"). Left out, `delivers` is true. The stored record and the report are the
  same either way; only the words differ.
- **What the panel promises** is about the report and the usage receiver, never about the
  host that serves the pages or about a web request in general (owner, 2026-12-22). Two of
  its sentences were reworded for it, because an app may now count the type of device and
  the kind of browser. Under "The next report" it says a report holds "No ordering, no
  times, and nothing that names you" (it said "nothing about you or this device"). The
  note under the send button says a request also carries the connection's address, the
  browser's own description of itself and its language, and the site it came from; that
  none of these is in the report; that the usage receiver never reads or stores the
  description or the language; and that it checks the site against the app's own and uses
  the address to limit reports, storing neither. Both sentences are the same for every
  app, and true whether or not the app declares the new kinds.
- **Timings** (`tally.time`, `tally.timer`, `commonTimings`): a duration is counted in one of
  seven fixed ranges, never as the number itself. An app turns on the three common ones
  (load, first contentful paint, largest contentful paint) by declaring them.
- **Region**: for an app that declares it, the first count of a UTC day also counts one of
  six broad regions, read from the browser's time zone through a closed table (`regionOf`).
  Nothing comes from the connection. croft-pwa declared it (`active_day`) until 2026-12-22
  and now declares a place instead.
- **Place, and what the browser is** (contract version 3): five more kinds an app may
  declare, counted on the same trigger and under the same single day stamp as the region.
  `place` is one of seventeen parts of the world, from the whole time zone name
  (`placeOf`, a table generated by `tools/tally-places/`). `browser`, `engine`, `system`
  and `device` are one word each with no version, worked out on the device from
  `navigator.userAgent` and `navigator.maxTouchPoints` (`agentOf`). `createTally` takes
  `timeZone` and `agent` so a test needs no browser; an app passes neither. The library
  reads the time zone or the string only for an app that declares a kind that needs it,
  and an app that declares none of the six keeps no day stamp. **croft-pwa declares these
  five and no region** (2026-12-22; see "What runs here today").
- **Moves** (`tally.arrive`, `watchPage`): for a pair of pages the app declares, going from
  one to the other is counted. The previous page is remembered in the tab's own storage,
  shown on the panel, and never sent. Only a link followed from one of the app's own pages
  counts; a reload and a back or forward step do not (contract § 2).
- **Local only**: the last 50 events with their order and times, shown on the Metrics page.
  There is no device or session identifier anywhere. An app that declares the kinds of
  contract version 3 does send what kind of device, system, browser and engine it was used
  on, as one word each from a short list, once per day of use. With few devices in a day,
  those counts together can describe one device (contract § 2, known limits).

## What runs here today

The published site sends to the receiver at `tally.croft.ing` (croft-stack, crate
`croft-tally`; since 2026-12-03) when sharing is on. Sharing is on by default, with no
first-visit prompt: the disclosure and the off switch are on the Metrics page, reached
from Settings (owner decision, roadmap R11). A visitor who used the earlier switch keeps
that choice (`src/tally-carry-choice.ts`); what was counted before the default changed
stays on the device. The Metrics page shows the registry, this device's counts by day and
what became of each, the exact next report, and names the host a report goes to. The gate's
build and every PR preview have no receiver set: they use the console transport, a report is
written to the console with the `[tally]` tag, nothing leaves the device, and the Metrics
page says "logged" where the published site says "sent".

**What this site counts** (`src/tally-registry.ts`, 72 names on the wire): its thirteen
pages, the theme switch, three timings in seven ranges each, two moves, and, since
2026-12-22, five once-a-day counts: `active_place` (one of seventeen parts of the world,
from the time zone setting), `active_browser`, `active_engine`, `active_system` and
`active_device` (one word each, no version). The first use of a UTC day adds one to one
name of each, so a day's first report carries five such names (in the gate's browser:
`active_place__southern_europe`, `active_browser__chrome`, `active_engine__chromium`,
`active_system__windows`, `active_device__desktop`). The six-region count (`active_day`) is
no longer made. A device that still holds an unsent `active_day__…` count from before
shows it and sends it as before, and the receiver's copy of this registry keeps that name
for 35 days so it is not dropped (a deliberate difference between the two copies; plan
`plans/2026-12-21-plan-tally-places-and-agents.md`). A device already counted on the day
of the change counts none of the five until the next day.

The Metrics page carries two sentences in the owner's words, which the library exports
(`RECEIVER_SCOPE` and `ONCE_A_DAY_NOTE`) so that every app says them word for word. In the
introduction, above the panel: "This page is about what the usage receiver gets and keeps.
The host that serves these pages is separate, and sees what any web host sees." Directly
under the panel's list of counters, where the five once-a-day counters are the last lines:
"Each of these is worked out on this device and reaches the usage receiver as a single
word. The receiver never reads or stores the time zone or the browser's full description."
The panel puts the second one there when the app passes it as `countersNote`; an app that
does so lists its once-a-day counters last.

Where a build sends is fixed when it is built, by the `TALLY_ENDPOINT` environment variable
(the library's `readTallyEndpoint` reads and checks it and its `destinationFor` acts on it,
so every app that installs `croft-pwa/tally` treats the setting the same way).
Unset, which is the gate's build and every PR preview, means the console. The Pages deploy
job in `.github/workflows/ci.yml` sets it. Set, it must
be an `https://…/v1/report` address (plain `http` only for `localhost` or `127.0.0.1`), or
the build fails. A build with it set posts to that address, adds that one origin to
`connect-src`, and the Metrics page's send button names the host.

## Trying it against a real receiver on your own machine

```bash
node tools/tally-local.mjs /path/to/tally
```

`/path/to/tally` is the receiver binary (croft-stack, `relay/source`:
`cargo build -p croft-tally`, then `target/debug/tally`). The script starts the receiver on
`127.0.0.1:8787` with a throwaway database, builds the site pointed at it, and serves it on
`http://localhost:4173`. Open the Metrics page, turn sharing on, visit a few pages, and read
the totals with the `tally show` line the script prints. It leaves `dist/` as the pointed
build; `npm run build` puts the default back.

## Known limits

- Two tabs opened in the same instant on a new day can each count the region (and any
  other once-a-day kind). Clearing and using the site again the same day counts it again.
- On the day an app starts declaring a new once-a-day kind, a device already counted that
  day counts nothing for it until the next day. The limits of the kinds themselves are in
  the contract, § 2.
- A move by back or forward, and a link opened in a new tab, are not counted.
- The gate runs Chrome only. Largest contentful paint is proved against a fake browser, not
  a real one: a real page would have to be hidden or wait ten seconds.
- A page restored from the back/forward cache now counts as a page view. Before 2026-12-04
  it was not counted at all.

- Two tabs recording in the same instant can lose one count (never double one).
- Clear, in the same instant as another tab is recording, can bring the cleared counts back
  with no record of what was sent; they are then sent a second time. Closing it needs a
  stored generation number. Pinned by a test (`tally-core.test.ts`, "ACCEPTED RACE").
- A tab left open from before sharing became the default keeps the old code until it is
  reloaded: it says sharing is off and records locally.
- A reply lost just before the receiver restarts is added twice on retry: the receiver keeps
  tickets in memory only (contract § 6).
- The HTTP transport is proved in the gate against a fake receiver built on the contract's
  own cases. The gate also makes one build with `TALLY_ENDPOINT` set
  (`npm run build:receiver`, to `dist-receiver/`) and serves it at the root of an origin
  with the default build under `/pr-preview/pr-1/`, as a preview sits inside the published
  site (`tests/e2e/two-builds.spec.ts`). That suite alone runs a build shaped like the
  published one; its receiver is a stand-in that accepts everything, and the address it
  is built with is not the real one. The real address is still checked by hand after a
  deploy.
- A build with no receiver (every PR preview and local build) keeps what it stores under
  `tally:croft-pwa:no-receiver:…`, apart from the published site's `tally:croft-pwa:…`,
  and a visit that arrives from under `pr-preview/` is not counted as a move on the
  published site. A tab that goes from the published site to a preview and back keeps the
  published site's remembered page from before; the next link inside the site is judged
  against it.
- The receiver knows this app's counters from a copy of `src/tally-registry.ts` in
  croft-stack (`tally/deploy/registries/croft-pwa.json`). A counter added here is dropped by
  the receiver until that copy is updated and deployed, so update it first.
