# Phase 5 Verification — Accessible Visuals, HUD, Dawn Overlay, Audio and Dev Completion

- **Track:** 20261208-dawn-bell-card-pool — Dawn Bell and the full ~22-card pool
- **Phase:** 5 — Accessible Visuals, HUD, Dawn Overlay, Audio and Dev Completion
- **Date:** 2026-12-08
- **Branch:** `feat/20261208-dawn-bell-card-pool`
- **Base commit:** `efdba2e0e35f02f79543d223090373de54cd6236`
- **Head commit:** `9621f1149b02f205fad3dd89a66085a68737cea8`
- **Result:** **verified**

## Commands

| Layer | Command | Exit | Summary |
|-------|---------|------|---------|
| repo | `bun run verify` (first run) | 1 | `pickByDigit` used `readonly OfferMessage['cards']`; TypeScript rejected the modifier on a non-literal type. Changed to the already-readonly `OfferMessage['cards']`. |
| repo | `bun run verify` (second run) | 1 | `bun fmt --check` reported 4 files needing formatting. Ran `bun fmt`, which reformatted only the four changed files. |
| repo | `bun run verify` (third run) | 1 | One new Dawn CSS assertion expected an explicit reduced-motion rule. Added a `prefers-reduced-motion` block to `dawn.css`. |
| repo | `bun run verify` (fourth run) | 0 | Typecheck (214 files), oxlint clean, format check (240 files), Vitest (90 files / 1,446 tests), client Vite build and server Bun build all passed. |

Each failing run had one distinct cause; each fix was applied once and rechecked on the next run. No failing fix was blindly retried.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|----|-----------|----------|--------|
| FR-10 | Dawn Bell pulse is legible with art on/off; slowed enemies/boss read by shape and motion; Shared Warmth shows an 80 px ring | `render/combat.ts` (`bellPulseRadius`, `bellPulseAlpha`, `bellPulseSpokes`, `BellPulseVisual`), `render/vfx.ts` (`'bell'` group), `game/presentation.ts` (`updateBellPulseVisuals`, `updateSlowedActors`, `updateAuraRings`), `render/actors.ts` (`slowMarkerPolygon`, `SLOW_TINT`), `render/boss.ts` (`setSlowed`), `render/markers.ts` (`auraDashSegments`, `createAuraRingMarker`), `tests/unit/client-phase5-card-pool.test.ts` | verified |
| FR-11 | Overshield visible as a segmented meter plus a second number, not color alone | `ui/hud.ts` (`formatHpLabel`, `shieldWidth`, `Hud.setSelfHp`), `styles/hud.css` (`.hud-meter-fill--shield` striped), `index.html` (`#shield-fill`), `main.ts`, tests | verified |
| FR-12 | Crit hit-flash/hit-stop accent and a Dawn Bell cooldown readout that omits ammo count | `ui/hud.ts` (`formatWeaponStatus`, cooldown bar), `render/combat.ts` (`CritSparkVisual`, `CRIT_HIT_STOP_MS = 40`), `render/vfx.ts` (`'crit'` group), `game/combat-controller.ts` (`showCritAccent`, 40 ms hit-stop), `game/presentation.ts` (`showCritAccent`/`updateCritAccents`), tests | verified |
| NFR-2 | 1280×720 one-screen four-card Dawn UI with keys `1`–`4`, Tab and Enter | `ui/dawn.ts` (`DAWN_MAX_CARDS`, `dawnKeyLabel`, `pickByDigit`, `data-columns`, `aria-keyshortcuts`), `styles/dawn.css` (960 px panel, four-column grid, reduced-motion), tests | verified |
| NFR-4 | No color-only status, no flashing above 3 Hz, attacker-only hit-stop, terse sentence-case labels | Shape markers (spark diamond, dashed aura ring, ice diamond), 400 ms pulse / 200 ms spark fades, `CRIT_HIT_STOP_MS = 40` only in `handleHitResult`, `Ready`/`Cooling 1.5s` labels, tests | verified |
| AC-9 | Client build succeeds; five visuals and dev commands are verifiable | `bun run verify` exit 0; deterministic geometry + source/CSS assertions in `tests/unit/client-phase5-card-pool.test.ts`; `completeDevCommand('card <id>')` asserted for all 22 shipped cards, including `w_bell`, `shared_warmth` and `second_dawn`; HUD and overlay markup asserted via source checks | verified |

## Evidence paths

