# Art Identity: CC0 Sprites, Tiles, and Lighting — Implementation Plan

> **Branch:** `feat/20261203-art-identity`
> **Base:** `main` @ `572f6d57883456c3737994533443927d122b49ac`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Asset Pipeline and Fallback

- **Goal:** A pinned CC0 art subset loads through a manifest, and `?art=off` restores the shape renderer.
- **Depends on:** none
- **Covers:** FR-1, FR-10, NFR-4, NFR-5, NFR-6, AC-9, AC-12
- **Touches:** `client/public/art/**`, `scripts/fetch-assets.ts`, `package.json`, `client/src/render/assets.ts`, `tests/unit/art-manifest.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P1.T1: Pin the CC0 subset and write the manifest** - covers: FR-1
  - [x] **P1.T1.1:** Select the Tiny Town ground/tree/fence tiles, Tiny Dungeon props and survivor, five Tiny Creatures enemies, Particle Pack effect textures, Pixel UI 9-slice pieces, and the pixel font.
  - [x] **P1.T1.2:** Write `client/public/art/manifest.json` with source pack, source URL, license, checksum, dimensions, and sprite id for every file.
- [x] **P1.T2: Add the fetch, checksum, and license pipeline** - covers: FR-1
  - [x] **P1.T2.1:** Add `scripts/fetch-assets.ts` to download pinned sources to a temporary directory, extract the selected files, and verify checksums.
  - [x] **P1.T2.2:** Add `bun run fetch-assets` and `bun run fetch-assets:check`; write `client/public/art/LICENSES.md`.
- [x] **P1.T3: Add the runtime loader and art toggle** - covers: FR-1, FR-10
  - [x] **P1.T3.1:** Add `client/src/render/assets.ts` with manifest loading, deterministic preload, and a typed sprite lookup.
  - [x] **P1.T3.2:** Add `?art=off` selection and a per-asset fallback that keeps the shape renderer usable when a texture is missing.
- [x] **P1.T4: Prove the manifest and fallback** - covers: AC-9, AC-12
  - [x] **P1.T4.1:** Unit-test manifest validation, checksum rejection, missing-texture fallback, and art-on/art-off selection.
  - [x] **P1.T4.2:** Record the asset count and committed byte size in the phase evidence.

**Result:** 55 pinned CC0 assets (1,399,306 bytes) across six packs are committed under `client/public/art` with a checksummed manifest, six license texts, `LICENSES.md`, reproducible `fetch-assets` / `fetch-assets:check`, a pure manifest loader/`AssetLoader`, `?art=off`, and per-asset shape fallback. The live Tiny Town archive had been repacked; the pin was refreshed after confirming the selected sprite bytes were unchanged.

**Checkpoint:** `99fc520`

**Evidence:** `conductor/tracks/20261203-art-identity/verification/phase-1.md`

## Phase 2: Motion and VFX Foundation

- **Goal:** The motion-lab language and pooled effects run on every actor without changing simulation.
- **Depends on:** Phase 1
- **Covers:** FR-6, FR-7, FR-11, AC-6, AC-10
- **Touches:** `client/src/render/motion.ts`, `client/src/render/vfx.ts`, `client/src/render/particles.ts`, `client/src/render/assets.ts`, `client/src/render/playfield.ts`, `client/src/render/combat.ts`, `client/src/game/game.ts`, `tests/unit/**`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P2.T1: Add the pure motion math** — covers: FR-6
  - [x] **P2.T1.1:** Implement 2-frame step cadence, 1 px idle bob, movement lean, and down-beat dust timing as pure functions.
  - [x] **P2.T1.2:** Implement reduced-motion variants that keep hit feedback but remove bob, lean, and sway.
- [x] **P2.T2: Add the VFX and particle pools** — covers: FR-7
  - [x] **P2.T2.1:** Add pooled one-shot sprites and a bounded particle emitter with deterministic seeds.
  - [x] **P2.T2.2:** Add trauma-based shake and the existing shake-slider hook; keep allocations out of the frame loop.
- [x] **P2.T3: Apply motion to the local and remote players** — covers: FR-6
  - [x] **P2.T3.1:** Apply step, bob, lean, shadow, and dust to player visuals without moving logical positions.
  - [x] **P2.T3.2:** Apply the same language to remote players using interpolated positions.
- [x] **P2.T4: Add dash, spawn, hit, and death feedback** — covers: FR-6, FR-7
  - [x] **P2.T4.1:** Add dash afterimages and dust; add spawn puff, hit flash, and death poof.
  - [x] **P2.T4.2:** Wire the feedback to existing client events without changing hit authority.
- [x] **P2.T5: Prove motion and reduced-motion behavior** — covers: FR-11, AC-6, AC-10
  - [x] **P2.T5.1:** Unit-test cadence, phase offsets, reduced-motion output, pool bounds, and particle caps.
  - [x] **P2.T5.2:** Capture a short motion clip and record it in the phase evidence.

**Result:** Pure 7 Hz motion clock, 192-sprite pool, burst/shake/afterimage systems, alpha-keyed Particle Pack FX, and ground shadows.
**Checkpoint:** `66cd3f2`
**Evidence:** `verification/phase-2.md`

## Phase 3: World and Fire

- **Goal:** The campsite and campfire read as a finished place at every fire HP state.
- **Depends on:** Phase 2
- **Covers:** FR-4, FR-5, AC-4, AC-5
- **Touches:** `client/src/render/world.ts`, `client/src/render/fire.ts`, `client/src/render/light.ts`, `client/src/render/playfield.ts`, `client/src/render/combat.ts`, `client/src/game/game.ts`, `tests/unit/art-world.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P3.T1: Build the campsite ground and edge** - covers: FR-5
  - [x] **P3.T1.1:** Replace the flat background with deterministic Tiny Town ground variation and a readable arena edge.
  - [x] **P3.T1.2:** Add a night color treatment that keeps the 14-color palette and does not wash out ground detail.
- [x] **P3.T2: Place props against the obstacle rectangles** - covers: FR-5
  - [x] **P3.T2.1:** Render trees, rocks, fences, and dungeon props at the existing obstacle positions with correct depth sorting.
  - [x] **P3.T2.2:** Add non-colliding ground decals for paths, grass, and ash without implying false collision.
- [x] **P3.T3: Build the composite campfire** - covers: FR-4
  - [x] **P3.T3.1:** Compose the stone ring, authored logs, layered flame sprites, embers, and smoke.
  - [x] **P3.T3.2:** Add healthy, low, and dying states driven by `fireHp`; keep the light radius tied to server state.
- [x] **P3.T4: Add light and vignette** - covers: FR-4
  - [x] **P3.T4.1:** Add the additive warm light disc and the outside-light vignette.
  - [x] **P3.T4.2:** Ensure enemies and telegraphs stay readable outside the light.
- [x] **P3.T5: Prove world readability and fire states** - covers: AC-4, AC-5
  - [x] **P3.T5.1:** Unit-test fire-state selection, light scaling, and prop placement helpers.
  - [x] **P3.T5.2:** Capture healthy, low, and dying fire screenshots for the evidence file.

**Result:** The campsite is a single deterministic night scene: one offscreen 80x45 ground canvas with grass/dirt/path/ash, a tiled edge, a 0.40 night overlay, 30 feet-sorted props and a visible obstacle base, and a vector-ringed campfire with rescaled Particle Pack flames, smoke, and embers for healthy/low/dying/out. `?art=off` still renders the old grid, shapes, and shape fire with no errors. Visual QA caught and fixed opaque tile props, minecart/log tiles, and an oversized 87-112 px fire plume.
**Checkpoint:** 8245893
**Evidence:** `conductor/tracks/20261203-art-identity/verification/phase-3.md`

## Phase 4: Actors and Combat Art

- **Goal:** Every player, enemy, projectile, and pickup is a readable sprite with correct feedback.
- **Depends on:** Phase 3
- **Covers:** FR-2, FR-3, FR-7, FR-8, AC-1, AC-2, AC-3, AC-7
- **Touches:** `client/src/render/actors.ts`, `client/src/render/enemies.ts`, `client/src/render/projectiles.ts`, `client/src/render/playfield.ts`, `client/src/render/combat.ts`, `client/src/render/assets.ts`, `client/src/game/game.ts`, `tests/unit/art-actors.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P4.T1: Add the survivor and four palette variants** - covers: FR-2
  - [x] **P4.T1.1:** Derive four recolors from one Tiny Dungeon survivor and add the white outline and colored ground ring.
  - [x] **P4.T1.2:** Keep name tags readable at 1× and 2× canvas scale; the 1.5×/2× accessibility setting remains RM-6.
- [x] **P4.T2: Add the five enemy sprites** - covers: FR-3
  - [x] **P4.T2.1:** Map Shade, Swarmling, Cinder, Spitter, and Brute to distinct Tiny Creatures sprites with cold outlines and shadows.
  - [x] **P4.T2.2:** Add HP bars and kind-specific scale without changing collision radii.
- [x] **P4.T3: Add projectile, glob, and ember art** - covers: FR-8
  - [x] **P4.T3.1:** Add pistol tracer, spitter glob, and dropped ember sprites with glow and shadow.
  - [x] **P4.T3.2:** Add pickup and deposit flashes from snapshot counts without adding client authority.
- [x] **P4.T4: Integrate telegraphs and combat feedback** - covers: FR-7
  - [x] **P4.T4.1:** Draw Cinder fuse, Spitter aim, and contact tells above sprites (Brute has no slam in M1b).
  - [x] **P4.T4.2:** Wire muzzle, recoil, impact, hit flash, and death poof to the existing events.
- [x] **P4.T5: Prove silhouettes and event coverage** - covers: AC-2, AC-7
  - [x] **P4.T5.1:** Unit-test event-to-VFX mapping and per-kind visual selection.
  - [x] **P4.T5.2:** Capture a silhouette sheet of the five enemies and record it in the evidence file.

**Result:** Actors render from the pinned CC0 sprites: one palette-swapped
Tiny Dungeon survivor in four seat colors (white outline, colored ground ring,
name tag), five Tiny Creatures enemies with keyed backgrounds, kind scale, HP
bars, tells, and hit flash, plus tracer/glob/ember art and snapshot-driven ember
flashes. `?art=off` keeps every shape. Two visual defects were fixed during
verification: avatars created before art loaded now upgrade in place, and colors
follow roster seat so a four-player room cannot repeat a palette entry.

**Checkpoint:** `9f36362`

**Evidence:** `conductor/tracks/20261203-art-identity/verification/phase-4.md`

## Phase 5: UI Shell

- **Goal:** Every screen outside the playfield shares the pixel identity and stays accessible.
- **Depends on:** Phase 4
- **Covers:** FR-9, FR-11, AC-8, AC-10
- **Touches:** `client/index.html`, `client/src/styles/**`, `client/src/ui/**`, `client/src/main.ts`, `tests/unit/client-ui-art.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P5.T1: Add the font and 9-slice panel system** - covers: FR-9
  - [x] **P5.T1.1:** Add the pixel font, panel tokens, and warm-border variants.
  - [x] **P5.T1.2:** Replace ad hoc panel styles without changing layout measurements.
- [x] **P5.T2: Dress the lobby and landing shell** - covers: FR-9
  - [x] **P5.T2.1:** Apply the panel, title, input, and button treatment to the lobby.
  - [x] **P5.T2.2:** Add the title/landing background treatment without hiding the room form.
- [x] **P5.T3: Dress the HUD** - covers: FR-9
  - [x] **P5.T3.1:** Apply the font and panel treatment to fire, night, HP, ammo, embers, roster, and ping.
  - [x] **P5.T3.2:** Keep the HUD readable over the arena at both light extremes.
- [x] **P5.T4: Dress dawn, victory, and defeat** - covers: FR-9
  - [x] **P5.T4.1:** Style dawn cards, stack/tag labels, timer, and Ready.
  - [x] **P5.T4.2:** Style the victory and defeat overlays with the same panel family.
- [x] **P5.T5: Dress the dev console** - covers: FR-9
  - [x] **P5.T5.1:** Apply the font and panel treatment without changing command behavior.
- [x] **P5.T6: Prove focus, scale, and reduced motion** - covers: FR-11, AC-10
  - [x] **P5.T6.1:** Unit-test focus-visible hooks, panel/font tokens, and reduced-motion rules; the UI-scale setting remains RM-6.
  - [x] **P5.T6.2:** Capture lobby, HUD, dawn, and victory screenshots for the evidence file.

**Result:** The pixel shell now covers the lobby, HUD, dawn, victory, defeat,
and dev console: Kenney Kenpixel for DOM and Pixi labels, inverted CC0 9-slice
panels on a behind-content layer, inset inputs, pressed/picked states, warm
primary buttons, and reduced-motion/focus-visible rules. Layout measurements and
markup IDs are unchanged, `?art=off` is unaffected, and zero browser errors were
recorded across lobby, HUD, dawn, victory, and defeat.

**Checkpoint:** `6868222`

**Evidence:** `conductor/tracks/20261203-art-identity/verification/phase-5.md`

## Phase 6: Art-On Verification and Handoff

- **Goal:** Art-on is proven end to end, inside the performance budget, and documented for the sibling playtest.
- **Depends on:** Phase 5
- **Covers:** FR-11, FR-12, AC-10, AC-11, AC-13
- **Touches:** `tests/e2e/**`, `README.md`, `client/src/render/**`, `client/src/game/game.ts`, `client/public/art/fonts/**`, `client/public/art/manifest.json`, `scripts/fetch-assets.ts`, `conductor/tracks/20261203-art-identity/verification/**`
- **Verification:** `bun run verify && bun run test:integration && bun run test:e2e:smoke`
- **Status:** verified

- [x] **P6.T1: Add the art-on two-client E2E** — covers: AC-13
  - [x] **P6.T1.1:** Assert the art-on client renders sprites and the full HUD with no page errors.
  - [x] **P6.T1.2:** Keep the existing smoke flow and run both specs against the container.
- [x] **P6.T2: Measure the performance budget** — covers: FR-12
  - [x] **P6.T2.1:** Capture 4 players and 40 enemies; record FPS, particle count, and draw calls.
  - [x] **P6.T2.2:** Fix visual-only hot spots or record an accepted budget deviation.
- [x] **P6.T3: Capture the visual evidence set** — covers: AC-1, AC-2, AC-4, AC-8
  - [x] **P6.T3.1:** Capture campsite, fire states, combat, and the full UI shell.
  - [x] **P6.T3.2:** Record the files and the art-on/art-off comparison in the evidence file.
- [x] **P6.T4: Finish licenses and handoff docs** — covers: AC-12
  - [x] **P6.T4.1:** Verify every manifest entry against `LICENSES.md`.
  - [x] **P6.T4.2:** Document `?art=off`, the asset-fetch commands, and the art limits in `README.md`.
- [x] **P6.T5: Run the full art-on verification** — covers: AC-13
  - [x] **P6.T5.1:** Run `bun run verify`, `bun run test:integration`, and the container smoke.
  - [x] **P6.T5.2:** Record the final command output and any accepted deviations.

**Result:** Art-on is the default and proven end to end: the container E2E loads
the manifest, actor and world textures, asserts the Kenpixel font decodes, and
keeps a clean console; `?art=off` loads only the shared shell and still renders
the HUD. Performance at 4 players / 40 enemies is 240 fps with 7 draw calls per
frame and 40 peak particles. Licenses and the art handoff are documented.
**Checkpoint:** `3d7a539`
**Evidence:** `conductor/tracks/20261203-art-identity/verification/phase-6.md`


## Phase R1: Review Fixes

- **Goal:** Close the review findings F1-F8 so the flash limit, reduced motion,
  color identity, pixel sampling, welcome lifecycle, and teardown match the spec.
- **Depends on:** Phase 6
- **Covers:** FR-2, FR-3, FR-7, FR-11, AC-3, AC-7, AC-10
- **Touches:** `client/src/**`, `tests/unit/**`, `conductor/tracks/20261203-art-identity/verification/**`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **R1.T1: Rate-limit hit flashes to <=3 Hz** - covers: AC-10
  - [x] **R1.T1.1:** Skip flash onsets that arrive under 340 ms after the previous onset; keep the 80 ms visual latch.
  - [x] **R1.T1.2:** Add a unit test with synthetic timestamps proving at most three onsets in any 1000 ms window.
- [x] **R1.T2: Honour reduced motion in enemy idle animation** - covers: FR-11
  - [x] **R1.T2.1:** Return identity transforms from `EnemyVisual.animate` when reduced motion is on.
  - [x] **R1.T2.2:** Test that advancing time leaves rotation, offset, and scale unchanged.
- [x] **R1.T3: Keep seat colors stable per player id** - covers: FR-2, AC-3
  - [x] **R1.T3.1:** Assign a color once per id and reuse it for HUD, avatar, and afterimages.
  - [x] **R1.T3.2:** Test a roster removal then join: colors stay equal and unique.
- [x] **R1.T4: Use nearest-neighbor sampling for pixel art** - covers: FR-3
  - [x] **R1.T4.1:** Set `source.scaleMode = 'nearest'` for tile/prop/actor/enemy textures; leave `fx/` linear.
  - [x] **R1.T4.2:** Test the kind-to-scale-mode mapping.
- [x] **R1.T5: Freeze shape fire and ember pulses under reduced motion** - covers: FR-11
  - [x] **R1.T5.1:** Thread the flag into `ShapeFireVisual` and `EmberVisual`.
  - [x] **R1.T5.2:** Test both scales stay constant as time advances.
- [x] **R1.T6: Stop dropping snapshots during the welcome font load** - covers: none
  - [x] **R1.T6.1:** Move `loadUiFont` into `Game.start` and keep `handleWelcome` synchronous, or handle the promise explicitly.
- [x] **R1.T7: Destroy the game on disconnect** - covers: none
  - [x] **R1.T7.1:** Call `game.destroy()` in `handleClose` and extend destroy to remove the ticker, app, canvas, and listeners.
- [x] **R1.T8: Correct the depth-sort claim** - covers: none
  - [x] **R1.T8.1:** Clarify that props sort against each other and actors draw above the arena layer.

**Result:** All eight review findings are closed. Hit flashes are gated to one
onset per 340 ms (<=3 Hz) with tests over a rolling second; enemy idle
animation, shape fire, and embers return identity under reduced motion; seat
colors are pinned per player id and shared by HUD, avatar, and afterimages;
tile/prop/actor/enemy textures sample nearest; `handleWelcome` is synchronous
with the font awaited inside `Game.start`; `Game.destroy` is idempotent and runs
on close; and the depth-sort comment matches the renderer. Container E2E: 4
passed.
**Checkpoint:** `59989e9`
**Evidence:** `conductor/tracks/20261203-art-identity/verification/phase-R1.md`

## Phase R2: Round-2 Review Fixes

- **Goal:** Close the delta findings N1-N3: no Pixi resurrection if the socket closes during startup, first name tags measured after the font resolves, and honest teardown evidence.
- **Depends on:** Phase R1
- **Covers:** AC-13, FR-2
- **Touches:** `client/src/game/game.ts`, `client/src/render/playfield.ts`, `conductor/tracks/20261203-art-identity/verification/**`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **R2.T1: Make start safe against destroy during an await** - covers: AC-13
  - [x] **R2.T1.1:** Re-check `destroyed` at entry and after every await; tear down any local app before returning.
- [x] **R2.T2: Build the first roster after the font resolves** - covers: FR-2
  - [x] **R2.T2.1:** Defer pre-start roster visuals until `start` has loaded the font, then apply the stored roster.
- [x] **R2.T3: Correct the teardown evidence** - covers: none
  - [x] **R2.T3.1:** State that F7 is proven by typecheck/inspection, not by the container E2E context close.

**Result:** N1-N3 are closed. Game.start now re-checks destroyed after every await and destroys a local app created while the socket was closing; the first roster is stored and applied only after loadUiFont and app init, so name tags measure against Kenpixel; F7 evidence states typecheck/inspection rather than E2E teardown.
**Checkpoint:** `b4dbec2`
**Evidence:** `conductor/tracks/20261203-art-identity/verification/phase-R2.md`
