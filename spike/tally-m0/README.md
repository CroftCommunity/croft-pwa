# spike/tally-m0 — discovery probes for the tally roadmap (NOT production code)

Phase 0 (M0) of `discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md`.
Nothing here is imported by the site or the library, and nothing here is covered by the gate.

| File | Task | What it is | Disposition |
|---|---|---|---|
| `d2-cross-origin-send.mjs`, `d2-result.json` | D2 | Can a page POST a `text/plain` report to another origin and read the reply? Run in Chromium, WebKit, Firefox | keep-as-fixture: becomes the transport's e2e harness in M4 |
| `d7-timing-and-signal.mjs`, `d7-result.json` | D7, D5 | Which timing entries, privacy signal and time-zone names each engine exposes | keep-as-fixture |
| `d5-zone-regions.json` | D5 | Every zone Node 22 lists, mapped to a region | keep-as-fixture |
| `contract/CONTRACT.md`, `contract/fixtures.json`, `contract/registry.example.json` | D6 | The wire contract and its hand-written golden cases | promote: moves to its real home in M1 increment 1.1, where TDD applies |

Run a probe: `node <script> /abs/path/to/node_modules/playwright/index.mjs [url]` (Node 22).
