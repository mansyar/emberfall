# Phase 6 — Docs and Milestone Verification

**Status:** verified
**Branch:** feat/20261202-m0-foundation
**Head:** c7059b8

## Scope

README plus the final acceptance evidence for M0.

## README (FR-10)

`README.md` documents the requirements, quick start, every script, the room flow, the
architecture, the container, the two-client E2E, the deploy secrets, and the M0 limits.
`bun fmt --check` reports 50 files formatted with the README in place.

## Clean clone (AC-9)

Cloned `https://github.com/mansyar/emberfall.git` at `c7059b8` into a fresh temp
directory and ran the README commands:

- `bun install --frozen-lockfile`: 71 packages, 3.80 s.
- `bun run verify`: 33 files typechecked, oxlint clean, 50 files formatted, 102 tests in
  6 files, client and 12.1 KB server builds.
- `bun run dev`: client `:5173` returned 200 with `Emberfall`; server `/health` returned
  200 with `{"status":"ok","rooms":0,"players":0,"uptimeSeconds":9}`.

## Two clients and container

- Local two-tab room test (Phase 3): room `MFMR`, 2/4 roster, remote movement visible,
  no console errors.
- Container E2E: `bun run test:e2e:smoke` passes in 7.3 s; the wrapper builds the image,
  starts it, and runs two isolated contexts that create and join a room.
- Container: runtime uid 1000, image 233 MB, `/health` and the client served on the
  published port.

## CI

PR #1, run 46824753078
(<https://github.com/mansyar/emberfall/actions/runs/46824753078>):

- `static` pass, 16 s
- `unit` pass, 15 s (102 tests, coverage gate)
- `docker` pass, 1 m 17 s (build, `/health`, two-client E2E)
- `deploy` skipped (PR)

## Acceptance criteria

| AC   | Evidence                                                                 | Status                 |
| ---- | ------------------------------------------------------------------------ | ---------------------- |
| AC-1 | dev client 200 and server 200 (Phase 1 and clean clone)                  | pass                   |
| AC-2 | container E2E two contexts move; cross-city needs the deployed URL       | pass locally           |
| AC-3 | 26 codec tests                                                           | pass                   |
| AC-4 | `bun run verify` exit 0                                                  | pass                   |
| AC-5 | `/health` from server, container, smoke, and CI                          | pass                   |
| AC-6 | PR run 46824753078 `docker` job                                          | pass                   |
| AC-7 | PR publishes nothing (run above); `main` push step is merge-gated        | pending merge run      |
| AC-8 | PR has no deploy job; skip-without-secrets path is `main`-only           | pending merge run      |
| AC-9 | clean clone install, verify, and dev                                     | pass                   |

AC-7 and AC-8 describe `main`-only behavior, so they can only execute after the merge.
The workflow logic is reviewed in Phase 5, and the PR run proves the guards hold on PRs.
They are the two checks the merge run will complete, not open code work.

## Final verify

`bun run verify` exits 0 at the documentation head. The integrated report reruns the full
strategy, including coverage, the container smoke, and E2E.
