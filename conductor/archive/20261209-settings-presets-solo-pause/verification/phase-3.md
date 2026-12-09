# Phase 3 Verification — Settings Surface: Store, Shake, UI Scale, Outlines, Credits

- **Track:** 20261209-settings-presets-solo-pause — Settings, three difficulty presets, and solo pause
- **Phase:** 3 — Settings Surface — Store, Shake, UI Scale, Outlines, Credits
- **Date:** 2026-12-09
- **Branch:** `t3/conductor-implement-settings-presets-solo-pause`
- **Base commit:** `8f1f811cdcb03596294fd98e9da5d56d8a8ce975` (includes phase-1/2 squashed commits, protocol v14)
- **Head commit:** `eb0f149b8dd26daa7a6fbee7ba4c32bb81bb553d`
- **Result:** verified

## Scope delivered

- **P3.T1 (store):** new `client/src/settings/settings.ts` — typed `GameSettings` (shake percent, UI scale, high-contrast outlines, mirrored audio volume), `localStorage` key `emberfall.settings.v1`, defaults (shake 100%, UI scale 1×, outlines off), forgiving per-field healing on load (corrupt JSON, wrong types, unknown fields, older shapes heal only the affected field; valid siblings survive; load never throws, including blocked storage), silent-save persistence, and a `SettingsStore` with change notification. Commit `b6e51fc`.
- **P3.T2 (settings screen):** new `client/src/ui/settings.ts` `SettingsPanel` mounted twice in `app.ts` — on the landing screen (`#lobby-settings-*`) and inside the Esc menu slot (`#esc-settings-*` in `#esc-menu-settings`) — sharing one store so both mounts sync. A `AudioControls` mount (new backward-compatible `initiallyOpen` option) is housed inside each panel as the volume source of truth UI; the existing lobby/HUD audio popovers remain and share the same engine. Static credits (Kenney/Tiny Creatures CC0 art, Kenney CC0 audio) linked from each panel. Commit `4329439` (panel), `ca3aeac` (mounts/markup/styles).
- **P3.T3 (shake):** slider 0–100 stored as percent; `shakeScaleForPercent` maps 0→off, otherwise proportional. Applied live to `ScreenShake` (`setScale`, magnitude multiplied) and to the pure `shakeOffset` helper via a shared `clampShakeScale`. `prefers-reduced-motion` still forces zero shake in both paths regardless of the slider (`effectiveShakeScale`). Commit `8777211`.
- **P3.T4 (UI scale):** options exactly 1×/1.5×/2×, applied live (no reload) by setting `--ui-scale` on `#app`; `.app` re-derives `--text-*`/`--space-*` tokens from it. No `zoom`. Commit `ca3aeac`.
- **P3.T5 (outlines):** pure `enemyOutlineSpec` in `actors.ts` (white 2px ring at radius+2 when enabled, `null` when off); `EnemyVisual` gains an empty-by-default outline child so off is pixel-identical to before. `Game.setHighContrastOutlines` applies live to existing enemies and to new spawns via `entity-sync`. Default off. Commit `ca283e3`.
- **P3.T6 (tests):** `tests/unit/client-settings.test.ts` written test-first (red: module-not-found, exit 1) covering persistence round-trip, corrupt/older-shape healing, blocked storage, store notification, shake/UI-scale/outline apply mappings (including reduced-motion override), `ScreenShake` scaling, and the panel (render, write-back, credits, two-mount sync, housed audio open). Commit `eb0f149`.

Live wiring: `app.ts` creates one `SettingsStore`, mirrors audio settings into it (below), applies UI scale to `#app` on boot and on every change, passes initial `shakeScale`/`highContrastOutlines` into `gameFactory` options, and forwards later changes to the live game via `setShakeScale`/`setHighContrastOutlines` (optional-called so fake games in tests without the methods are tolerated).

## Volume source of truth (decision)

