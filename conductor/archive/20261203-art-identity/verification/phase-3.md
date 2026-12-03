# Phase 3 Evidence — World and Fire

**Track:** Art Identity (`20261203-art-identity`)
**Phase:** 3 — World and Fire
**Branch:** `feat/20261203-art-identity`
**Base:** `0c8c894` (phase start)
**Goal:** The campsite and campfire read as one finished, night-lit place at
healthy, low, and dying fire HP, while `?art=off` still renders the old shape
fallback. No gameplay, protocol, server, shared, or content behavior changes.

## Commits

| Task | Commit | Subject |
|---|---|---|
| P3.T3 | `1288599` | feat(art): add the composite campfire with HP states |
| P3.T4 | `199bd72` | feat(art): add the warm fire light and edge vignette |
| P3.T1 | `9229ca8` | feat(art): build the campsite ground, edge, and obstacle props |
| P3.T2 | `e904a9f` | feat(art): wire the art world, fire, and light into the arena |
| P3.T5 | `c31cf00` | test(art): prove fire states, ground selection, and prop placement |
| P3.T5 | evidence commit | docs(art): record phase 3 verification |
| P3 fix | `28a2c92` | fix(art): replace opaque tile props and rescale the fire |

The commits are ordered by build dependency (leaf modules first), so every
commit after `1288599` builds on its own. P3.T1's commit also carries the pure
prop-layout helpers that live in `world.ts`; P3.T2's commit is the arena and
game wiring.

## Files Changed

- `client/src/render/world.ts` (new) — deterministic ground tile selection,
  offscreen ground/edge canvases, and obstacle prop layout/sorting.
- `client/src/render/fire.ts` (new) — fire state selection, layer plan,
  composite art fire, and the shape fire fallback.
- `client/src/render/light.ts` (new) — additive warm disc, rim, and edge
  vignette, plus the shape light fallback.
- `client/src/render/playfield.ts` — `createPlayfieldBackground(loader?)`
  delegates to the world layer and keeps the old grid when art is absent.
- `client/src/render/combat.ts` — `createArena(arena, loader?, reducedMotion?)`
  composes art props/fire/light or the shape obstacles/fire/light.
- `client/src/game/game.ts` — resolves the art loader before building the
  background/arena, then creates VFX when a loader exists. Fire `update` stays
  once per frame in the existing render path.
- `tests/unit/art-world.test.ts` (new) — 25 pure tests for fire states, ground
  selection, prop placement, and depth sorting.

## Verification

Command (exact):

```powershell
bun run verify
```

Result: **exit 0**.

- `bun check -b --no-script`: no type errors in 131 files.
- `bun lint` (oxlint): passed.
- `bun fmt --check`: all 152 files formatted.
- `vitest run`: 56 test files, **720 tests passed** (25 new in
  `art-world.test.ts`).
- `vite build` + `bun build` server: 899 client modules and 120 server modules
  bundled successfully.

No browser, Docker, Playwright, or screenshot capture was run in the subagent
lane. The healthy/low/dying screenshots are primary-owned per the phase brief;
the primary section below records them.

## Fire States

`fireStateFor(hp, maxHp)` (non-finite input reads as `out`):

| HP / max HP | State | Flames | `fx.fire_*` | Sparks | Smoke | Embers | Glow alpha |
|---|---|---|---|---|---|---|---|
| 100% | healthy | 4 | 2 | 0 | 2 | 4 | 0.24 |
| 60–99% | healthy | 4 | 2 | 0 | 2 | 4 | 0.24 |
| 25–59% | low | 2 | 1 | 0 | 3 | 3 | 0.16 |
| 1–24% | dying | 1 | 0 | 2 | 4 | 2 | 0.10 |
| 0% | out | 0 | 0 | 0 | 2 | 1 | 0 |

- `out`: `hp <= 0`; `dying`: ratio `< 0.25`; `low`: ratio `< 0.6`;
  otherwise `healthy`.
- The light radius is never derived here. `createLightVisual(...).setRadius`
  only consumes the server value already passed by `Game.applyConditions`.
- The art fire is built from an authored vector stone ring and four crossed
  charcoal logs, plus `fx.flame_01..04`, `fx.fire_01..02`, `fx.spark_01`,
  `fx.smoke_01`, and `fx.light_01`. Flicker is deterministic sine motion and is
  disabled under reduced motion.
- The Tiny Dungeon `rock.76`, `rubble.0`, and `logs.67` tiles were **not** used
  in the final fire: the first two are full opaque 16×16 blocks and `logs.67` is
  a minecart/fence tile, so scattering them read as brown squares. The vector
  ring/logs keep the fire legible at the 16 px world scale.
- If the loader is absent, or no flame/fire texture loads, the old shape fire
  is returned, preserving the existing `setHp`/`update` behavior.

## Prop Placement Summary

`layoutObstacleProps(CAMPSITE)` produces 30 placements across the six existing
obstacle rectangles (counts from the phase build):

| Prop id | Count | Placement |
|---|---|---|
| `dungeon.wall.2` | 4 | Both ends of the two central low walls (obstacles 4–5) |
| `town.tree.3` | 7 | Ends of the four corner walls and two long edges |
| `town.tree.15` | 7 | Ends of the four corner walls and two long edges |
| `town.bush.5` | 6 | Long obstacle edges |
| `dungeon.crate.51` | 6 | Inside the wide rectangles |

Every placement is 16×16, sits fully inside the arena, and intersects/touches
its source obstacle rectangle. `z = y + height` (feet), and
`sortPropPlacements` is a stable feet-first sort. `createPropsLayer` uses
`sortableChildren = true` with `zIndex = z`; missing textures are skipped.
Obstacle collision rectangles, spawn points, and fire HP were not modified.

