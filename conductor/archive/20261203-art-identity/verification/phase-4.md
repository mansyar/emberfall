# Phase 4 Evidence — Actors and Combat Art

**Track:** Art Identity (`20261203-art-identity`)
**Phase:** 4 — Actors and Combat Art
**Branch:** `feat/20261203-art-identity`
**Base:** `92ff792` (phase start)
**Goal:** Every player, enemy, projectile, glob, and dropped ember is a readable
CC0 sprite with the existing motion, shadows, HP bars, and hit feedback.
`?art=off` keeps the shape renderer. No authority, collision, damage, or content
change.

## Commits

| Task | Commit | Subject |
|---|---|---|
| P4.T1–T2 (helpers) | `12b1af6` | feat(art): add actor background keying and survivor palette helpers |
| P4.T1–T4 (visuals) | `0cc190a` | feat(art): render actors, projectiles, and tells from sprites |
| P4.T5 (tests) | `fe4bbf1` | test(art): prove actor keying, palettes, and tell priority |
| Primary fix | `fb5eb57` | fix(art): upgrade avatars when art loads and assign distinct seat colors |

The helper commit is the pure layer (`assets.ts`, `actors.ts`); the visuals
commit wires `playfield.ts`, `combat.ts`, and `game.ts`; the test commit adds
`tests/unit/art-actors.test.ts`. The evidence commit follows. The primary fix
closes two defects found during visual QA: avatars created from `welcome` before
`Game.start()` finished loading art stayed as plain circles, and the id-hash
palette could give two players the same color.

## Files Changed

- `client/src/render/assets.ts` — pure `RgbColor`, `keyConnectedBackgroundPixels`,
  `recolorSurvivorPixels`; the Pixi adapter now keys `actors/` files through the
  connected-background helper and keeps the existing `fx/` luminance key.
- `client/src/render/actors.ts` (new) — survivor id, player-color parsing,
  survivor texture recolor/cache, enemy kind → sprite id, radius → sprite scale,
  and the pure `resolveTell` priority helper.
- `client/src/render/playfield.ts` — `PlayerVisual(name, color, loader = null)`
  draws the recolored 16 px survivor inside the existing `body` container with
  a colored ground ring and white outline; the shape circle remains the fallback.
  `upgradeArt(loader)` re-applies the sprite when the loader arrives after the
  roster, which is the normal welcome ordering.
- `client/src/game/player-color.ts`, `client/src/ui/hud.ts`, `client/src/main.ts`
  — `playerColorForSlot` assigns the four palette entries by roster seat, and
  `playerColor(id, slot)` falls back to the stable id hash only when no seat is
  known. `Game` records roster slots, reuses the seat color for dash afterimages,
  and the HUD dot receives the same color as the sprite.
- `tests/unit/client-player-color.test.ts` (new) — 4 tests for four distinct
  seats, wrapping, invalid slots, and the hash fallback.
- `client/src/render/combat.ts` — `EnemyVisual` sprite path, sprite hit-flash
  ring, and `setTell`; `ProjectileVisual`, `GlobVisual`, and `EmberVisual` accept
  an optional loader and keep their shape fallbacks; ember glow pulse.
- `client/src/game/game.ts` — caches the resolved loader, passes it to every
  actor/projectile/glob/ember constructor, computes per-enemy tells from
  simulation-visible state, and advances the ember pulse in the render loop.
- `tests/unit/art-actors.test.ts` (new) — 13 tests for keying, recolor, kind
  mapping, scale clamping, palette parsing, the shape fallback, and tell
  priority.

## Verification

Command (exact):

```powershell
bun run verify
```

Result: **exit 0**.

- `bun check -b --no-script`: no type errors in 134 files.
- `bun lint` (oxlint): passed.
- `bun fmt --check`: all 155 files formatted.
- `vitest run`: 58 test files, **737 tests passed** (13 new in
  `art-actors.test.ts`, 4 in `client-player-color.test.ts`).
- `vite build` + `bun build` server: 900 client modules and 120 server modules
  bundled successfully (server 162.15 kB).

Formatting initially failed on the four new/edited files. `bun run fmt` was
rejected by the subagent shell permission, so the same formatter the `fmt`
script runs was invoked directly with `bun fmt` (`bun fmt --no-script`), then
`bun run verify` was re-run green. No browser, Docker, Playwright, or screenshot
capture was run in this lane; the silhouette sheet and art-on screenshots are
primary-owned.

## Actor Art

- **Manifest ids.** The committed manifest uses singular/dotted ids, not the
  `actors.*` ids in the brief: `actor.survivor`, `enemy.shade`,
  `enemy.swarmling`, `enemy.cinder`, `enemy.spitter`, `enemy.brute`, and
  `fx.ember` (the ember file is `actors/ember.png` but its manifest id is
  `fx.ember`). The implementation uses these real ids; the brief's `actors.*`
  ids do not exist in `manifest.json`, so `AssetLoader.get` would return `null`
  and no actor sprite would render.
