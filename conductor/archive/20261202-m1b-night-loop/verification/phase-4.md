# Phase 4 verification — Client Night HUD, Dawn Cards, Reload, and Light

- **Track:** `20261202-m1b-night-loop`
- **Branch:** `feat/20261202-m1b-night-loop`
- **Phase base:** `ac7918a` (plan: phase in progress)
- **Final verified code head:** `0367f7f` (the evidence file itself is committed
  afterwards in a docs-only commit; no code differs from the verified head).
- **Scope:** `client/src/**`, `client/index.html`, `client/src/styles/**`,
  `tests/unit/client-*.test.ts` only. No `shared/`, `server/`, `content/`,
  integration, or E2E files changed.

## Primary verification

```text
$ bun run verify
$ bun check -b --no-script -b
✓ No type errors in 95 files across 1 project
$ oxlint
(no findings)
$ bun fmt --no-script --check
All 113 files are formatted.
$ vitest run
Test Files  37 passed (37)
     Tests  476 passed (476)
$ vite build --config client/vite.config.ts
✓ 887 modules transformed. ✓ built
$ bun build server/src/index.ts --outdir server/dist --target bun --minify
Bundled 119 modules. index.js 139.0 KB
```

Exit code: **0**. E2E was not run, per the phase brief.

### Test counts added or extended

| File | Tests | Covers |
|---|---:|---|
| `tests/unit/client-ammo.test.ts` | 6 | 12-round drain, auto-reload, fire lock, 1200/960 ms, progress, reset |
| `tests/unit/client-health.test.ts` | 9 (was 6) | night ratchet, dawn revive, regen delay/cap, downed never regenerates |
| `tests/unit/client-conditions.test.ts` | 4 | inside/outside fire rate, Night Eyes damage/speed, light radius, dash cooldown |
| `tests/unit/client-pierce.test.ts` | 4 | pierce 1 → two bodies then stop, no duplicate reports, wall stops, per-target radius |
| `tests/unit/client-dash.test.ts` | 6 (was 5) | loadout cooldown starts and reports correctly |
| `tests/unit/client-projectiles.test.ts` | 6 | new `hitEnemyIds` / per-target radius contract |

Project total moved 410 → 476 tests, 37 files, all green.

## Task commits

| Task | Commit | Message |
|---|---|---|
| P4.T1 | `de28354` | feat(client): draw enemy kinds, spitter globs, embers, and the light circle |
| P4.T2 | `df561fb` | feat(client): add the 12-round pistol magazine with auto-reload |
| P4.T3 | `34fcd56` | feat(client): apply light conditions, regeneration, and piercing shots |
| P4.T4 | `615f4e4` | feat(client): show the night HUD, dawn cards, and end overlays |
| P4.T5 | `f64403e` | fix(client): report whole HP so light regeneration is not ratcheted down |
| P4.T5 | `1d2b388` | test(client): cover ammo, light conditions, regeneration, and piercing |
| P4.T5 | `6157dbc` | style(client): format the night-loop modules |
| P4.T5 | `0367f7f` | fix(client): keep the victory copy confirmation across snapshots |

## Acceptance criteria

| Criterion | Status | Evidence |
|---|---|---|
| **AC-7** (FR-8) twelve shots empty the pistol, reload takes 1.2 s, firing blocked until complete, movement continues, in-light reload faster | **Met** | `client-ammo.test.ts` drains exactly 12 rounds, asserts the 13th is blocked, `reloadDurationMs(false)=1200`, `reloadDurationMs(true)=960`, progress 0→1, reset. `Game.simulate` keeps `stepMovement`/`stepDash` outside the ammo gate; `tryFire` returns early while `canFire` is false. HUD prints `Ammo n/12` / `Reloading n%`. |
| **AC-8** (FR-9) no regen outside, inside regen after 3 s, fire-rate bonus | **Met** | `client-conditions.test.ts` asserts inside rate ×1.1, outside Night Eyes damage/speed, radius passthrough. `client-health.test.ts` asserts `regenRatePerSecond(...,inside=false)=0`, 0 before `LIGHT.regenDelayMs`, `LIGHT.regenPerSecond + stats.regenInsidePerSecond` at 3 s, `stepRegen` caps at max HP and never revives. `Game.simulate` only regenerates during `NIGHT_PHASE.night` when not downed/ended; `lastDamageAtMs` stamps every locally applied contact. |
| **AC-9** (FR-10) fire death and team wipe show defeat at once; night 10 shows victory with seed and Restart and the run stops | **Met** | `main.ts#applyPhase` maps `NIGHT_PHASE.defeat` to `hud.setEnded(true, fireHp)` (titles unchanged: `The fire is out` at 0 fire, `The night is lost` otherwise). `NIGHT_PHASE.victory` hides `#ended`, `#downed`, and `#dawn`, shows `#victory` with `Nights {n} · Kills {k}`, the room code as seed, a Copy button (clipboard + visible `Copied`, selectable fallback) and a Restart button that only reloads the page. No continue path exists; `Game` blocks input while `ended`. |