## Deviations

| File | Deviation | Reason |
|---|---|---|
| `client/src/render/world.ts` | `PropPlacement` carries an extra `obstacleIndex` field | Lets the unit test prove each placement belongs to its source obstacle; visual-only data |
| `client/src/render/fire.ts` | `createFireVisual` takes an optional `reducedMotion` flag | Required to disable flicker under reduced motion, as the brief specifies |
| `client/src/render/combat.ts` | `createArena` takes optional `loader` and `reducedMotion` arguments | Needed to compose art vs. shape visuals from `Game.start` while keeping old callers valid |
| `client/src/render/light.ts` | `createLightVisual` accepts optional arena width/height | Sizes the edge vignette to the arena; defaults remain 1280×720 |
| `client/src/render/fire.ts`, `light.ts` | Shape fire/light moved out of `combat.ts` into the new modules | Avoids a circular import while preserving the old shape behavior |

## Acceptance Criteria Mapping

### AC-4 — Fire shows healthy, low, and dying states, and its light matches the server radius

- `fireStateFor` and `FIRE_STATE_LAYERS` select four states with distinct flame,
  fire, spark, smoke, ember, and glow layers; unit tests pin every boundary
  (0, 1, 24, 25, 59, 60, 100) and non-finite input.
- `ArtFireVisual.setHp` toggles prebuilt layers only; `update` adds deterministic
  flicker and respects reduced motion.
- `ArtLightVisual.setRadius` draws the additive disc and rim only at the value
  supplied by `Game.applyConditions` (the server radius plus the local bonus).
  It never computes a radius from fire HP.
- The disc is `#ffb347` at alpha 0.10; the vignette bands top out at 0.16 and
  stay within 96 px of the arena edge, outside the 160 px starting light.

### AC-5 — Campsite props align with obstacles and the arena edge stays readable

- `groundTileAt` deterministically selects ash, a 16 px path cross, a 48 px dirt
  clearing, and grass with sparse dirt; the whole ground and edge are drawn once
  into two offscreen canvases (no 3,600-sprite scene).
- The 2 px `#2a2740` border is drawn over the ground, and wall/fence tiles line
  all four edges.
- All 30 prop placements are inside the arena and touch their source obstacle;
  tests assert containment, intersection, id set, determinism, and feet sorting.
- `?art=off`, a missing loader, or an empty prop layer falls back to the shape
  grid, shape obstacles, shape fire, and shape light. No
  `server/`, `shared/`, `content/`, `PROTOCOL_VERSION`, or authority change was
  made.

## Primary verification

Squash note: the phase range `0c8c894..d5a546f` was squashed into checkpoint
`8245893`; the task hashes above are pre-squash and are mapped to that
checkpoint.

Base `0c8c894`; code head before the evidence-only commit is `28a2c92` (the fix
commit below). Diff audit: 8 files, `world.ts`, `fire.ts`, `light.ts`,
`playfield.ts`, `combat.ts`, `game.ts`, the unit test, and this evidence. No
`server/`, `shared/`, `content/`, `client/src/net/`, HTML, CSS, `package.json`,
or `bun.lock` change.

| Check | Result |
|---|---|
| `bun run verify` | **exit 0** — 131 files typechecked, oxlint clean, 152 files formatted, 56 test files / **720 tests passed**, 899 client modules, 162.15 kB server bundle |
| `?art=off` browser probe | room created, fire set to 10/100, canvas rendered; **0 page errors, 0 console errors**; screenshot `fire-fallback.png` |
| Art-on fire screenshots | `fire-healthy.png` at 100/100, `fire-low.png` at 40/100, `fire-dying.png` at 10/100; all rendered in the real client with `pause on`, no page/console errors |
| Fire size | Particle Pack 512 px textures rescaled to 0.028–0.062, so the fire reads at approximately 15–32 px instead of the first pass's 87–112 px plume |
| Ground | one 1280×720 offscreen canvas (80×45 cells) with grass/dirt/path/ash, a night overlay at alpha 0.40, a tiled edge, and the 2 px border |
| Props | 30 placements: 4 wall, 7 tree.3, 7 tree.15, 6 bush, 6 crate; all inside the arena and touching their source obstacle, feet-sorted |
| Obstacles | the shape base is drawn even when art is on, so every collision rectangle stays readable under its props |
| Fallback | `?art=off` shows the old grid, purple obstacle rectangles, and shape fire; no black boxes |

**Corrections made during primary review** (not cosmetic):

1. `town.rock.76` and `dungeon.rubble.0` are full opaque tiles, and
   `dungeon.logs.67` is a minecart/fence tile. Scattering them as props produced
   brown/black squares and a minecart inside the fire. They were removed from the
   fire and prop layout.
2. The fire ring and crossed logs are now authored vector pixels in
   `fire.ts`; the Particle Pack flame/fire/smoke/spark sprites were rescaled from
   roughly 87–112 px to 15–32 px so the fire no longer covers the arena center.
3. The obstacle shape layer is always drawn before props, so the art pass cannot
   hide a collision rectangle behind transparent dressing.
4. Props are night-tinted and the ground overlay is alpha 0.40 for a cozy-dark
   read instead of a daylight-green field.

AC-4: **PASS** — all three states render distinctly in the browser and the
server radius is the only input to `ArtLightVisual.setRadius`.
AC-5: **PASS** — all six obstacles are visible with aligned props, the edge is
readable, and `?art=off` restores the shape fallback with no errors.