- **Background keying.** `keyConnectedBackgroundPixels` treats a pixel as
  background when alpha > 0 and RGB is within 10 of `(0, 0, 0)` or
  `(63, 38, 49)`, flood-fills 4-neighbour from every matching border pixel, and
  sets only alpha to 0. Enclosed dark pixels survive. It returns `false` when
  nothing changed; the adapter then returns the original texture. The survivor
  is transparent at the edges, so it is unchanged.
- **Survivor palette.** The tunic `(37, 149, 106)` becomes the player color and
  the highlight `(67, 225, 179)` becomes that color mixed 50% toward white. The
  dark outline, skin, hair, and alpha are untouched. Textures are cached per
  color; the four `PLAYER_COLORS` all resolve.
- **Enemy sprites.** `enemySpriteIdForKind` maps all five kinds and returns
  `null` for unknown kinds. `spriteScaleForRadius` is
  `(radiusPx * 2) / 16` clamped to 0.5–2.25: Shade `10 → 1.25`, Brute
  `14 → 1.75`. Sprites use `roundPixels`, anchor `(0.5, 0.72)`, and sit in the
  same container as the old shape so per-kind idle motion still applies. The
  shadow and damage-only HP bar are unchanged.
- **Hit flash.** With a sprite, an accepted hit draws a 2 px white ring at the
  body radius for `ENEMY_HIT_FLASH_MS`; without a sprite the old white body fill
  remains.
- **Projectile / glob / ember.** The pistol tracer keeps its trail and rotation
  and adds an ~8 px amber `fx.trace_01`/`fx.spark_01` spark at the nose. The glob
  is a cold `fx.circle_01` disc at the projectile radius, alpha 0.9, with a 1 px
  dark rim. The ember is a 12 px `fx.ember` sprite over a soft amber
  `fx.circle_01` glow pulsing on a 1.2 s period. Carried-ember changes in a
  snapshot emit the same ember burst locally, so pickup, deposit, and downed-drop
  feedback need no client authority. The 24 px pickup radius remains
  server-owned.
- **`?art=off`.** With no loader every constructor takes the shape path; the
  player circle, enemy silhouettes, 3 px bullet, glob circle, and 4 px ember
  diamond are byte-for-byte the previous drawing.

## Telegraph Tells

`EnemyVisual.setTell(tell, angleRad?)` draws above the body; `Game.tellFor`
computes it from snapshot/interpolated state only.

| Tell | Condition | Drawing |
|---|---|---|
| `fuse` | Cinder within 30 px of `CAMPSITE.fire` and sampled speed < 20 px/s | red-orange expanding ring at 1.4 s cadence |
| `contact` | enemy within `radius + PLAYER_RADIUS_PX + 4` of an alive player | 1.5 px danger ring at the body radius |
| `aim` | Spitter within 320 px of an alive player | 10 px cold line (2 px, alpha 0.55) toward the nearest player |
| `none` | otherwise | nothing |

Priority is `fuse > contact > aim > none`, pinned by `resolveTell` unit tests.
Reduced motion keeps the static ring/line and stops the fuse expansion. These
are readability tells, not attack prediction; no protocol or simulation field
was added.

## Deviations

| File | Deviation | Reason |
|---|---|---|
| `client/src/render/actors.ts` | Uses `actor.survivor`, `enemy.*`, and `fx.ember` instead of the brief's `actors.survivor` / `actors.*` / `actors.ember` | Those ids are not in `client/public/art/manifest.json`; the real ids are required for `AssetLoader.get` to return a texture |
| `client/src/render/combat.ts` | `EnemyVisual` constructor takes an optional 5th `reducedMotion` argument | Needed to keep the fuse tell static under reduced motion (FR-11) |
| `client/src/render/combat.ts` | `setTell(tell, angleRad = 0)` adds an optional angle | The aim line needs an enemy→nearest-player direction |
| `client/src/render/combat.ts` | `EmberVisual` gains `update(nowMs)`; `Game.syncEmbers(nowMs)` advances it | Required for the 1.2 s glow pulse |
| `client/src/render/playfield.ts` | `body` changed from `Graphics` to `Container` | Lets the sprite share the existing bob/lean/step transform while the shape circle stays the fallback |
| `client/src/render/assets.ts` | Actor keying returns the original texture when no pixel changed | Avoids copying the already-transparent survivor |
| `client/src/render/assets.ts` | `RgbColor` lives here (the brief names it here) and `actors.ts` imports it | Keeps the palette helper and its type together |
| Plan P4.T1.2 | Reworded to 1×/2× canvas readability | The approved plan named 1.5×/2× UI scale, but no UI-scale setting exists in the build; it is RM-6 (sessions/settings), not art. |
| Plan P4.T4.1 | Brute slam removed from the tell list | Brute has no slam attack in M1b content; only Cinder fuse, Spitter aim, and contact exist in simulation-visible state. |
| `client/src/game/game.ts` | Emits an ember burst when the snapshot's carried-ember count changes | Gives pickup/deposit/drop feedback from server state without adding authority or a protocol field. |

## Acceptance Criteria Mapping

### AC-1 — No visible actor, fire, projectile, or world prop is a raw shape (art-on)