AC-9's overlay flow has no DOM test harness in this phase (per brief); Phase 5
P5.T4 extends the two-client E2E for the night HUD and these overlays.

## Implementation notes

- **World (P4.T1):** `EnemyVisual(kind, maxHp, radiusPx)` draws Shade circle,
  Swarmling diamond, Cinder triangle, Spitter square, Brute hexagon, each with a
  distinct idle motion; unknown kinds fall back to the Shade circle. Radius and
  max HP come from `enemyByKind(kind)`, and the visual is rebuilt when a reused
  id changes kind. HP bar stays damage-only and scales with that kind's max HP.
  Spitter globs (`SnapshotProjectile`) and dropped embers (`SnapshotEmber`) are
  keyed by id on their own layers; pickup and glob damage stay server-owned.
  `LightVisual` is the first child of the arena container, behind walls/fire and
  all entities, and redraws only when the radius changes.
- **Ammo (P4.T2):** pure `AmmoState` machine; the last round starts the reload at
  the discounted duration, downing/dawn/defeat cancel it, a revive resets it.
- **Conditions (P4.T3):** `resolveConditions` resolves damage, fire rate, speed,
  light radius, dash cooldown; base stats come from `computeStats(BASE, loadout,
  CARDS)` so Slow Warmth, Wider Hearth, Night Eyes, Quick Step and Thicker Cloak
  apply immediately on a private `loadout`. `adoptServerHealth` gained
  `maxHp`/`allowRevive`: during the night it only ratchets down, at dawn it
  adopts the server HP and clears downed, both clamped to the loadout cap.
  Projectiles capture per-shot damage and pierce; each newly reached body is
  reported once with the same sequence, nearest first.
- **HUD/overlays (P4.T4):** night label/timer top centre (`m:ss`, clamped at 0),
  fire bar unchanged, `Enemies n`; bottom left HP, ammo, dash, `Embers n/3`.
  Roster rows keep the downed class and add the tag word (`fire`/`pierce`/
  `support`/`greed`, also the accessible `title`) plus carried embers; card
  identities never render. Dawn cards are real `<button>`s (max 3) with name,
  description, `Stack n/max`, and tag colour; cards disable until the next
  server answer, follow-up offers replace the list, Ready enables on `loadout`
  and becomes `Ready ✓` after sending `ready`. Catch-up shows
  `+N catch-up picks`; no client-side timeout pick.
- `?debug=1` hooks (`players`, `enemies`, `attackEnemy`, `down`, `invulnerable`)
  still work; `attackEnemy` now reports the resolved per-shot damage.

## Deviations

All files are inside the brief's `Touches`; these are signature/shape extensions
required by the specified behaviour.

