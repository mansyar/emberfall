# Phase 2 evidence — VFX Scale

Track: `20261204-session-2-readiness`
Branch: `feat/20261204-session-2-readiness`
Phase base: `c013a2bf8b2cfe8b677abc2346af7cc31aac26dc`
Scope: FR-5, AC-5 (VFX/particle scale and the revive ring/wisp glow).

## Root cause

`ParticleSystem.activate` draws a particle with `sprite.scale.set(scale)`, so a
group's `scale` is a **fraction of the texture**, not of the character. Every
`fx.*` texture in `client/public/art/manifest.json` is **512x512 px**, while
`actor.survivor` is 16x16 and the Phase 1 body is 20 px across
(`PLAYER_VISUAL_RADIUS_PX = 10`). The old `scale: 0.5` muzzle therefore drew a
**256 px** sprite next to a 20 px player — the session-1 "VFX is A LOT larger"
observation (finding F3).

Fix: derive effect sizes from the body in **pixels** and convert back to texture
fractions inside `vfx.ts`. `particles.ts`, `content/**`, and the art manifest
are untouched.

## New sizes

Body diameter = `PLAYER_VISUAL_RADIUS_PX * 2` = **20 px**. Ceiling = 2x body
diameter = **40 px**. All values come from `bodyScale(bodies)` in
`client/src/render/vfx.ts`, where `bodyScale(n) = (n * 20) / 512`.

| Group | Body multiples | New px | New fraction (of 512) | Old fraction -> old px |
| --- | --- | --- | --- | --- |
| muzzle | 0.5 - 0.7 | 10 - 14 | `10/512` - `14/512` | 0.5-0.7 -> 256-358 |
| impact | 0.35 - 0.5 | 7 - 10 | `7/512` - `10/512` | 0.4-0.6 -> 205-307 |
| hit | 0.25 - 0.35 | 5 - 7 | `5/512` - `7/512` | 0.35-0.5 -> 179-256 |
| death smoke | 0.9 - 1.1 | 18 - 22 | `18/512` - `22/512` | 0.6-0.9 -> 307-461 |
| death star | 0.5 - 0.7 | 10 - 14 | `10/512` - `14/512` | 0.5-0.8 -> 256-410 |
| dash dirt | 0.6 - 0.8 | 12 - 16 | `12/512` - `16/512` | 0.6-0.9 -> 307-461 |
| spawn ring | 0.6 -> 1.6 | 12 -> 32 | `12/512` -> `32/512` | 0.4 -> 1.0 = 205 -> 512 |
| ember flame | 0.3 - 0.35 | 6 - 7 | `6/512` - `7/512` | 0.35 -> 179 |

Every group's `scaleMax * FX_TEXTURE_PX` is at most 22 px; the spawn ring's
`scaleEnd` is 32 px. Both are under the 40 px ceiling, and no group can fill
the screen.

Revive visuals in `client/src/render/playfield.ts`:

| Item | Before | After |
| --- | --- | --- |
| Wisp glow radius | `REVIVE.wispLightRadiusPx` = 20 px | `WISP_GLOW_RADIUS_PX = PLAYER_VISUAL_RADIUS_PX * 2` = 20 px |
| Revive burst radius | `8 + 18 * (1 - burst)` = 8 -> 26 px | `reviveBurstRadiusPx(burst)` = 10 -> 20 px (20 -> 40 px diameter) |

`REVIVE.wispLightRadiusPx` is unchanged in content; the test asserts
`WISP_GLOW_RADIUS_PX === REVIVE.wispLightRadiusPx` so future tuning drift is
caught. Bleedout arc, revive bar, wisp tint/alpha, and the burst alpha curve are
unchanged.

## Files changed

- `client/src/render/vfx.ts`: adds `FX_TEXTURE_PX = 512`, `BODY_DIAMETER_PX`,
  and exported `bodyScale(bodies)`; every group's `scaleMin`/`scaleMax`/
  `scaleEnd` now uses `bodyScale(...)`. `vfxBurst` stays pure and deterministic;
  group filtering and halved counts under reduced motion are unchanged.
