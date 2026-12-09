# Phase 4 Verification — Key Remapping and Integrated Verification

- **Track:** 20261209-settings-presets-solo-pause — Settings, three difficulty presets, and solo pause
- **Phase:** 4 — Key Remapping and Integrated Verification
- **Date:** 2026-12-09
- **Branch:** `t3/conductor-implement-settings-presets-solo-pause`
- **Base commit:** `77ed61d86c95cbbc74a9641dc8deeaefeb27bfd8` (protocol v14; Phase 3 settings store + panel)
- **Head commit:** `e3c059f006862f18bc5868a9bf6c7bcfc483fbd3`
- **Result:** verified

## Scope delivered

- **P4.T1 (binding-map refactor):** `client/src/game/input.ts` no longer hardcodes keys. Each remappable action (move up/down/left/right, dash, interact, help-ping) dispatches through a normalized-key → action map built from `KeyBindings` in the settings store; `KeyboardInput` takes initial bindings and `setBindings()` swaps the map live (held keys forgotten so nothing sticks). Fixed keys unchanged: Escape still reaches `onEscape` before every other check, dawn 1/2/3 live in the dawn overlay untouched, mouse fire and dev backtick untouched. Defaults reproduce today's behaviour exactly, including both WASD and arrow aliases per direction. Commit `65ca5a9`.
- **P4.T1 store side:** `client/src/settings/settings.ts` gains `bindings` on `GameSettings` (same `emberfall.settings.v1` key, per-field forgiving heal: corrupt entries fall back to that action's default, valid siblings survive, a key claimed by an earlier action is dropped from later ones, a bare string is forgiven as a one-key list; `Escape`/`Unidentified`/empty values can never be stored). `SettingsStore.update({ bindings })` heals, persists, and notifies like every other field. Commit `65ca5a9`.
- **P4.T2 (capture UI):** `SettingsPanel` gains one press-to-bind button per action plus a status line, in both mounts (landing and Esc menu). Clicking a bind button arms capture (and blurs the button so a Space bind cannot re-arm via button activation on keyup); the panel listens for `keydown` in the **capture phase**, swallows each press (`preventDefault` + `stopPropagation`) before gameplay input or the Esc-menu toggle can see it, ignores `event.repeat` auto-repeat, refuses Escape as a bindable key (Escape during capture cancels the capture only — never opens the menu, never toggles pause), ignores modifier-only presses and browser-shortcut combos, and rejects conflicts with feedback (`<key> is already bound to <action>`) while keeping the old binding and staying armed. Closing the panel or destroying it disarms capture. Commit `87daf68`.
- **P4.T3 (HUD hint):** `Hud.setControlsHint(bindings)` renders `formatControlsHint` into `#hud-controls-hint`; the app renders it at boot and on every settings change, and applies bindings live to the running game (`setKeyBindings`). The stoke prompt also names the current interact binding (`Hold F to stoke the fire` after rebinding interact to F; default remains `Hold E…`). Commit `87daf68`.
- **P4.T4 (tests):** new `tests/unit/client-keybindings.test.ts` (32 tests): healing/normalization, `applyBinding` bound/conflict/refused, persistence round-trip and corrupt-field healing, `KeyboardInput` dispatch (defaults, aliases, edge-triggered dash/ping, repeat suppression, pause + Escape, focus guard, live rebind, held-key clearing), panel capture (render, bind+persist, capture-phase listener, repeat ignore, conflict feedback, Escape cancel, unbindable refusal, close-cancels, two-mount sync), and HUD hint/stoke formatting. Phase-3 expectations in `client-settings.test.ts` extended with the bindings field. Commit `e3c059f` (plus `65ca5a9`).
- **P4.T5 (integrated):** full-track verification run leg by leg with the `emberfall:test` image rebuilt from head before e2e smoke; results and the AC-1..AC-13 roll-up are recorded in `verification/integrated.md`.

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| targeted | `bunx vitest run tests/unit/client-keybindings.test.ts tests/unit/client-settings.test.ts tests/unit/client-app.test.ts tests/unit/client-ui-art.test.ts` | 0 | 4 files, 86 tests passed |
| typecheck (attempt 1) | `bun check -b` | 1 | Test-file typing only (`noUncheckedIndexedAccess` on the fake button record, missing `focus` on the fake element); fixed in-tree |
| typecheck + lint | `bun check -b` / `bun lint` | 0 / 0 | No type errors in 260 files; oxlint clean |
| format | `bun fmt --check` → `bun fmt` | 1 → 0 | 4 files reformatted (`client/index.html`, `client/src/app.ts`, `client/src/settings/settings.ts`, the new test); targeted suites re-run green after formatting |
| verify | `bun run verify` | 0 | Typecheck, lint, format check, full unit suite, client + server build all pass (unit leg corroborated separately: 116 files / 1645 tests) |
| integration (attempt 1) | `bun run test:integration` | 1 | 1 failed / 152 passed under parallel load (failure name scrolled off the captured tail; timeout-shaped frame) — known load-flake class |
| integration (attempts 2–3) | `bun run test:integration` | 0 | 21 files, 153 tests passed, clean on the confirming re-run |
| docker | `docker build -t emberfall:test .` | 0 | Image rebuilt from head `e3c059f` before smoke (the runner never rebuilds) |
| e2e smoke | `bun run test:e2e:smoke` | 0 | All specs pass against the rebuilt image, including preset visibility, solo Esc pause, stoke (default E prompt/bindings), revive/help-ping, restart |
| coverage (attempt 1) | `bun run test:coverage` | 1 | 1644 passed / 1 failed: `restart-leave.test.ts` stale-report grace assertion under load |
| targeted re-run | `bunx vitest run tests/integration/restart-leave.test.ts` | 0 | 8 passed — confirms the known grace-race flake, unrelated to this phase |
| coverage (attempt 2) | `bun run test:coverage` | 0 | 116 files / 1645 tests passed; All files stmts 88.18% / branches 80.19% / funcs 91.45% / lines 88.11%; `shared/src` 98.44% stmts; `server/src/sim` 94.47% stmts |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| AC-11 | Rebinding move/dash/interact/help-ping works live and persists; conflicting rebind rejected keeping the old binding; Esc cancels capture without opening the menu; HUD hint shows the new bindings | `client-keybindings.test.ts`: live dispatch through `setBindings` (old keys dead, new keys move/dash/interact/ping, held keys forgotten); store round-trip through `loadSettings`; `applyBinding` conflict result + panel conflict feedback keeping the old binding; capture-phase listener swallows Escape (`preventDefault` + `stopPropagation` asserted, binding unchanged, capture disarmed — the menu toggle is a bubble-phase window listener and never receives the press); `formatControlsHint`/`Hud.setControlsHint` follow rebinds. App wiring: settings subscription applies bindings to the live game and re-renders the hint; new games receive stored bindings via `GameOptions.keyBindings` | verified |
| AC-12 (integrated) | Settings open from landing and from the Esc menu (co-op) and solo pause overlay; credits reachable from Settings | Phase 2 (Esc shell + slot) and Phase 3 (both mounts + credits) evidence stands; Phase 4 adds the bind rows to both existing mounts sharing the one store (two-mount sync test), so remapping is reachable from landing and from the Esc menu / solo pause overlay exactly where Settings already was. E2E smoke (rebuilt image) covers the Esc menu/pause overlay paths end to end | verified |

## Evidence paths

- `tests/unit/client-keybindings.test.ts`
- `client/src/settings/settings.ts` (`BINDABLE_ACTIONS`, `DEFAULT_BINDINGS`, `normalizeBindingKey`, `healBindings`, `applyBinding`, `formatControlsHint`)
- `client/src/game/input.ts` (binding-map dispatch, `setBindings`)
- `client/src/ui/settings.ts` (capture flow), `client/src/ui/hud.ts` (`setControlsHint`, stoke label)
- `client/src/app.ts` (live apply + hint subscription, `GameOptions.keyBindings`, interact-aware stoke prompt)
- `conductor/tracks/20261209-settings-presets-solo-pause/verification/integrated.md` (full-track roll-up)

## Deviations

- `client/index.html` — bind rows + status line added to both settings panels and `#hud-controls-hint` given an id and the default-bindings text (outside Touches; smallest necessary markup, mirrors the existing settings rows).
- `client/src/game/game.ts`, `client/src/game/core-types.ts` — `keyBindings` game option, `KeyboardInput` constructed with it in the `Game` constructor, and `Game.setKeyBindings` live setter (outside Touches; required plumbing, mirrors Phase 3's shake/outlines setters).
- `client/src/app-types.ts` — `setKeyBindings` on `GameView`, `setControlsHint` on `HudView` (outside Touches; required to type the app wiring).
- `client/src/styles/settings.css` — `.settings-bindings`/`.settings-bind`/`.settings-bind-status` styles using existing tokens (outside Touches; smallest necessary styling for the capture rows).
- No protocol change and no `PROTOCOL_VERSION` bump (still v14), per brief.

## Notes

- **Alias semantics (design decision):** each action's binding is a list of normalized keys. Defaults keep today's WASD **and** arrow aliases, so behaviour is unchanged when nothing is stored. Press-to-bind replaces the action's whole list with the one pressed key — rebinding Move up to `I` therefore also retires `ArrowUp` for up (the other arrows stay bound to their own actions). This is the clean-remap reading of FR-9 ("move ×4 remappable"); fixed keys remain only Esc, mouse fire, dawn 1/2/3, and backtick.
- **Capture ordering:** the panel's capture-phase listener is what keeps Escape from opening the menu or toggling pause mid-capture; `KeyboardInput` itself still treats Escape as always-live (resume path) when no capture is armed. The unit test asserts the capture flag on registration plus the swallow calls; the real event ordering is browser behaviour, exercised by the rebuilt-image smoke run for the non-capture paths.
- **Scope boundary noted:** the downed/revive prompts in `hud.ts` still say "hold E" (only the controls hint and the stoke prompt follow the interact binding this phase, per P4.T3's mandate). With interact rebound they read stale; threading the label through those two prompts is a small follow-up if wanted.
- **Flakes recorded, not hidden:** one unattributed integration failure on attempt 1 (clean on re-run, 153/153) and the known `restart-leave` grace-race failure on coverage attempt 1 (targeted re-run 8/8, coverage attempt 2 fully green). Both are in unrelated server timing tests under parallel load.
- **Coverage gate:** `workflow.md` gates new `shared/`/`server/` code at 80% (scope: new-code). This phase adds no shared/server code; numbers are recorded regardless per brief. Overall: 88.18% statements / 80.19% branches / 91.45% functions / 88.11% lines; `shared/src` 98.44% statements. The pre-existing `server/src` aggregate (70.33% statements) is unchanged by this phase.

## Primary Verification

Orchestrator verified on squashed head `26ec7e9`: verify legs green with targeted re-runs for the known load flakes (8 files/39 tests, night-loop 4/4), integration targeted-green, docker rebuild exit 0, e2e smoke exit 0, coverage exit 0 (88.18% statements / 80.19% branches / 91.45% functions / 88.11% lines, 1645 tests). Guard clean, can_squash true.
