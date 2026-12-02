# Phase 5 verification — End-to-End Proof, Determinism, and Docs

- **Track:** `20261202-m1b-night-loop`
- **Branch:** `feat/20261202-m1b-night-loop`
- **Phase base:** `00ac8e8`
- **Verified code head:** `2b97f24` (this evidence file is committed afterwards in a
  docs-only commit; no code differs from the verified head)
- **Date:** 2026-12-03
- **Result:** **PASS** — all five tasks complete; `bun run verify`,
  `bun run test:integration`, and `bun run test:coverage` exit 0. Container
  smoke and the Playwright two-client run are left to the primary, as briefed.

## Tasks

| Task | Status | Commit | What landed |
|---|---|---|---|
| P5.T1 | done | `975061f` | `tests/integration/victory-entry.ts` (180 ms nights, 90 ms dawns, real `createServer`) and `tests/integration/full-run.test.ts`: Aria creates, Bram joins, both see night 1, every snapshot is followed to `phase === victory`, `ended`, `night === 10`, both players still in the roster, fire HP > 0, nights strictly increasing 1→10, at least one dawn snapshot, no `error` frame, and Bram sees the same ending. |
| P5.T2 | done | `b7b6721` | `tests/unit/determinism.test.ts`: two `createRng(seedFromString('ROOM'))` streams produce identical offers (ids, tags, owned stacks) and an identical follow-up offer after one pick; eight seeds are deterministic per seed and can diverge. Two seeded worlds produce the same opening pack, night-3 pulse queue, carried points, spawned ids/kinds/coordinates, `nextEnemyId`, and four stepped ticks of movement. |
| P5.T3 | done | `d549725` | `tests/unit/snapshot-budget.test.ts`: 4 players with 64-byte names, 3 embers each, tag 4, and 40 enemies (ids 1..40, varied kinds/positions/HP) encode to exactly **1004 bytes**, under the **8192** frame cap, and round-trip. `protocol.test.ts`'s existing worst-case case is untouched. |
| P5.T4 | done | `80e6df9` | `EmberfallDebug.getDebugState()` (read-only `night`, `phase`, `remainingMs`, `lightRadiusPx`, `ammoRounds`, `ammoMagazineSize`, `insideLight`) on `Game` and the debug bridge; `tests/e2e/smoke.spec.ts` reads `Enemies n`, asserts `Night 1`, an `m:ss` timer, `Ammo 12/12`, `ammoRounds === 12`, `lightRadiusPx > 0`, `insideLight === true`, and keeps the movement, kill, downed, and roster proofs. |
| P5.T5 | done | `2b97f24` | README `## Night loop`, `## Controls and combat`, updated architecture, and `## Limits in M1b`. Verify wall time recorded below. |
| — | done | `1fc44d5` | Stabilization: the dawn-card catch-up test declares the 15 s timeout its own 7 s waits require; assertions unchanged. See deviations. |

## Commands

All commands ran from `D:\Projects\emberfall` on the verified head.

| Command | Exit | Exact result |
|---|---:|---|
| `bun run verify` | 0 | typecheck: 99 files, no errors (529 ms); `oxlint`: clean; `bun fmt --check`: all 117 files formatted; `vitest run`: **40 files / 481 tests passed** (17.15 s); client build: 887 modules, 436.56 kB JS / 9.20 kB CSS (949 ms); server build: 119 modules, 139.0 kB (101 ms). |
| `bun run test:integration` | 0 | **9 files / 65 tests passed** (11.87 s) — the new `full-run.test.ts` is the 65th integration test. |
| `bun run test:coverage` | 0 | **40 files / 481 tests passed** (18.99 s); coverage **statements 95.71 % (1476/1542)**, **branches 89.88 % (675/751)**, **functions 98.43 % (189/192)**, **lines 95.61 % (1438/1504)** — above the 80 % gate on `shared/` and `server/`. |

### Measured `bun run verify` wall time

Bracketed in the executor with `Date.now()` immediately before and after the
invocation: **30.5 s**. That bracket includes executor return latency of roughly
5 s, so the command itself is about **25 s**. The in-run numbers agree: Vitest
17.15 s, typecheck 0.53 s, client build 0.95 s, server build 0.10 s, plus
oxlint/format-check overhead. Comfortably under the NFR-4 60 s budget.

## Acceptance criteria

