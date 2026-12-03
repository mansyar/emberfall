# Review — Art Identity

**Track:** `20261203-art-identity`
**Type:** feature
**Branch:** `feat/20261203-art-identity`
**Range:** `572f6d5..9f0199b`
**Date:** 2026-12-03
**Verdict:** PASS WITH FINDINGS

## Summary

The art pipeline, campsite, actors, motion, VFX, and pixel shell are implemented
and every rerun check passes. Round 1 blocked on the unthrottled hit flash,
reduced-motion gaps, and drifting seat colors; all eight findings were fixed in
R1. Round 2 confirmed them and raised the start/destroy race and pre-font name
tags; both were fixed in R2. Round 3 confirms N1-N3 are closed. Two Low residuals
remain: a failed `app.init` can leak its renderer, and neither lifecycle fix has
a regression test. No overrides.

## Verification

| Check | Result |
|---|---|
| `bun run verify` | pass - 140 files, 763 tests, builds |
| `bun run test:integration` | pass - 86 tests |
| `bun run test:coverage` | pass — 95.13% lines, client excluded by config |
| `bun run fetch-assets:check` | not run by reviewer (shell policy); primary recorded exit 0, 55 assets / 1,397,398 bytes |
| Container E2E | accepted from primary evidence — 4 passed, image `98d26892` |
| Performance | accepted from primary evidence — 240 fps, 7 draw calls, 40 enemies |

## Requirements

| ID | Status | Notes |
|---|---|---|
| FR-1 | covered | manifest, licenses, checksums |
| FR-2 | covered | palette survivor, ring, name; see F3 durability |
| FR-3 | covered | five silhouettes; see F4 filtering |
| FR-4 | covered | composite fire, three states |
| FR-5 | covered | tiles/props; see F8 layering claim |
| FR-6 | covered | motion language |
| FR-7 | partial | VFX events covered; see F5 reduced motion |
| FR-8 | covered | projectile/glob/ember art |
| FR-9 | covered | pixel shell |
| FR-10 | covered | `?art=off` and per-asset fallback |
| FR-11 | partial | F1, F2, F5 |
| FR-12 | covered | 240 fps / 7 calls / 40 enemies |
| NFR-1 | covered | no server/shared/content diff |
| NFR-2 | covered | headed 240 fps |
| NFR-3 | covered | integer scaling retained |
| NFR-4 | covered | committed offline assets |
| NFR-5 | covered | source/license/checksum |
| NFR-6 | covered | URL-selected fallback |
| NFR-7 | covered | accessibility floor |
| NFR-8 | covered | fixed 192 pool |
| NFR-9 | covered | manifest/palette/sprite ids |
| AC-1..AC-13 | AC-3, AC-7, AC-10 partial; rest covered | see findings |

## Findings

### F1 — High — hit flash exceeds 3 Hz

- **File:** `client/src/render/combat.ts:187-199`
- **What:** `EnemyVisual.flash` latches 80 ms and re-arms on the next hit with no
  onset limiter. Base pistol is 3/s; one Quick Hands stack reaches 3.45 Hz, and
  the 80 ms latch permits up to 12.5 onsets/s. `verification/phase-6.md` itself
  records ~6/s while marking AC-10 covered.
- **Why:** AC-10/FR-11 require the art layer never flashes above 3 Hz; this
  ships a photosensitivity regression.
- **Fix:** Skip a flash onset unless at least 340 ms passed since the previous
  onset; add a unit test with synthetic timestamps proving ≤3 onsets in any
  1000 ms window.
- **Requirement:** AC-10, FR-11.

### F2 — Medium — reduced motion ignored by enemy idle animation

- **File:** `client/src/render/combat.ts:219-243`
- **What:** `animate` runs Swarmling rocking, Cinder/Brute pulsing, and
  Spitter/Shade sway regardless of `reducedMotion`; the flag is only used by the
  fuse tell.
- **Why:** FR-11 and P2.T1.2 require reduced motion to remove bob, lean, and
  sway, including 40 enemies at once.
- **Fix:** Early-return identity transforms when reduced motion is set; test
  advancing time leaves the body at rest.
- **Requirement:** FR-11.

### F3 — Medium — seat colors drift after a leave

- **File:** `client/src/main.ts:130-140`
- **What:** HUD colors use the current snapshot index every frame, while the
  avatar color is baked at visual creation. A lower-seat departure shifts every
  HUD color and can duplicate a palette entry on a later join.
- **Why:** Breaks color-plus-name identity (FR-2/AC-3) for the rest of a run.
- **Fix:** Assign colors once per player id at first sight and reuse that map for
  HUD, avatar, and afterimages; test seat shift then join.
- **Requirement:** FR-2, AC-3.

### F4 — Low — no nearest-neighbor sprite sampling

- **File:** `client/src/render/assets.ts:426-440`
- **What:** No texture sets `source.scaleMode`; Pixi defaults to linear, so
  1.25×–2.25× 16 px sprites are bilinearly resampled while the ground stays
  crisp.
- **Why:** Undercuts the pixel identity; not enough to fail AC-2.
- **Fix:** Set `nearest` for tile/prop/actor/enemy sources after load; leave
  `fx/` linear.
- **Requirement:** FR-3.

### F5 — Low — shape fire and ember pulse ignore reduced motion

- **Files:** `client/src/render/fire.ts:512-541`,
  `client/src/render/combat.ts:345-410`
- **What:** `ShapeFireVisual.update` and `EmberVisual.update` pulse on a sine
  with no reduced-motion path.
- **Why:** Spec edge case `?art=off` plus reduced motion; FR-11.
- **Fix:** Pass the flag and freeze both scales at 1.
- **Requirement:** FR-11.

### F6 — Low — async `handleWelcome` floating promise

