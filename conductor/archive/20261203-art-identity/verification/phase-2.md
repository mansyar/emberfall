# Phase 2 Verification — Motion and VFX Foundation

## Goal

Implement the locked motion language and a pooled art VFX path without touching
simulation, gameplay, protocol, authority, or content. Motion is pure and
unit-tested. VFX resolves Phase 1 `AssetLoader` ids, skips missing textures, and
no-ops when art is off. Existing shape drawing remains the fallback; sprite actor
replacement is Phase 4 and visual proof is Phase 6.

## Commits

**Base:** `9d0e28d7e9b7b07a1c9ce18253947b30878cb5ea`
**Head (code):** `8ef7348` plus the black-key, tint, and ground-shadow fix

| Task | Commit | Summary |
| --- | --- | --- |
| P2.T1 | `5fc9681` | `feat(art): add pure motion language and timing tests` |
| P2.T2 | `278eb44` | `feat(art): add pooled vfx, trauma shake, and afterimage pool` |
| P2.T3 | `0776ebe` | `feat(art): compose motion poses on player and enemy visuals` |
| P2.T4 | `dc2ec29` | `feat(art): wire art loading, vfx events, trauma shake, and dash afterimages` |
| P2.T5 | this commit | `test(art): prove motion and vfx foundation` (evidence) |

T3/T4 split: the visual classes landed in T3; the `Game` wiring for both motion
and VFX landed in T4, because both live in the same file and cannot be staged as
independent hunks without rewriting the file.

## Files changed

- `client/src/render/motion.ts` (new) — pure motion clock and pose.
- `client/src/render/particles.ts` (new) — 192-sprite particle pool and the
  afterimage rendering sink.
- `client/src/render/vfx.ts` (new) — pure burst specs, `VfxSystem`, `ScreenShake`,
  bounded `AfterimagePool`.
- `client/src/render/playfield.ts` — body container and `PlayerVisual.setMotion`.
- `client/src/render/combat.ts` — `EnemyVisual.setMotion` composed with the
  per-kind idle animation.
- `client/src/game/game.ts` — art load/catch, VFX events, local/remote/enemy
  motion, trauma shake, dash afterimages, one-shot `destroy`.
- `tests/unit/art-motion.test.ts` (new) — 14 tests.
- `tests/unit/art-vfx.test.ts` (new) — 16 tests.

## Commands and result

| Command | Result |
| --- | --- |
| `bun run verify` | exit 0 — 127 files typecheck, oxlint clean, 148 files formatted, **55 test files / 695 tests passed**, client build 896 modules / 220.79 kB, server 162.15 kB |
| `bun run test` | exit 0 — same 55 files / 695 tests |
| `bun check -b --no-script` | exit 0 — no type errors |
| `bun lint` | exit 0 |
| `bun fmt --check` | exit 0 — all 148 files formatted |

`bun run test:e2e` was intentionally not run in this lane: the phase brief
forbids Playwright and browser runs. The art-on two-client E2E remains Phase 6.
The Vite build prints its pre-existing `INEFFECTIVE_DYNAMIC_IMPORT` note for Pixi
(`assets.ts` dynamically imports what the client already imports statically); it
is a warning only and the build exits 0.

## Motion table

| Cue | Values | Evidence |
| --- | --- | --- |
| Step cadence | 7 Hz, `1000 / 7` ms period, frames 0/1 | period-boundary and offset tests |
| Idle bob | 1200 ms period, ±1 px sine | quarter-period peak/zero tests |
| Lean | `clamp(vx / 150, -1, 1) × 4°`, 0 when idle | sign, clamp, rest, vertical-only tests |
| Moving threshold | speed > 20 px/s | `moving` tests |
| Dust | once per step transition, speed > 60 px/s | exactly-once, sub-threshold, idle, reduced tests |
| Reduced motion | frame 0, bob 0, lean 0, no dust | reduced-motion test |
| Phase offset | FNV-1a(id) mod `stepPeriodMs` | stable and in-range tests |

## VFX table

| Kind | Emitters | Texture ids | Reduced motion |
| --- | --- | --- | --- |
| `muzzle` | 3 sparks, 40–90 px/s, 80–120 ms, ±0.35 rad | `fx.muzzle_01` | 1 spark, ttl ≤ 160 |
| `impact` | 5 sparks, 60–140 px/s, 120–180 ms, full circle | `fx.spark_01` | 2 sparks, ttl ≤ 160 |
| `hit` | 2 sparks, 90–130 ms | `fx.spark_02` | 1 spark, ttl ≤ 160 |
| `death` | 4 smoke 250–320 ms + 3 sparks 180 ms | `fx.smoke_01`, `fx.star_01` | smoke dropped, 1 spark, ttl 160 |
| `dash` | 4 dirt, 220–300 ms, opposite movement | `fx.dirt_01` | 2 dirt, ttl 160 |
| `spawn` | 1 ring, 250 ms, scale 0.4 → 1.0 | `fx.circle_01` | ttl 160 |
| `ember` | 1 flame, 450 ms, scale 0.35 | `fx.flame_01` | ttl 160 |

