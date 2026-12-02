# Phase R1 — Review Fixes

| Field | Value |
|---|---|
| Track | `20261202-m1-combat-core` |
| Phase | Phase R1 — Review Fixes |
| Date | 2026-12-02 |
| Branch | `feat/20261202-m1-combat-core` |
| Base | `75e7048` |
| Code head | `fc06f99` (after the primary's container E2E) |
| Result | Verified: verify, integration, coverage, container smoke, and the rewritten two-client E2E all pass |
| Tasks | R1.T1–R1.T8 complete |

## Commands

| Command | Exit | Result |
|---|---:|---|
| `bun run verify` | 0 | 66 files typechecked; oxlint clean; 83 files formatted; 23 test files / 302 tests; client 875 modules; server 111 modules / 116.42 KB |
| `bun run test:integration` | 0 | 6 files / 60 tests passed in 10.32 s |
| `bun run test:coverage` | 0 | 23 files / 302 tests; 97.73% statements, 93.24% branches, 98.23% functions, 97.69% lines |
| `docker info` | — | **Blocked**: the executor returned `permission.rejected`; Docker never ran |
| `bun run test:e2e:smoke` | — | **Blocked**: needs the `emberfall:test` image and Docker, which is denied here |
| `bun run test:e2e` | — | **Blocked**: serving the built client needs a background server, and background shell was denied |

### `bun run verify` breakdown

```
bun check -b            ✓ No type errors in 66 files across 1 project [211.58ms]
bun lint (oxlint)       ✓ no findings
bun fmt --check         ✓ All 83 files are formatted
vitest run              ✓ 23 files / 302 tests (6.58 s)
vite build (client)     ✓ 875 modules, built in 420 ms
bun build (server)      ✓ 111 modules, 116.42 KB
```

## Findings

| Finding | Resolution | Commit |
|---|---|---|
| **F1** (High) `Math.random` seeded the simulation | `shared/src/rng.ts` adds Mulberry32 `createRng` and FNV-1a `seedFromString`. `createWorld(random)` now requires a source (no default); `server.ts worldFor` seeds from `room.code`. Every test passes an explicit RNG. | `9c9bbdb` |
| **F2** E2E movement proved only that pixels changed | `tests/e2e/smoke.spec.ts` reads `__emberfallDebug.players()` on both pages, records Aria's x, holds `d` for 400 ms, and polls until Bram's sampled Aria and Aria's local x both advance at least 30 px. Screenshots are gone. | `a51dc4c` |
| **F3** E2E had no kill or downed proof | Same spec kills a real Shade with three spaced `attackEnemy` calls and asserts both tabs' `#enemy-count` drops by one, then calls `down()` and asserts Aria's `#downed` plus Bram's downed roster entry while the room stays open. | `a51dc4c` |
| **F4** Snapshot enemy `id`/`kind` were not range-checked | `shared/src/codec.ts` adds `assertUint8`, checks every `SnapshotEnemy.id` as uint16 and `kind` as uint8. `tests/unit/protocol.test.ts` rejects `id: 70000` and `kind: 300`; the 473-byte frame-budget case still passes. | `85d139d` |
| **F5** Downed/ended agency was scattered across conditions | `client/src/game/control.ts` adds `canPlayerAct`, used for movement, firing, and dash. `client/src/debug.ts` exposes `window.__emberfallDebug` (`players`, `enemies`, `attackEnemy`, `down`), installed on welcome and removed on close. The server still validates every shot and hit. | `b93b958` |
| **F6** A blocked respawn was dropped | `server/src/sim/world.ts` keeps a due respawn pending and retries at `nowMs + SPAWN_RETRY_MS` (1000 ms) when `spawnShade` returns null, with no ramp fallback. | `8be3246` |
| **F7** Hit range was measured from the avatar, not the shot | `registerShot` stores the last 16 accepted origins per player; `acceptHit` measures from the origin matching `hit.seq`, else the reporter position, with `PISTOL.range + projectileRadius + SHADE.radius`. `server.ts` passes shot x/y and hit seq. Check order and authority are unchanged. | `3bd3bed` |
| **F8** Shipped content was not loaded through a single validated entry point | `content/src/index.ts` adds `loadContent(raw)` and builds `CONTENT` through it; tests reject zero damage and a missing spawn list. `shared/src/protocol.ts` documents tag 12 as additive-only within v2. | `4914a63`, `679376b` |

### Test map

| Finding | Unit | Integration | E2E |
|---|---|---|---|
| F1 | `tests/unit/rng.test.ts`; `tests/unit/world.test.ts` (same seed equal, seed 8 different, `server/src/sim/*.ts` source scan) | — | — |
| F2 | — | — | `tests/e2e/smoke.spec.ts` movement poll |
| F3 | — | — | `tests/e2e/smoke.spec.ts` kill and downed blocks |
| F4 | `tests/unit/protocol.test.ts` encode-validation cases | — | — |
| F5 | `tests/unit/client-control.test.ts` (four combinations) | — | `down()` block |
| F6 | `tests/unit/shade.test.ts` retry case | — | — |
| F7 | `tests/unit/damage.test.ts` shot-origin cases, history bound, updated range edge | `tests/integration/damage.test.ts` shot then hit with a far avatar | — |
| F8 | `tests/unit/content.test.ts` `loadContent` cases | — | — |

## Acceptance and non-functional mapping

| Item | Evidence |
|---|---|
| AC-4 (obstacles and bounds) | Untouched; `client-collision`, `client-dash`, `client-projectiles`, and the new 533 px range edge all pass in `bun run verify`. |
| AC-6 (0 HP stops play; last player ends the room) | `canPlayerAct` is the single gate for movement, firing, and dash; `debugDown` proves the local overlay and the teammate's roster entry without ending the room; the unit matrix covers all four states. |
| AC-9 (all checks and the two-client E2E pass) | `verify`, integration, and coverage pass here. The container/two-client E2E is blocked by executor permissions and is left to the primary; the spec rewrite is in `a51dc4c`. |
| NFR-1 (20 Hz, six enemies, 8 KiB snapshot) | The six-Shade frame-budget test remains green with the new uint8/uint16 encode checks; tick and snapshot layout are unchanged. |
| NFR-2 (reject malformed/out-of-order frames) | F4 closes the unchecked snapshot fields; F7 keeps rate → downed → no_enemy → damage → range and records only accepted shot sequences. |

## Deviations

| File | Reason |
|---|---|
| `tests/unit/damage.test.ts` | The old range edge expected 521 px to be rejected. The brief's allowed distance (`range + projectileRadius + enemyRadius`) raises the edge to 533 px, so the test now rejects 534 and accepts 533. |
| `server/src/sim/world.ts` | The brief names `PISTOL.range + PISTOL.radius`; the content field is `PISTOL.projectileRadius`, which is what the code uses. |
| `README.md` | Already said Shades fall back to the fire when nobody is standing, so no edit was needed for R1.T8. |
| `shared/src/rng.ts` | `createRng` is a function rather than a class to match the injected `() => number` already used by `WorldState`. |
| `tests/unit/damage.test.ts` | A formatter-only commit (`a94927b`) was needed because `bun fmt --check` flagged the file after the F7 commit; the history is not amended. |

## Notes

- The High finding is closed: `server/src/sim` contains no `Math.random`, enforced by a source-scan test, and rooms replay from `seedFromString(room.code)`.
- `window.__emberfallDebug` exists only while a game is joined; it is test scaffolding, not a production control path.
- The E2E rewrite could not be executed here. The container image must be rebuilt for `bun run test:e2e:smoke`; the primary should run it before merging.
- Coverage stays above the 80% gate (97.69% lines) with no threshold changes.

## Primary verification

Independent rerun by the primary at `fc06f99` with the rebuilt image:

| Command | Exit | Result |
|---|---:|---|
| `bun run verify` | 0 | 66 files typechecked; oxlint clean; 83 files formatted; 23 test files / 302 tests; client 875 modules (411.36 kB entry); server 116.42 KB |
| `bun run test:integration` | 0 | 6 files / 60 tests in 4.85 s |
| `bun run test:coverage` | 0 | 97.73% statements / 93.24% branches / 98.23% functions / 97.69% lines |
| `docker build -t emberfall:test .` | 0 | image `sha256:67118ba5d61c...` rebuilt from the R1 tree |
| `bun run smoke:container` | 0 | `/health` 200 and client served on host port 32780 |
| `bun run test:e2e:smoke` | 0 | `1 passed (11.2 s)`: movement, three-shot kill parity, downed marker |

The E2E run is the decisive check the subagent could not perform. It exercised the real container,
read `__emberfallDebug.players()` from both pages, moved Aria 30+ px as seen by Bram, removed one
Shade's HP through three spaced validated hits (`#enemy-count` down by one on both tabs), and showed
`#downed` on Aria plus the downed roster class on Bram while `#ended` stayed hidden.

Diff audit: `75e7048..fc06f99` is 21 files, +745/−69, limited to the brief's Touches plus
`client/src/debug.ts` and `client/src/game/control.ts` (both named in the brief). No gameplay
expansion, no protocol version bump, no threshold change. All ten commits are agent-authored and
reported; the squash guard is satisfied.

E2E flake note: the count assertion expects exactly one fewer Shade within 5 s. The opening ramp is
5 s, and the kill happens ~2 s after join, so a ramp spawn cannot land inside the assertion window in
the observed run (9.3 s test). If it ever flakes in CI, assert `>= beforeCount - 1` rather than
loosening the kill proof.