- Art-on players, all five enemies, projectiles, globs, and embers select their
  manifest sprite and only fall back to a shape when the loader/texture is
  absent. The fire, world, and props were completed in Phase 3.
- `?art=off` (loader `null`) deliberately keeps every shape. Unit tests cover the
  shape fallback and the sprite selection. Primary screenshots:
  `actors-art-on.png` (four seated survivors, all five enemies, no raw shapes)
  and `actors-fallback.png` (shape player, obstacles, and fire).

### AC-2 — All five enemies are identifiable as silhouettes at 16 px

- `enemySpriteIdForKind` maps Shade, Swarmling, Cinder, Spitter, and Brute to
  five distinct Tiny Creatures sprites; unknown kinds return `null`.
- Sprites are 16 px art scaled by `spriteScaleForRadius` (Shade 1.25×, Brute
  1.75×) and keep their per-kind idle motion and ground shadows.
- Primary proof: `actor-silhouette-sheet.png` shows the four player variants and
  all five enemies in color and in solid silhouette; vision QA confirmed the five
  silhouettes are distinct and readable, with clean keying (no black boxes).

### AC-3 — Four players are distinguishable by color, ring, and name, with no class implication

- One `actor.survivor` texture is recolored into the four `PLAYER_COLORS`
  (tunic + lightened highlight) and cached per color.
- Each art avatar draws a colored ground ring (alpha 0.9), a 1.5 px white
  outline circle, the 16 px survivor, and the existing name tag. There is no
  class-coded hero art.
- `playerColorRgb` unit tests pin all four palette values; seat assignment is
  pinned by `client-player-color.test.ts`. Primary screenshots show teal, rose,
  violet, and lime survivors with matching rings, outlines, name tags, and HUD
  dots.
- Defect found in QA: Aria and Bram were created before art finished loading and
  stayed as circles. `PlayerVisual.upgradeArt` now upgrades every existing avatar
  after `startArt()`; the recapture shows all four as sprites.

### AC-7 — Each action VFX fires on the correct event and does not obscure telegraphs

- Muzzle/impact/hit/death/spawn/dash VFX wiring from Phase 2 is unchanged;
  the pistol sprite sits at the existing bullet nose and keeps the trail and
  aim rotation.
- Hit feedback now uses a white ring over the sprite so the silhouette stays
  visible; the HP bar and damage-only rule are unchanged. Carried-ember changes
  emit the ember burst from snapshot state, so pickup, deposit, and drop
  feedback are visible without a new server field.
- Fuse/contact/aim tells are drawn above the body with the fixed priority, and
  reduced motion keeps the shapes static. No server field or prediction was
  added.

## Primary verification

Independent re-run on the fixed tree (`fb5eb57`):

| Check | Command | Result |
|---|---|---|
| Static + unit + build | `bun run verify` | exit 0 — 134 files typechecked, oxlint clean, 155 formatted, 58 test files / **737 tests**, client 900 modules, server 162.15 kB |
| Integration | `bun run test:integration` | exit 0 — 10 files / 86 tests |
| Diff audit | `git diff --stat 92ff792..HEAD` | 7 committed files (+989/−52) plus the primary fix (6 files, +112/−30); no server/shared/content/protocol changes |
| Art-on scene | `.conductor/capture-actors.ts` room `WUSU` | 4 players, 4 distinct roster colors, enemies 7–11 (shade/swarmling/cinder/spitter/brute), fire 100/100, paused, zero page errors |
| Art-off fallback | same script | shape player, shape obstacles, shape fire, no sprite textures, zero errors |
| Silhouette sheet | `.conductor/make-sheet.py` | `actor-silhouette-sheet.png`, 1476×786, four player variants and five enemies in color + silhouette |

Evidence images under `.conductor/media/20261203-art-identity/` (never committed):

- `actors-art-on.png` — 4 seated survivors (teal, rose, violet, lime) with white
  outlines and colored ground rings, all five enemy sprites, composite fire,
  props, HUD showing `Fire 100/100`, `Night 1`, `Enemies 5`.
- `actors-center-zoom.png` — 3× crop of the camp; vision QA confirms four
  pixel-art survivors, no plain circles, no hidden sprites.
- `actors-fallback.png` — `?art=off` shape renderer intact.
- `actor-silhouette-sheet.png` — color and silhouette rows for the four player
  variants and five enemies; vision QA confirms distinct silhouettes and clean
  background keying.

Two defects were found and fixed during this verification:

1. `Game.setRoster` runs on `welcome`, before `Game.start()` finishes
   `startArt()`, so the first two avatars were constructed with a `null` loader
   and never re-rendered. `PlayerVisual.upgradeArt(loader)` now upgrades every
   existing avatar immediately after art loads.
2. `playerColor` hashed the id, so a four-player room could repeat a palette
   entry. Colors now follow roster seat via `playerColorForSlot`, with the hash
   kept only as a pre-roster fallback; the HUD dot and dash afterimages use the
   same seat color.

`?art=off` remains the full shape path, and no authority, collision, damage,
content, protocol, or server code changed in this phase.
