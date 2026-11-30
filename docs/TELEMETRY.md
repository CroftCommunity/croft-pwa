# Telemetry posture

Croft telemetry is **counter-based and privacy-preserving**: accountability to a
trusted human and honest product signal, never surveillance. croft-pwa is the
testbed where the design (from arecipe's `measure-proof` proof-of-concept) is
trialled before it lands in other Croft apps. The live surface is the
**Metrics** page; the mechanics live in `src/tally/`.

The report an app may send, and what the receiver does with it, is
[`TALLY-CONTRACT.md`](TALLY-CONTRACT.md) (version 2, accepted 2026-11-29). The client is the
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
- **Sharing** (`src/tally-consent.ts` here): counting is always on and always shown. What is
  counted while sharing is off is never sent, and turning sharing off withdraws whatever was
  waiting. Default off in croft-pwa today; the default, the privacy signal and a clear
  control become the library's in the next increment.
- **Local only**: the last 50 events with their order and times, shown on the Metrics page.
  There is no device or session identifier anywhere.

## What runs here today

No receiver is configured for the deployed site. It uses the console transport: a report is
written to the console with the `[tally]` tag and nothing leaves the device. The Metrics page
shows the registry, this device's counts by day and what became of each, and the exact next
report.

Where a build sends is fixed when it is built, by the `TALLY_ENDPOINT` environment variable
(`tools/tally-endpoint.mjs` reads and checks it; `src/tally-destination.ts` acts on it).
Unset, which is every CI, Pages and PR-preview build today, means the console. Set, it must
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

- Two tabs recording in the same instant can lose one count (never double one).
- A reply lost just before the receiver restarts is added twice on retry: the receiver keeps
  tickets in memory only (contract § 6).
- The HTTP transport is proved in the gate against a fake receiver built on the contract's
  own cases. In a browser against the real receiver it has been run by hand on one machine
  (2026-11-30, Chromium, `tools/tally-local.mjs`); no gated test builds with
  `TALLY_ENDPOINT` set yet.

## Verified by the gate

- Unit, through the package export: the 88 hand-written contract cases; the ledger's
  operations; both transports against the fixture-driven fake receiver; `createTally` for
  the difference-only rule, two tabs, a lost reply, a receiver that is down, UTC midnight,
  sharing off, storage that refuses writes; 50 seeded interleavings of two tabs over a lossy
  network ending with the receiver holding exactly what was counted.
- e2e: on the built Metrics page a second report carries only what was counted since the
  first; sharing is opt-in and persists; turning it off withdraws what was waiting; the
  trial's old keys are removed; **no request leaves the origin**.

## Difference from arecipe's proof

arecipe's `measure-proof` uses a YAML registry with a generator and ships the
re-linkage attack analysis, synthetic corpus, flow reconstruction, and infra
math that validated the design. croft-pwa extracts the **product core** only,
with the registry as typed data (no codegen) for a smaller, less brittle surface. Where the
proof kept one running total and re-sent it, the library keeps a ledger and sends differences.
