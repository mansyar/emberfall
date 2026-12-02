# Phase 1 — Protocol v2, Content, and Shared Geometry

- **Track:** 20261202-m1-combat-core — M1a: Combat Core
- **Phase:** 1 — Protocol v2, Content, and Shared Geometry
- **Date:** 2026-12-02
- **Branch:** `feat/20261202-m1-combat-core`
- **Base commit:** `183cf920692de5035a22c25d32a6e9bbd5562c3d`
- **Head commit:** `3d9d69b`
- **Result:** verified

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Typecheck | `bun check -b` | 0 | No type errors in 40 files across 1 project |
| Lint | `bun lint` | 0 | `oxlint` clean |
| Format | `bun fmt --check` | 0 | All 57 files formatted |
| Unit tests | `bun run test` | 0 | 8 files, 174 tests passed |
| Build | `bun run build` | 0 | Vite client build and Bun server bundle succeeded |
| Verification | `bun run verify` | 0 | All layers green (typecheck → lint → format → unit → build) |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| AC-4 | Obstacles stop a walking player, a dashing player, and a projectile, and no body leaves the arena (unit level) | `tests/unit/geometry.test.ts`: `clampCircleToArena` clamps every edge and centres oversized circles; `resolveCircleObstacles` cases "stops a circle that walks into an obstacle", "resolves every overlapping obstacle in turn", "falls back to the previous position when obstacles leave no room"; `segmentIntersectsRect` covers crossing, beside, starts-inside, zero-length, edge-touch, diagonal, and reversed segments | Verified at unit level; runtime wiring lands in Phases 2–5 |
| AC-7 | A version-1 client is rejected with the version error path | `tests/unit/protocol.test.ts`: "rejects a version-1 frame with the version error path" and "rejects a version mismatch and reports the received version" both assert `version_mismatch`; v2 round trips and `MAX_FRAME_BYTES` caps exercise acceptance | Verified at unit level; server-side rejection path unchanged and covered by the existing decode gate |
| AC-8 | Dash covers ~51 px and ignores a second dash within 1.4 s (unit level) | `tests/unit/geometry.test.ts`: `DASH_DISTANCE_PX` equals `DASH_SPEED × DASH_DURATION_MS`; `canDash` rejects before `DASH_COOLDOWN_MS` and accepts at the boundary; `dashVelocity` and `dashEndsAt` verified | Verified at unit level; input wiring lands in Phase 4 |

## Evidence paths

- `shared/src/protocol.ts` — version 2, `MAX_ENEMIES`, `MAX_HP`, combat message types
- `shared/src/codec.ts` — v2 wire layouts, range checks, v1 rejection
- `shared/src/geometry.ts` — arena clamping, circle/rect and segment/rect collision, dash math
- `shared/src/index.ts` — geometry re-export
- `content/src/schemas.ts` — zod schemas and inferred types
- `content/src/weapons.ts`, `content/src/enemies.ts`, `content/src/arenas/campsite.ts` — pistol, Shade, campsite
- `content/src/index.ts` — fail-fast validation, typed exports, `validateContent`
- `tests/unit/protocol.test.ts`, `tests/unit/content.test.ts`, `tests/unit/geometry.test.ts`

## Deviations

| File | Reason |
|---|---|
| `server/src/server.ts` | Compile-only adaptation for required snapshot fields (`hp`, `downed`, `kills`, fire HP, `ended`, `enemies`); no combat behaviour added |
| `client/src/main.ts` | Compile-only adaptation: state upload now sends `hp: 100`, `downed: false` |
| `client/src/net/connection.ts` | Exhaustive dispatch switch needed cases for `shot`/`hit` (client-only) and `shotEvent`/`hitResult` (ignored until later phases) |
| `tests/unit/client-interpolation.test.ts` | Test fixture needed the new required `SnapshotPlayer` fields |
| `tests/integration/rooms.test.ts` | State message literals needed the new required `hp`/`downed` fields |
| `package.json` | Added `@emberfall/content` as a root workspace devDependency so the new package resolves during typecheck and tests |

## Notes

- `zod@4.6.7` is installed in the `content` workspace and locked in `bun.lock`.
- `shot`, `hit`, `shotEvent`, and `hitResult` are defined, encoded, and decoded, but the server still ignores `shot`/`hit` (falls through to `invalid_message`) and no production client sends or consumes them yet; that is Phase 2 onward.
- The server snapshot still emits placeholder values (`fireHp: 100`, `ended: false`, `enemies: []`) so the repo keeps building; Phase 3 replaces them with room simulation.
- Content validation is strict: unknown fields, duplicates, empty lists, out-of-bounds geometry, spawns inside obstacles, and spawns under 220 px from the fire all throw `Invalid Emberfall content: ...` at import.
- `bun fmt` reformatted four new files before the final verification run; the final `bun run verify` exited 0.

## Primary verification

Independently re-run by the primary on `183cf92..1e05831`, working tree clean apart from `.conductor/`.

| Layer | Command | Exit | Result |
|---|---|---|---|
| Verification | `bun run verify` | 0 | 40 files typechecked, oxlint clean, 57 files formatted, 174 tests in 8 files, client 766 modules, server 16.0 KB |

Diff audit: 21 files, +1549/−21. Every path sits inside Phase 1 Touches or a reported deviation (`server/src/server.ts`, `client/src/main.ts`, `client/src/net/connection.ts`, two test fixtures, `package.json`). No combat behaviour leaked into the server or client; their changes only satisfy the new required protocol fields.

Acceptance spot checks:

- AC-4 — `shared/src/geometry.ts` clamps to bounds, resolves every obstacle, and falls back to the previous position when wedged; `segmentIntersectsRect` is a slab test used for projectiles. Unit-level evidence accepted.
- AC-7 — `PROTOCOL_VERSION` is 2; the decoder keeps the `version_mismatch` path and the tests cover a hand-built version-1 frame.
- AC-8 — `DASH_SPEED = 320`, `DASH_DURATION_MS = 160`, `DASH_DISTANCE_PX = 51.2`, `DASH_COOLDOWN_MS = 1400`; `canDash` accepts exactly at the boundary.

Accepted deviations: compile-only server/client adaptations and test fixture updates, all recorded above. No coverage gate applies to this phase's `bun run verify`; the 80% gate is checked in Phase 6.