- `client/src/render/combat.ts` — pure pulse/crit geometry and the art-independent `BellPulseVisual`/`CritSparkVisual`.
- `client/src/render/actors.ts` / `client/src/render/boss.ts` — frost tint and ice-diamond slowdown markers for regular enemies and the boss.
- `client/src/render/markers.ts` — 80 px pixel-snapped dashed aura ring.
- `client/src/render/vfx.ts` — bell and crit particle groups using the existing manifest, with shape fallback when textures are absent.
- `client/src/game/presentation.ts` — drains confirmed bell pulses, updates slowed actors, aura rings and crit accents in the frame loop.
- `client/src/ui/hud.ts` / `client/src/styles/hud.css` — overshield text/segment and cooldown readiness meter replacing ammo for pulse weapons.
- `client/src/ui/dawn.ts` / `client/src/styles/dawn.css` — four cards, visible digit hints, keyboard mapping and the one-screen grid.
- `client/src/audio/cues.ts` / `client/src/audio/synth.ts` / `client/src/audio/events.ts` — bell and crit cue ids, procedural recipes, exported cue constants.
- `client/src/game/debug-bridge.ts` / `client/src/game/game-types.ts` — shield/aura and slowed telemetry for visual checks.
- `client/src/dev/autocomplete.ts` — unchanged: card suggestions already derive from `CARDS`, so the 22-card pool is covered automatically.
- `tests/unit/client-phase5-card-pool.test.ts` — new 10-test suite for P5.T1–P5.T4 and all 22 card ids.

## Deviations

| File | Reason |
|------|--------|
| `client/index.html` | The overshield fill and cooldown meter need real DOM nodes (`#shield-fill`, `#cooldown-meter`, `#cooldown-fill`) inside the HUD; minimal markup addition. |
| `client/src/main.ts` | Hud construction and the `setSelfHp`/`setAmmo` call sites live here. Added the new element wiring, a `syncAmmo(nowMs)` helper carrying cooldown fields, and the confirmed `bellPulse` chime. |
| `client/src/game/combat-controller.ts` | Crit audio/visual accent, the 40 ms attacker-only hit-stop and the local fire-cue suppression for the cooldown weapon live in the firing/hit path; no alternative hook exists in `Touches`. |
| `client/src/game/game-types.ts` | Optional `shield`/`aura` on `DebugState` and `slowed` on `DebugEnemy` make the new telemetry type-safe without changing wire types. |
| `tests/unit/client-phase5-card-pool.test.ts` | New unit test file outside `Touches` is required to evidence the phase's helpers, CSS, catalog and autocomplete behavior. |

No other files outside `Touches` were modified. `client/src/dev/autocomplete.ts` was in `Touches` but needed no edit.

## Notes

- Task commits (conventional, no amends): `17f0581` — `feat(client): present dawn bell card pool visuals, hud, audio, and dawn overlay`; `9621f11` — `test(client): cover phase 5 card pool presentation and dev completion`.
- This evidence file is intentionally left uncommitted for the primary Conductor state commit, as allowed by the brief.
- Visual verification is deterministic: there is no DOM/jsdom/browser harness in the repo, so rendered elements are checked through pure geometry helpers plus source/CSS assertions, and the production client build must succeed. No screenshot-based E2E run was possible in this environment.
- `?art=off` keeps the pulse ring, slowed markers and aura ring because all three are drawn with `Graphics`; the texture-based particle groups are supplementary.
- No product/design decision was needed; no blockers remain. No subagents, user questions, web access, or git push/merge/rebase/reset/clean/switch/checkout/tag/stash were used.
- No plan, spec, metadata, track registry, review, PR, or product documentation files were modified.

## Primary verification

- **Command:** `bun run verify`
- **Exit code:** `0` (passed on retry 1 after a transient timeout in untouched `tests/integration/night-loop.test.ts`)
- **Summary:** Independently verified typecheck (214 files), oxlint (0 warnings, 0 errors), format check (240 files), Vitest (90 test files, 1,446 tests passed), client Vite build, and server Bun build.
- **Deviations reviewed:** Accepted minimal DOM/HUD wiring in `client/index.html`/`client/src/main.ts`, hit-path crit wiring in `client/src/game/combat-controller.ts`, optional debug telemetry fields in `client/src/game/game-types.ts`, and `tests/unit/client-phase5-card-pool.test.ts`.
- **Result:** verified (checkpoint `fae4158`)