- **File:** `client/src/main.ts:265`
- **What:** `handleWelcome` became async but is passed as a void callback, and it
  awaits the font before constructing `Game`, dropping snapshots during the
  await.
- **Why:** Style guide forbids floating promises; a throw becomes an unhandled
  rejection with no UI error.
- **Fix:** Move `await loadUiFont()` into `Game.start` and keep `handleWelcome`
  synchronous, or wrap with an explicit catch.
- **Requirement:** none.

### F7 — Low — `Game.destroy()` is never called

- **Files:** `client/src/game/game.ts:1092-1102`, `client/src/main.ts:373-391`
- **What:** Disconnect leaves the Pixi app, ticker, and listeners alive; a later
  welcome constructs a second app.
- **Why:** Dead teardown and a renderer leak on reconnect.
- **Fix:** Destroy the game on close and extend `destroy()` to remove the ticker,
  app, canvas, and listeners.
- **Requirement:** none.

### F8 — Low — depth-sort comment overstates behavior

- **File:** `client/src/render/world.ts:336-343`
- **What:** Props sort against each other, but actors always draw above the
  arena layer, so a tree never occludes a player.
- **Why:** Comment/plan claim a capability the renderer does not have.
- **Fix:** Correct the comment and plan wording to "props sort against each
  other; actors draw above", or split actors into a feet-sorted layer.
- **Requirement:** none.

## Overrides

None.

## Plan compliance

All six phases and 30 tasks are marked complete; the phase evidence is present.
F1–F3 and the reduced-motion parts of F2/F5 mean FR-7, FR-11, and AC-3/7/10 are
not yet honestly complete.

## Out of scope

Bosses, other arenas, audio, gameplay/protocol changes, PWA/mobile.

## Debt

- Client render code is outside the coverage gate; the art layer is proven by
  unit tests and screenshots, not coverage.
- Headless software-rendered performance (~14 fps) is environment-limited.

## Doc sync

Tech-stack corrected to `client/public/art/`, the expanded CC0 pack list, and the
font-subset note. No product or GDD change needed.

## Round 2 — delta re-review

Range `75e2de4..ad4b409`. **PASS WITH FINDINGS** under `strict:false`.

All eight round-1 findings are confirmed fixed: the 340 ms gate mathematically
cannot exceed 3 Hz in any rolling second; reduced motion returns identity before
any kind branch; the color registry pins per id, reclaims, and falls forward;
nearest sampling is applied before first render; both fire paths freeze; welcome
is synchronous; teardown is idempotent; and the depth comment matches the layer
order. New findings:

### N1 — Medium — destroy during `Game.start` can resurrect a Pixi app

- **File:** `client/src/game/game.ts:228-265`
- **What:** `start` guards only `this.app !== undefined` at entry, then awaits the
  font, `app.init`, and art with no `this.destroyed` re-check. A socket close in
  that window runs `destroy()` while `this.app` is still undefined; the resumed
  start then creates and appends a live canvas and ticker that nobody owns.
- **Why:** Leaves a renderer and loop running behind the disconnect overlay until
  reload; the new `.catch` only covers rejections.
- **Fix:** Re-check `destroyed` at entry and after every await; destroy any
  locally-created app before returning.

### N2 — Low — first name tags are measured before the font resolves

- **File:** `client/src/game/game.ts:233-235`
- **What:** `handleWelcome` calls `setRoster` before `start`, so the first
  `PlayerVisual` name tags are created and measured against the fallback face;
  `start` awaits the font afterwards.
- **Why:** Cold-cache joins can mis-size the first roster's tags; the comment
  claiming the opposite is false.
- **Fix:** Defer the first roster visual creation until `start` has loaded the
  font, or re-measure the labels after resolution.

### N3 — Low — E2E does not prove teardown

- **File:** `tests/e2e/art.spec.ts:101-104`
- **What:** Closing a Playwright context discards the browser; it does not
  deterministically run the client close handler.
- **Why:** F7's runtime evidence is inspection/typecheck only; phrase it that way.
- **Fix:** Correct the evidence claim (and optionally add an app-level close
  proof later).

## Round 3 — delta re-review (`9858e6a..9f0199b`)

N1, N2, and N3 are confirmed closed:

- **N1:** `Game.start` checks `destroyed` at entry and after `loadUiFont`,
  `app.init`, and `startArt`; a local `Application` is destroyed before
  returning. No await remains after `this.app` is assigned.
- **N2:** `setRoster` stores `pendingRoster` while `app` is undefined and `start`
  applies it once immediately after `this.app = app`; all `PlayerVisual` name
  tags are therefore created after `loadUiFont`.
- **N3:** F7 evidence states typecheck/inspection rather than runtime teardown.

Two Low residuals are accepted as debt, not blockers:

### R3-1 - Low - failed `app.init` can leak the renderer

- **File:** `client/src/game/game.ts:237-275`
- **What:** If `app.init()` rejects or `host.append` throws, `start` rejects
  before `this.app = app`; `destroy()` cannot dispose the local application.
- **Fix:** Wrap init/append and destroy the local app before rethrowing.

### R3-2 - Low - lifecycle fixes lack a regression test

- **File:** `conductor/tracks/20261203-art-identity/verification/phase-R2.md`
- **What:** N1/N2 are proven by typecheck and inspection; no test fails if the
  guards or pending-roster apply are removed.
- **Fix:** Extract an injectable application/font/roster seam and test
  destroyed-mid-start and apply-once.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
|---|---|---|---|---|---|---|
| 1 | BLOCK | 0 | 1 | 2 | 5 | 0 |
| 2 | PASS WITH FINDINGS | 0 | 0 | 1 | 2 | 8 |
| 3 | PASS WITH FINDINGS | 0 | 0 | 0 | 2 | 3 |
