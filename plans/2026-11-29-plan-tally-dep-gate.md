# Tally "1.2b": the dependency gate recognises our own code in an npm lockfile; `license` field

**Status:** Built 2026-11-29 on `claude/tally-dep-gate`; PR open. Proved by unit tests and by
the real script locally; **not yet observed in the live gate** (needs the merge, then a probe). Parent: `discovery/alpha/plans/2026-11-29-plan-usage-measurement-roadmap.md` § M1
(M0 finding D4). Carved out of `plans/2026-11-29-plan-tally-core.md`.

## Problem Statement

arecipe and fun will install `croft-pwa/tally` the way the workspace shares code: a
dependency pinned to a commit of this repo (`github:CroftCommunity/croft-pwa#<sha>`,
SHARED-CODE.md). M0 measured what happens when a repo does that as a production dependency:
the workspace's `security / deps` check **blocks**, reporting `UNKNOWN croft-pwa 0.1.0`.

Why: the licence half of the gate asks a public index (deps.dev) for each package's licence.
croft-pwa is not published to the npm registry, so the index has no record and the scanner
says `UNKNOWN`. The gate already knows that `UNKNOWN` on our own code is ignorance, not an
unlicensed dependency — but only for Rust: `dep_gate.py` reads a `Cargo.lock` entry's
`source` and treats a workspace member or a git pin to `CroftCommunity` as first-party
(lines 421–431 at `6950351`). For `package-lock.json` it never looks.

forage already pins this repo and passes only because it does so as a *dev* dependency, which
the gate notes rather than blocks.

Separately, `package.json` has no `license` field although the repo is AGPL-3.0.

## Approach

1. In `dep_gate.py`, read the `resolved` address of the package's entry in
   `package-lock.json` and pass it to the existing `is_first_party`. A git address under
   `/CroftCommunity/` is ours; a registry address is not; an entry that cannot be found is
   not.