| File | Reason |
|---|---|
| `client/src/game/ammo.ts` | `AmmoState` also carries `reloadStartedAtMs` and `magazineSize` so `reloadProgress(ammo, nowMs)` and `stepAmmo(ammo, nowMs)` keep the brief's exact signatures while still computing a ratio and refilling to capacity. |
| `client/src/game/conditions.ts` | Adds `regenRatePerSecond(stats, insideLight, nowMs, lastDamageAtMs)` beside `resolveConditions`, so the 3 s delay and inside-only rule are pure and unit-tested. |
| `client/src/game/health.ts` | Adds `stepRegen(health, ratePerSecond, deltaMs, maxHp)` and the five-argument `adoptServerHealth` from the brief. |
| `client/src/game/projectiles.ts` | `Projectile` gains `hits`; targets carry `radiusPx`; environment gains `pierce`; the step returns `hitEnemyIds`. Required for FR-7 pierce and per-kind body radii. |
| `client/src/game/movement.ts` | `stepMovement` takes an optional `speedPxPerSec` (Night Eyes outside-light slow). |
| `client/src/game/dash.ts` | `beginDash`/`dashCooldownRemainingMs` take an optional cooldown, defaulting to `DASH_COOLDOWN_MS`; the game passes the loadout value. |
| `client/src/game/game.ts` | Adds `LocalShot` (projectile + fire-time damage/pierce) and snapshot storage for night/phase/remaining/embers/projectiles/light. |
| `client/src/ui/tags.ts`, `client/src/ui/victory.ts`, `client/src/styles/dawn.css` | Tag words/clock formatting shared by HUD and dawn; victory overlay and its stylesheet kept separate from the dawn offer module. |

## Follow-ups for the primary

- `tests/e2e/smoke.spec.ts` still asserts `#enemy-count` matches `/^Shades n$/`.
  The label is now `Enemies n` by FR-12, so that E2E must be updated in Phase 5
  P5.T4 (the brief forbids changing or running E2E here).
- The dawn/victory modals do not yet trap keyboard focus; the M1a overlays did
  not either. Worth a look during the Phase 5 review if the guide is enforced.

## Primary verification

**Date:** 2026-12-03
**Base:** `ac7918a`
**Code head reviewed:** `0367f7f` plus the primary fix below

### Independent commands

| Command | Exit | Result |
|---|---|---|
| `bun run verify` | 0 | typecheck 95 files, oxlint clean, 113 files formatted, 37 test files / 476 tests, client 436.29 kB and server 139.0 kB builds |
| `bun run test:integration` | 0 | 8 files / 64 tests |

### Review findings and fixes

The primary read every client module in the phase diff. Two behavioural gaps
were found and fixed before acceptance:

1. **Dawn ammo deadlock.** `pushSnapshot` cancelled an in-progress reload when
   the night ended. A player who had just emptied the magazine and was downed
   was rescued by the revive reset, but a standing player at 0 rounds kept
   `rounds: 0`, `reloading: false` and could never fire again. A dawn transition
   now calls `resetAmmo`, so the next night always starts with a full magazine;
   victory/defeat still only cancels the reload. `client/src/game/game.ts`.
2. **Focus stuck on a hidden dawn card.** `DawnOverlay` is a real dialog, but
   after Ready or the timer hid it, focus stayed on an overlay button and
   `KeyboardInput` treats `BUTTON` as text entry, so WASD stayed blocked until
   the player clicked the canvas. `showOffer` now focuses the first card, and
   `hide` blurs any focus left inside the overlay. `client/src/ui/dawn.ts`.

Both fixes were re-verified with the commands above. The unit-level ammo
machine already proved `resetAmmo`; the Phases 5 two-client E2E exercises the
dawn flow and keyboard movement against the container.

### Acceptance criteria

| AC | Status | Evidence |
|---|---|---|
| AC-7 reload/ammo | PASS | `client-ammo.test.ts`: 12 rounds, 1.2 s / 960 ms reload, fire blocked, reset; dawn reset fix above |
| AC-8 light conditions | PASS | `client-conditions.test.ts`: inside 10% fire rate, outside Night Eyes multipliers, 3 s regen delay and inside-only regen; `client-health.test.ts` revive/ratchet |
| AC-9 end overlays | PASS (UI leg) | victory overlay with nights/kills/seed/copy/Restart and defeat titles in `main.applyPhase`; container E2E parity is Phase 5 P5.T4 |

### Known follow-ups

- The E2E label update (`Enemies n`) and the two-client dawn/victory check are
  Phase 5 work, as the brief requires.
- Dawn/victory do not trap Tab focus. Cards are buttons, focus moves to the
  first card, and focus is released on hide; a full focus trap is deferred.
