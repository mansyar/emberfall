## Summary

M0 delivers the online foundation for Emberfall: a four-package Bun workspace, a versioned
binary protocol, a room server with 4-player rooms and 20 Hz snapshots, a PixiJS client
with a lobby and 100 ms interpolated movement, a multi-stage container that serves the
built client, a two-client container E2E, and a CI pipeline that checks PRs, publishes
GHCR images on `main`, and triggers the Coolify deploy from GitHub Actions.

## Track

- **ID:** `20261202-m0-foundation`
- **Type:** `mvp`
- **Spec:** [`conductor/archive/20261202-m0-foundation/spec.md`](conductor/archive/20261202-m0-foundation/spec.md)
- **Plan:** [`conductor/archive/20261202-m0-foundation/plan.md`](conductor/archive/20261202-m0-foundation/plan.md)
- **Review:** [`conductor/archive/20261202-m0-foundation/review.md`](conductor/archive/20261202-m0-foundation/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Workspace and Protocol Codec | Four-package workspace, minimal client/server, tested binary codec | verified | `2140a28` | oxlint replaces the unreleased `bun lint` |
| 2: Rooms and Health | Rooms, 4-player cap, 20 Hz snapshots, `/health` | verified | `2fd818c` | Integration harness spawns the real Bun server |
| 3: Client Lobby, Playfield, and Sync | Lobby, PixiJS playfield, local movement, remote interpolation | verified | `e110adb` | PixiJS 8.23.0 added; 23 client math tests |
| 4: Container | Static client serving, multi-stage image, container smoke | verified | `b826667` | Non-root `bun` user; image 233 MB |
| 5: E2E and CI/CD | Playwright two-client E2E, coverage gate, PR CI, GHCR/Coolify | verified | `7fc383f` | E2E never blocks `verify` |
| 6: Docs and Milestone Verification | README, clean-clone proof, AC matrix | verified | `c7059b8` | Clean clone installs and verifies |
| R1: Review Fixes | Resolve F1-F6 from review round 1 | verified | `5011757` | Non-finite state hardening, payload cap, CI filter |

## Requirements

- [x] `FR-1` — Bun workspace, root scripts, `bun run verify` (test: `conductor/archive/20261202-m0-foundation/verification/integrated.md`)
- [x] `FR-2` — Versioned binary codec with malformed-frame rejection (test: `tests/unit/protocol.test.ts`)
- [x] `FR-3` — Four-character room codes, four-player cap, fifth rejected (test: `tests/integration/rooms.test.ts`)
- [x] `FR-4` — Create/join flow, roster broadcast, duplicate names allowed (test: `tests/e2e/smoke.spec.ts`)
- [x] `FR-5` — 20 Hz client state and server snapshots (test: `tests/integration/rooms.test.ts` cadence)
- [x] `FR-6` — 150 px/s movement, 100 ms interpolation with a 250 ms extrapolation cap (test: `tests/unit/client-*.test.ts`)
- [x] `FR-7` — `/health` JSON with rooms, players, uptime (test: `tests/integration/rooms.test.ts`)
- [x] `FR-8` — Multi-stage image serving the client; PR builds/runs it; `main` publishes GHCR tags (test: CI `docker` job)
- [x] `FR-9` — `main`-only Coolify webhook when secrets exist; PRs never deploy (test: `.github/workflows/ci.yml` guard)
- [x] `FR-10` — README with setup, scripts, room flow, deploy secrets (test: clean clone)
- [x] `NFR-1` — Strict TypeScript, `bun check -b` clean
- [x] `NFR-2` — `verify` under 60 s; PR CI under 5 minutes (observed ~1 min 20 s and 43 s post-fix)
- [x] `NFR-3` — No accounts, PII, or database in M0
- [x] `NFR-4` — `PROTOCOL_VERSION = 1`, unambiguous room alphabet
- [x] `NFR-5` — 1280×720 desktop playfield, keyboard and mouse
- [x] `NFR-6` — 96.53% line coverage on new `shared/` and `server/` code (80% gate)
- [x] `AC-1` — Client and server respond on 5173/3000
- [x] `AC-2` — Two browser contexts in the built container see each other move
- [x] `AC-3` — Codec round-trips and rejects malformed, oversized, and version-mismatched frames
- [x] `AC-4` — `bun run verify` exits 0
- [x] `AC-5` — `/health` returns 200 from the server and the container
- [x] `AC-6` — PR CI builds and runs the container without pushing
- [ ] `AC-7` — `main` publishes `sha-<short>` and `latest`; PRs publish nothing (merge-gated)
- [ ] `AC-8` — `main` deploy skips without secrets and calls the webhook with them (merge-gated)
- [x] `AC-9` — README commands work from a clean clone

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| static | `bun run check && bun run lint && bun fmt --check` | pass, 33 files | `conductor/archive/20261202-m0-foundation/verification/integrated.md` |
| unit | `bun run test` | pass, 105 tests | same |
| coverage | `bun run test:coverage` | 96.53% lines, 96.57% statements | same |
| integration | `bun run test:integration` | pass, 45 tests | same |
| smoke | `bun run smoke` | `/health` 200 | same |
| container | `docker build -t emberfall:test .`, `bun run smoke:container` | pass, `/health` 200, client served | same |
| e2e | `bun run test:e2e:smoke` | pass, 1 test 8.5 s | same |
| build | `bun run build` | pass, 765 modules, 12.36 kB server | same |
| CI | PR run 46828039719 | pass: static 9 s, unit 9 s, docker 43 s, deploy skipped | GitHub Actions |

## Review

- **Verdict:** `PASS`
- **Rounds:** 2
- **Fixed:** 6 findings (1 High, 3 Medium, 2 Low)
- **Accepted/deferred:** 0 (see `review.md`)

## Deviations and risks

- `oxlint` runs behind the `lint` script because Bun 1.4.5 does not ship `bun lint`, although
  the docs describe it. Remove `oxlint` when a stable Bun release includes it.
- The root `@emberfall/shared` devDependency stays for root-level test resolution; `client/`
  and `server/` declare explicit `workspace:*` edges.
- `check` and `fmt` scripts pass `--no-script` because Bun resolves a same-named package
  script before its built-in.
- `.prettierignore` excludes `conductor/`, `docs/`, and `.opencode/` prose so the format gate
  covers code only.
- The E2E runs against the built container, not the Vite dev server; server changes made by
  the wrapper kill the process tree on every exit path.
- One spec edge case, marking a silent client idle, is not implemented; the server keeps the
  last position and the room stays alive. Recorded as a follow-up, not a blocker for M0.
- AC-7 and AC-8 can only be observed on the `main` run after merge; the PR run proves the
  negative case (no publish, no deploy).

## Follow-ups

- Remove `oxlint` and the script shim once stable Bun ships `bun lint`.
- Implement the idle marker for clients that stop sending state (spec edge case).
- SQLite run records arrive with M1 gameplay, not M0.

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```

No migrations or persistent data. The container is stateless; reverting the merge restores
the previous image on the next `main` deploy.