The existing audio store (`emberfall.audio.v1`, owned by the audio engine) stays authoritative for volume. `SettingsStore` mirrors the current audio settings (`mirrorAudioVolume`) on boot and on every audio-engine notification; the settings panel's volume sliders drive the audio engine directly. Both controls therefore always agree, and the settings record's `volume` field is a synced copy, never an independent source.

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| unit (test-first red) | `bunx vitest run tests/unit/client-settings.test.ts` | 1 | Failed as intended before implementation (settings modules not yet written) |
| targeted | `bunx vitest run tests/unit/client-settings.test.ts tests/unit/client-app.test.ts tests/unit/client-audio-ui.test.ts tests/unit/art-actors.test.ts tests/unit/art-vfx.test.ts tests/unit/client-feedback.test.ts` | 0 | 6 files, 75 tests passed |
| verify (attempt 1) | `bun run verify` | 1 | Two type errors in the new test file (`fire` accessed through the structural interface); fixed by returning concrete fake references from the test helper |
| verify (attempt 2) | `bun run verify` | 1 | Formatting failures in `client/index.html` and the new test file; fixed with `bun fmt` |
| verify (attempt 3) | `bun run verify` | 0 | Typecheck (259 files), lint, format check, 115 test files / 1613 tests, client + server build all pass |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| AC-9 | Settings persist across reloads and heal corrupt/older data field-by-field | `client-settings.test.ts`: round-trip save/load; corrupt siblings heal per-field (`uiScale:1.25`→1, `highContrastOutlines:'yes'`→false, volume fields clamped/defaulted) while valid fields survive; older shape (missing fields + unknown legacy keys) loads defaults for missing fields only; corrupt JSON and throwing storage never throw. `emberfall.settings.v1` key in `settings.ts` | verified |
| AC-10 | Shake slider scales trauma shake (0 disables), UI scale 1×/1.5×/2× applies live, outlines default off | `client-settings.test.ts`: `shakeScaleForPercent` 0/50/100→0/0.5/1; `ScreenShake.setScale(0.5)` halves the sampled offset, 0 zeroes it; `effectiveShakeScale(100, reducedMotion)`→0 and `shakeOffset` reduced-motion zero; `uiScaleCssValue` 1/1.5/2→`1`/`1.5`/`2`, invalid→`1`; `applyUiScale` sets `--ui-scale` on the root; `enemyOutlineSpec(false, …)`→`null`, `(true, 12)`→2px white ring at radius 14; `EnemyVisual.hasHighContrastOutline` toggles. Live application in `app.ts` (store subscription → `game.setShakeScale`/`setHighContrastOutlines`, `--ui-scale` on `#app`) | verified |
| AC-12 (Settings reachability) | Settings reachable from landing and from Esc menu / solo pause overlay | `SettingsPanel` mounted at `#lobby-settings-toggle` (landing) and `#esc-settings-toggle` inside `#esc-menu-settings` (Esc menu shell from Phase 2); both mounts share one `SettingsStore` and sync (panel test "syncs a second mount sharing the same store"); app mounts both tolerantly when markup is present. Credits reachable from each panel | verified |

## Evidence paths

- `tests/unit/client-settings.test.ts`
- `client/src/settings/settings.ts` (store + apply mappings)
- `client/src/ui/settings.ts` (panel), `client/src/ui/audio-controls.ts` (`initiallyOpen`), `client/src/ui/menu.ts` (slot comment)
- `client/src/game/feedback.ts` (`clampShakeScale`, scaled `shakeOffset`), `client/src/render/vfx.ts` (`ScreenShake.setScale`)
- `client/src/render/actors.ts` (`enemyOutlineSpec`), `client/src/render/fx.ts` (`EnemyVisual` outline child)
- `client/src/app.ts` (mounts, audio mirror, live apply), `client/index.html` (both mounts' markup), `client/src/styles/settings.css` + `tokens.css`/`base.css` (`--ui-scale`)
- `conductor/tracks/20261209-settings-presets-solo-pause/verification/phase-3.md` (this file)

## Deviations

- `client/index.html` — landing + Esc settings markup and a `settings.css` stylesheet link added (outside Touches; smallest necessary change, mirrors the existing lobby/HUD audio markup pattern).
- `client/src/game/game.ts`, `client/src/game/core-types.ts`, `client/src/game/visuals-types.ts`, `client/src/game/entity-sync.ts` — `shakeScale`/`highContrastOutlines` game options, live setters, spawn-time outline flag (outside Touches; required to apply settings to the live game).
- `client/src/app-types.ts` — `setShakeScale`/`setHighContrastOutlines` added to `GameView` (outside Touches; required to type the app→game live apply).
- `client/src/render/fx.ts` — outline child + toggle on `EnemyVisual` (outside Touches; `actors.ts` holds only the pure spec — the drawing lives with the other enemy visuals).
- `client/src/styles/settings.css` is new (inside Touches via `client/src/styles/*.css`); `tokens.css`/`base.css` gained the `--ui-scale` token and scaled-token overrides (inside Touches).
- No protocol change and no `PROTOCOL_VERSION` bump (still v14), per brief.

## Notes

- Volume decision (see above): audio store authoritative, settings store mirrors. The panel never writes volume into the settings store directly; it drives the audio engine, and the mirror subscription keeps the persisted settings copy in sync.
- The lobby/HUD audio popovers were kept (they are mounted unconditionally in `app.ts` and covered by existing tests/e2e); Settings houses its own always-open sliders bound to the same engine, satisfying "house the existing audio controls inside Settings" without removing the quick-access mounts.
- UI scale scales type/spacing tokens under `.app`; fixed pixel geometry (playfield 1280×720, HUD offsets in px-based tokens) scales only through those tokens, so at 2× some panels may extend past the viewport — accepted per spec/plans (scroll at 2× + browser zoom).
- Phase 4 (key remapping) will extend the same store/panel; unknown stored fields are already ignored by healing, so a future `bindings` field will not break older stored settings. Backwards-forwards: older app reading a newer settings record ignores unknown fields.
- `bun run verify` attempt 1/2 failures were in newly written files only (test typing, formatting) and were fixed in-tree before commit; attempt 3 passed fully on the committed tree (content identical, commits made after).

## Primary Verification (independent re-run, 2026-12-09)

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| verify | `bun run verify` | 0 | typecheck/lint/fmt/unit/build green on head `417a3d1` |

Guard: ok, can_squash true. Deviations (index.html markup, game/render plumbing setters, fx outline child) are minimal and accepted. Phase commits squashed to one by primary.