2. Add `"license": "AGPL-3.0-or-later"` to `package.json` (owner's choice, 2026-11-29).

## Reasoning

**Same rule, second lockfile format.** The decision "UNKNOWN is resolved by provenance, never
blanket-ignored" (SUPPLY-CHAIN.md rule 7) is unchanged, and `is_first_party` keeps its
segment match, so `github.com/someone-else/CroftCommunity` still does not pass. Only the
lookup is new.

**Fail closed where Cargo fails open.** In `Cargo.lock` a missing `source` *means* a
workspace member, so `None` is first-party. In `package-lock.json` an entry with no
`resolved` is either the root project, a workspace link (`"link": true`), or a bundled
dependency — and a package that is not in the lockfile at all also has none. Only the first
two are ours. So the npm lookup returns the address when there is one, `None` only for the
root or a link, and a marker that can never match the org otherwise.

**The `license` field does not fix the block and is added anyway.** The scanner asks the
index by name and version; it does not read the pinned repository's `package.json`. The field
is there because the repo's licence should be stated where tools and people look for it.

**Blast radius.** `security-reusable.yml` checks out this script from croft-pwa `main` for
all eighteen repos, so the change is live workspace-wide when it merges, and a PR's own copy
is **not** what the PR's `security / deps` check runs. Consequences: the PR's green check
proves nothing about the change; the proof is (a) the unit tests, which the reusable workflow
runs at the top of every gate job in every repo once merged, (b) a local run of the real
script with the pinned scanner version's local counterpart against two real lockfiles, one
that must block and one that must pass, and (c) after merge, a probe PR in a consumer repo
showing the live gate pass a production git pin. (c) is the only one that is "through the
mechanism that actually runs it"; the phase is not called observed until it has happened.

**Alternatives rejected.** *Allow `UNKNOWN`* — silences every future unknown (rule 7 says
why not). *An allowlist of our package names* — a name is not provenance; anyone can publish
`croft-pwa` to a registry. *Publish croft-pwa to npm* — a different distribution decision,
not needed for this.

**Decided by agent:** nested copies (`node_modules/a/node_modules/croft-pwa`) are matched by
the last path segment and the exact version; if several entries match, all must be
first-party.

## Verified Assumptions

- `dep_gate.py` lines 421–431: first-party lookup is under `if source.endswith("Cargo.lock")`
  only. Read 2026-11-29 at `6950351`.
- A git-pinned npm dependency's lock entry: forage `package-lock.json` line 1451,
  `"resolved": "git+ssh://git@github.com/CroftCommunity/croft-pwa.git#6005f12…"`. `npm ci`
  in CI fetched such a pin (M0 D4).
- `security-reusable.yml` lines 267–270 check out `CroftCommunity/croft-pwa` at `main` for
  the script; line 286 runs `python3 -m unittest test_dep_gate`.
- `AGPL-3.0-or-later` is on `LICENCE_ALLOWLIST`.
- Local scanner: osv-scanner 2.3.5 (`/opt/homebrew/bin`). The version CI pins is read at
  execution and recorded; a difference is stated, not assumed away.

## Documentation Impact

- `CroftC/.claude/SUPPLY-CHAIN.md` § rule 7 "Provenance" names only `Cargo.lock`. One
  sentence added in a meta-repo PR, after this lands.
- `CHANGELOG.md` — a `site`/CI entry. This PR.
- `docs/CI.md` — searched for `first-party`, `UNKNOWN`: no mention; no change.

## Delivery shape

One PR to croft-pwa (claim for "landing on main": this is the CI reference). Gate
`npm run test` plus `python3 -m unittest test_dep_gate` in `.github/scripts`. Then a probe PR
in arecipe (opened, read, closed, never merged) for the live proof, and a meta-repo PR for
the rule text. Rollback: revert the merge commit; the gate returns to blocking npm git pins.

## Concurrency Map

All phases sequential: one script, one test file.

## Phases

### Phase 1: the npm lookup
**Changes:** `npm_source_for(lockfile_text, name, version)` in `dep_gate.py`; the call site
gains the `package-lock.json` branch; `test_dep_gate.py` cases written first.
**Call chain:** `security-reusable.yml` → `dep_gate.py main()` → per package with licence
violations → `npm_source_for` → `is_first_party` → `unresolved_licences`.
**Wiring test:** a local run of `dep_gate.py --enforce` over two scratch repos with real
lockfiles: a production git pin to this repo (must exit 0 and not list croft-pwa) and the
same lockfile with the pin's address changed to another org (must block naming croft-pwa).
RED: the first blocks today.
**Write-set:** `.github/scripts/dep_gate.py`, `.github/scripts/test_dep_gate.py`,
`package.json` (+ `CHANGELOG.md`).
**Done when:** 1. a repo that depends on this one in production passes the live gate, and
the same pin to another org blocks. 2. unit tests; the two local runs; the probe PR.
**Validation:** broad for its size — it is enforcement code for eighteen repos.

### Phase 2: close-out
Mutation check by hand on the new function (committed first), probe PR, SUPPLY-CHAIN.md
sentence, parent plan log.

## Open Questions

None.

## Review Log

### Pass 1: Gap-analysis step — 2026-11-29
Reverse search: `is_first_party`, `cargo_source_for`, `Cargo.lock` in `.github/`, `docs/`,
`CroftC/.claude/`; `"node_modules/croft-pwa"` across sibling repos (forage only). Base
`origin/main` `6950351`.
**Found:** the PR's own check does not run the PR's script; `None` means first-party for
Cargo and must not for npm; SUPPLY-CHAIN.md names only Cargo.
**Changed:** proof plan (a)–(c), the fail-closed marker, the meta-repo PR.
**Confirmed:** the allowlist already holds the chosen identifier.

### Pass 3: Quality gates — 2026-11-29 (same session)
Enforcement code: two fixtures, one refused and one passed, through the real script locally
and through the live gate after merge. Independent review skipped: one function, existing
rule.

## Execution Log

### Phase 1 — built 2026-11-29

- **Red:** `ImportError: cannot import name 'npm_source_for'`; and the real script, unchanged,
  on a scratch repo whose only dependency is a production git pin to this repo:
  `BLOCK licence rung2=production UNKNOWN croft-pwa 0.1.0`.
- **Green:** 70 unit tests (54 before). The suite's own guard caught my first placement of
  the new class after the `__main__` guard, as it is there to do.
- **The two fixtures through the real script** (local osv-scanner 2.3.5,
  `dep_gate.py --enforce`): the pin to `CroftCommunity/croft-pwa` → exit 0, "0 blocking";
  the same lockfile with the address changed to `someone-else/croft-pwa` → exit 1,
  `BLOCK … UNKNOWN croft-pwa 0.1.0`.
- **No other verdict moved.** Old and new script run over four real repos: arecipe, fun and
  croft-pwa give byte-identical output; forage loses one advisory note (its dev-only pin of
  this repo, previously noted as `UNKNOWN`, is now recognised as ours).
- **Added beyond the plan:** `is_first_party_in(lockfile, read, …)`, so that "which lookup
  for which lockfile" is a function a test reaches. A hand mutation that unwired the npm
  branch had survived the unit tests while the lookup lived inline in `main()`.
- **Hand mutations** (on a scratch copy; the worktree was committed and never edited): 16,
  all killed after that change — fail-open on no match, bad JSON, non-dict packages; version
  ignored; one source of several accepted; missing address tolerated; installed copy read as
  root; root never ours; a marker containing a slash; each lookup unwired or crossed;
  suffix match in place of basename.
- Gate `npm run test`: exit 0 (520 unit, 123 e2e).

**Still owed after merge:** a probe PR in a consumer repo showing the live `security / deps`
check pass a production git pin (opened, read, closed, never merged); one sentence in
`CroftC/.claude/SUPPLY-CHAIN.md` rule 7; the parent plan's log.

## Next pass

After the owner merges this PR: the probe, the SUPPLY-CHAIN.md sentence and the parent log,
as listed at the end of the Execution Log.
