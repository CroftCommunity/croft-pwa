# Security posture

A Croft PWA is a static, backendless site served from a header-less host
(GitHub Pages). Security is therefore built into the artifact at build time and
verified by the gate, not configured on a server.

## Content Security Policy (build-time, in a `<meta>`)

`build.mjs` injects a `default-src 'none'` policy into every page, then opens
exactly what the app needs:

```
default-src 'none'; base-uri 'none'; form-action 'none';
img-src 'self' data:; font-src 'self'; style-src 'self';
manifest-src 'self'; connect-src 'self'; worker-src 'self';
script-src 'self' 'sha256-<pre-paint theme init>'
```

- **No `unsafe-inline`.** The one inline script (the pre-paint theme resolver) is
  admitted by its sha256, computed at build over the exact bytes injected — so
  the hash can never drift from the script.
- **`connect-src 'self'`** plus the atproto origins (the AppView, `plc.directory`,
  `bsky.social`, `*.host.bsky.network`) since the PDA module landed in Phase 3, plus
  the sign-in sheet's registered provider entryways, derived at build time from
  `src/signin/providers.json` so the allowlist and the sheet cannot disagree
  (`docs/ATPROTO.md` § CSP).
- **`frame-ancestors` is intentionally absent** from the meta CSP — browsers
  ignore it there (it must be an HTTP header). The static host applies it. This
  is noted so a reviewer does not read the omission as a gap.

**The usage-count receiver (2026-11-30).** A build made with `TALLY_ENDPOINT` set adds that
receiver's one origin to `connect-src` on every page (`docs/TELEMETRY.md`). The Pages deploy
build sets it to `https://tally.croft.ing/v1/report` (2026-12-03), so the published policy
carries `https://tally.croft.ing`.

**The one per-page exception (2026-09-08).** `rings.html` alone carries `connect-src …
https:` — it reads follow records from arbitrary PDS hosts (any `did:plc` or `did:web`
account's server), signed out, holding no session or secret, so no static allowlist can
name its hosts. The policy is composed per page by `cspFor(page)` in `build.mjs`; the
`rings.html` entry sets `connectSrc: 'https:'` and no other entry sets anything, so every
other page's policy is byte-identical to the block above. `default-src 'none'` still
governs the page's other directives — `script-src`, `style-src`, `img-src` are untouched —
so the widening admits fetches, not code. `tests/e2e/csp.spec.ts` asserts it in both
directions: the token is present on `rings.html` and absent on every other page.

## Subresource Integrity

The stylesheet and every module script carry a `sha384` `integrity` attribute
(with `crossorigin="anonymous"`), computed at build over the emitted bytes. A
tampered or mis-served asset fails the integrity check and does not execute.
Combined with content-hashed filenames, a stale or swapped bundle is
structurally rejected rather than silently run.

## Verified by the gate

`tests/e2e/csp.spec.ts` loads every document, asserts **zero**
`securitypolicyviolation` events, and asserts no `<script src>` is cross-origin.
A change that introduces an inline handler, an `unsafe-inline`, or a third-party
script fails the gate.

## Service worker

The worker never calls `respondWith` for cross-origin requests (`src/sw-nav.ts`),
so third-party traffic (and, later, PDS/CDN calls) behaves identically with and
without the worker, and test route fixtures are not shadowed. It is
version-stamped and uses `skipWaiting` + `clients.claim` so a shipped fix is
never stranded behind a stale worker.

## What is deferred

Multi-origin signed delivery and a signed status/canary (skylite/arecipe's
Phase-3 trust roadmap) are noted as patterns, not required of every Croft PWA.
The atproto client-side sealed-box encryption and the reject-private-key guard
arrive with the PDA module.