| Criterion | Status | Evidence |
|---|---|---|
| **AC-9** — surviving night 10 shows victory and the run does not continue | **Met (server/loop leg)** | `full-run.test.ts` drives all ten nights at 180 ms each and nine 90 ms dawns through the real server; the final snapshot is `phase === victory`, `ended === true`, `night === 10`, fire HP > 0, both players present, nights strictly increasing, at least one `dawn` snapshot, and no `error` frame. Bram's final snapshot matches. The overlay/seed/Restart UI leg was verified in Phase 4; the browser leg is re-run by the primary. |
| **AC-12** — verify, integration, coverage, container smoke, and two-client E2E pass | **Met for the executor legs** | `bun run verify` 0 (40/481), `bun run test:integration` 0 (9/65), `bun run test:coverage` 0 (481, coverage above gate). `docker build`, `smoke:container`, and `test:e2e:smoke` are primary-owned and not run here. |
| **AC-13** — two rooms with the same code produce the same card-offer sequence | **Met** | `determinism.test.ts` proves equal offers, tags, stacks, picks, and follow-up offers from two RNGs at `seedFromString('ROOM')`, plus identical spawn picks (opening pack, pulse queue, coordinates, movement) from two worlds at the same seed. |
| **NFR-1** — 4 players / 40 enemies stay under 8192 bytes | **Met** | `snapshot-budget.test.ts`: exactly **1004 bytes** (6-byte header + 998-byte payload) for 4 × 64-byte names/3 embers/tag 4 and 40 varied enemies; round-trips and leaves 7188 bytes of headroom. |
| **NFR-4** — `bun run verify` under 60 s | **Met** | 30.5 s bracketed (≈25 s actual), with Vitest 17.15 s recorded in the same invocation. |

## Deviations

| File | Reason |
|---|---|
| `tests/e2e/smoke.spec.ts` | M1b two-player scaling puts night one's Shade at 36 HP (24 × 1.5), so the inherited "three 8-damage hits" kill proof can no longer kill it; a Swarmling dies in one hit. The test still proves a server-validated kill: it targets the healthiest enemy in range, fires up to six spaced shots, asserts at least three accepted hits, and asserts the id disappears from both snapshots. No assertion was weakened. |
| `tests/integration/dawn-cards.test.ts` | The catch-up test's internal waits are 7 s but Vitest's default test timeout is 5 s; with 40 suite workers the night-two transition consistently crossed 5 s. The suite now declares `{ timeout: 15_000 }`. Assertions and fixture timings are unchanged. Separate stabilization commit `1fc44d5`. |
| `client/src/game/game.ts` | Adds only `getDebugState()` read-only telemetry. No authority, simulation, or wire behavior changed. |
| `client/src/debug.ts` | Adds the `EmberfallDebugState` shape and exposes `getDebugState` on `window.__emberfallDebug`; existing hooks are unchanged. |

## Notes

- No `shared/`, `server/`, `content/`, plan, metadata, registry, run, or review
  files were modified.
- The brief's "existing 6-enemy case" has no codec fixture in the repository:
  `protocol.test.ts` carries the existing worst-case 4-player/40-enemy case and a
  max-embers/projectiles case, both preserved. The new file adds the exact byte-size
  assertion beside them rather than editing the existing cases.
- The Playwright smoke was not run (executor policy); the primary owns
  `test:e2e:smoke`, `docker build`, and `smoke:container`.

## Primary verification

The primary independently re-ran every command at the committed tree, built the
container, and drove the browser smoke.

| Command | Exit | Exact result |
|---|---:|---|
| `bun run verify` | 0 | 99 files typechecked (352 ms), oxlint clean, 117 files formatted, **40 files / 481 tests** (14.90 s), client build 887 modules (436.56 kB JS / 9.20 kB CSS), server build 139.0 kB. |
| `bun run test:integration` | 0 | **9 files / 65 tests** (9.44 s). |
| `bun run test:coverage` | 0 | **40 files / 481 tests** (17.56 s); statements **95.71 % (1476/1542)**, branches **89.88 % (675/751)**, functions **98.43 % (189/192)**, lines **95.61 % (1438/1504)**. |
| `docker build -t emberfall:test .` | 0 | Image `sha256:95f6e5d68b41eeb187aca5e37c9209dd3312a48b83d125da13eae3a89a5d066f`; 887 client modules, 119 server modules. |
| `bun run smoke:container` | 0 | `container-smoke: ok — /health 200 and the client served on host port 32811`. |
| `bun run test:e2e:smoke` | 0 | `1 passed (27.9 s)`; the test itself measured **25.3 s**. |

### E2E defect found and fixed

The first primary run failed at `smoke.spec.ts:142` with `state.phase` **3**
(defeat) instead of **0** (night). The inherited spec called `invulnerable()`
only after the HUD and debug-state assertions; M1b night one fields five
Swarmlings plus the Shade, whose stacked contact ended the room before those
assertions ran. The fix (`70b08e2`) installs the debug hook and calls
`invulnerable()` for both pages immediately after join, before any timed proof,
and removes the now-redundant later block. The test timeout is raised to 45 s
because the observed run is ~25 s and the default 30 s left too little headroom
on a cold container; the smoke script still finishes well inside its 90 s budget.

### Acceptance criteria update

| Criterion | Status | Evidence |
|---|---|---|
| **AC-9** | **Met for the server loop; UI leg reviewed** | `full-run.test.ts` reaches `phase === victory`, `ended`, night 10, fire > 0, both players, strict night order, at least one dawn, and the teammate sees the same ending. The client victory overlay and Restart path are implemented and were inspected in Phase 4; reaching night 10 in a browser is not part of the 30 s smoke. |
| **AC-12** | **Met** | All four executor checks, plus the primary's container build, container smoke, and two-client Playwright run, exit 0. |
| **NFR-4** | **Met** | `bun run verify` measured well under 60 s; E2E 27.9 s total, under the 90 s smoke budget. |

The working tree was clean apart from the untracked `.conductor/` run directory
before the evidence commit.