- `client/src/render/playfield.ts`: adds exported `WISP_GLOW_RADIUS_PX` and
  pure `reviveBurstRadiusPx(ratio)`; wisp glow and burst ring use them. The now
  unused `REVIVE` import was removed (only use was the glow radius).
- `tests/unit/art-vfx.test.ts`: pins the new body-derived fractions, adds the
  pixel-budget test (40 px ceiling, spawn end > start, muzzle between half and
  one body diameter, `FX_TEXTURE_PX === 512`, all scales > 0).
- `tests/unit/client-ui-art.test.ts`: pins `WISP_GLOW_RADIUS_PX === 20`,
  equality with `REVIVE.wispLightRadiusPx`, `reviveBurstRadiusPx(1) === 10`,
  `reviveBurstRadiusPx(0) === 20`, and the 40 px max diameter.

No files outside the phase Touches were touched.

## Verification

| Command | Exit | Result |
| --- | --- | --- |
| `bun run verify` | 0 | typecheck 148 files; oxlint clean; `fmt --check` 170 files; Vitest **66 files / 887 tests passed**; client and server builds succeeded |

No integration suite, Docker E2E, image rebuild, or browser run was needed for
this phase. The pre-existing Vite `INEFFECTIVE_DYNAMIC_IMPORT` Pixi warning is
unchanged and non-fatal.

## Acceptance criteria

- **AC-5** — VFX, revive ring, and wisp glow are inside the proportional
  budget, and unit tests pin the scale factors: every particle group's sprite is
  <= 22 px (spawn ring ends at 32 px) against the 40 px ceiling; the revive
  burst is 20 -> 40 px diameter; the wisp glow is 20 px. Assertions live in
  `tests/unit/art-vfx.test.ts` and `tests/unit/client-ui-art.test.ts`.

## Determinism and authority

Only numeric scale inputs changed. `vfxBurst(kind, angle, reducedMotion)` keeps
its seed (`fnv1a`) and pure output, reduced-motion still drops smoke and halves
counts with a 160 ms TTL cap, and no simulation, content, protocol, or authority
code changed.

## Deviations

None.

## Primary verification

Verified independently by the primary at `3d78b87` (before the phase squash).

| Check | Command / read | Result |
| --- | --- | --- |
| Tree | `git status --porcelain` | Only `?? .conductor/` and the uncommitted `verification/phase-2.md`. |
| Files | `git diff --name-only c013a2b..HEAD` | Exactly the 4 Touches files: `client/src/render/vfx.ts`, `client/src/render/playfield.ts`, `tests/unit/art-vfx.test.ts`, `tests/unit/client-ui-art.test.ts`. No deviation. |
| Gate | `bun run verify` | Exit 0: typecheck 148 files, oxlint clean, `fmt --check` 170 files, 66 files / **887 tests** passed, client and server builds. |
| Diff review | `git diff c013a2b..HEAD -- vfx.ts playfield.ts` | `FX_TEXTURE_PX = 512`, `bodyScale(bodies) = bodies * 20 / 512`, every group converted (muzzle 0.5-0.7, impact 0.35-0.5, hit 0.25-0.35, death smoke 0.9-1.1, death star 0.5-0.7, dash 0.6-0.8, spawn 0.6 -> 1.6, ember 0.3-0.35); `WISP_GLOW_RADIUS_PX = PLAYER_VISUAL_RADIUS_PX * 2`; `reviveBurstRadiusPx(ratio) = 10 * (1 + (1 - ratio))`. `ParticleSystem`, content, and the manifest untouched. |
| AC-5 | `tests/unit/art-vfx.test.ts`, `tests/unit/client-ui-art.test.ts` | New pixel-budget test walks all 7 kinds and asserts `scaleMax * 512 <= 40 px` (largest: death smoke 22 px, spawn ring end 32 px) and the muzzle band 10-20 px; the revive test asserts glow 20 px equals `REVIVE.wispLightRadiusPx`, burst radius 10 -> 20 px (<= 40 px diameter). |
| Regression | same `verify` run | 884 -> 887 tests, no test removed; `vfxBurst` still pure with the same seeding and reduced-motion filtering. |