The particle pool is fixed at 192 sprites, reuses a ring-buffer slot for the
oldest particle, and allocates no particle objects after construction. Textures
come from `AssetLoader.get(id)`; a missing texture skips only that emitter.

## Primary binding additions (same phase)

- **Trauma shake:** `ScreenShake` in `vfx.ts` — trauma 0..1, `addTrauma` clamps,
  `update(dt)` decays 0.9/s, `sample(now)` returns a deterministic offset bounded
  by `SHAKE_AMPLITUDE_PX` (2 px), zero under reduced motion. `Game` now adds
  trauma on a kill and samples it for the stage offset instead of the old fixed
  start/end timestamps. `shakeOffset` was kept (still unit-tested) because the
  brief allows either and it remains a valid helper.
- **Dash afterimages:** `AfterimagePool` in `vfx.ts` — exactly 3 slots, spawns on
  dash start and at 40 ms intervals, each fades over 120 ms, ring-buffer drops
  the oldest, and emits nothing under reduced motion. Rendering goes through a
  small `AfterimageSink`; `createAfterimageSink` in `particles.ts` draws the
  body-colored circles without replacing the actor.
- **Motion clip:** captured by the primary at
  `.conductor/media/20261203-art-identity/phase-2-motion.mp4` (11.0 s, 1280×720,
  two clients, movement, dash, fire, a dev-spawned Swarmling and its death). A
  4×4 contact sheet read at 2 fps shows soft transparent bursts and no hard
  rectangular sprite edges.
- **Ground shadows:** both `PlayerVisual` and `EnemyVisual` now draw a flat
  ellipse under the body before any bob or lean, satisfying P2.T3.1.
- **Particle Pack alpha:** the source FX PNGs are opaque black rectangles. The
  Pixi loader now keys black to alpha for `fx/` textures at load time; additive
  tinting alone could not hide a normal-blend smoke square. Spark, flame, ring,
  smoke, and dirt groups carry palette tints.

## Primary verification

Re-run independently at the final tree after the shadow, black-key, and tint
changes:

| Command | Result |
| --- | --- |
| `bun check -b` | exit 0 — no type errors in 127 files |
| `bun lint` | exit 0 |
| `bun fmt` / `bun fmt --check` | 148 files formatted |
| `bun run verify` | exit 0 — 127 files, 55 test files / 695 tests, client + server builds |

Diff audit: `9d0e28d..HEAD` touches only `client/src/render/{motion,vfx,particles,playfield,combat,assets}.ts`, `client/src/game/game.ts`, `tests/unit/art-{motion,vfx}.test.ts`, and this evidence file. No `server/`, `shared/`, `content/`, protocol, network, HTML, CSS, package, or lockfile changes.

## AC mapping

- **AC-6 (step, bob, lean, dust, dash afterimages; no walk-cycle dependency):**
  7 Hz two-frame step, 1 px bob, clamp(±4°) lean, threshold-gated dust on step
  transitions, and three bounded dash afterimages. All are driven by the pure
  `stepMotion` clock, not by sprite frames.
- **AC-10 (reduced motion removes bob/shake/afterimages while keeping hit
  feedback; no >3 Hz flashing):** reduced motion forces frame 0, zero bob, zero
  lean, no dust, zero shake samples, and no afterimages. Hit feedback remains the
  existing flash, hit-stop, and hit VFX (reduced to half counts with smoke
  dropped and ttl capped at 160 ms). No new flashing was added.
- Also covered: FR-6, FR-7, FR-11, NFR-8. Art load failure is caught with one
  `console.warn('art disabled:', ...)` and the shape renderer continues, keeping
  the AC-9 fallback intact.

## Deviations

- **Manifest id spelling:** the brief writes texture ids as `fx/muzzle_01`, but
  Phase 1 manifest ids are dot-form (`fx.muzzle_01`). The code uses the actual
  `AssetLoader` ids as instructed ("use the Phase 1 ids"), and the tests assert
  those ids.
- **VfxSystem construction seam:** `VfxSystem` accepts an already-constructed
  `ParticleSystem` instead of building one itself. This keeps `vfx.ts` free of a
  runtime `pixi.js` import so Vitest can import the pure burst/shake/pool specs
  from Node (the root test link does not resolve the client-only Pixi package).
  `VfxSystem` still owns `emit`/`update`/`destroy`/`enabled`, and `enabled` is
  false when the loader is null.
- **Afterimage rendering seam:** `AfterimagePool` is pure state plus an
  `AfterimageSink`; the Pixi disc adapter lives in `particles.ts`. This keeps the
  pool testable without Pixi while preserving the 3-slot bound and 120 ms fade.
- **Step shift:** `PlayerVisual` shifts the body 0/0.5 px on frame 1 instead of
  alternating -0.5/+0.5. This avoids a constant half-pixel offset while idle or
  under reduced motion; the two-frame step is still readable.
- **No gameplay/protocol/content changes:** no `server/`, `shared/`,
  `content/`, `net`, `main`, HTML, CSS, package, or lockfile edits.

## Notes

- Sprite actors (survivor, enemies, projectiles) are Phase 4; this phase only
  composes motion on the existing shape visuals and adds additive art VFX.
- Visual proof, performance capture, and the art-on E2E are Phase 6.
