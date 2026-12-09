# Phase Verification — R1 Review Fixes

- **Track:** 20261209-settings-presets-solo-pause
- **Phase:** R1 — Review Fixes (round 1), findings F-1..F-6 from `review.md`
- **Date:** 2026-12-09
- **Branch:** `t3/conductor-implement-settings-presets-solo-pause`
- **Base:** `7b50d24`
- **Head (code):** `f7abedb` (`fix(settings): address review findings F-1..F-6 (R1)`); this evidence file is committed on top

## Result

**Verified.** All six review findings are fixed at the root cause with regression tests, and the full verification suite passes.

## Commands

| Command | Exit | Result |
|---------|------|--------|
| `bun run verify` | 0 | `bun check -b` clean (260 files), `oxlint` clean, `bun fmt --check` clean (287 files), `vitest run` 116 files / 1659 tests passed, production build (client + server) succeeded |
| `git diff --stat` (pre-commit) | 0 | 8 files changed, 432 insertions, 27 deletions — only the brief's Touches files |

## Per-finding results

| # | Severity | Fix summary | Location | Tests |
|---|----------|-------------|----------|-------|
| F-1 | High | `KeyboardInput.handleKeyDown` ignores Escape auto-repeat (`!event.repeat` guard, still returns for repeats), so a held Escape cannot re-fire `onEscape` or leak past a capture cancel | `client/src/game/input.ts:135` | `tests/unit/client-keybindings.test.ts` — `'fires Escape once per discrete press; auto-repeat never re-fires'` (line 277); `'an Escape-cancel followed by a held-key repeat never fires the menu handler'` (line 694) |
| F-2 | Medium | `SettingsPanel.cancelCapture()` promoted to public with a no-op guard when nothing is capturing; `createApp` disarms all panels via `disarmSettingsCaptures()` in `syncEscMenu`'s hide branch (covers Resume/Leave/restart/lobby-return, which all funnel through it) and where `handleWelcome` hides the lobby section on game start | `client/src/ui/settings.ts:256`; `client/src/app.ts:772`, `client/src/app.ts:955`, `client/src/app.ts:975` | `client-keybindings.test.ts` — `'cancelCapture disarms an armed capture so later keys pass through unswallowed'` (line 665), `'cancelCapture is a no-op when nothing is capturing'` (line 683); `client-app.test.ts` — `'disarms an armed Esc-menu settings capture when Resume hides the menu'`, `'disarms an armed lobby settings capture when a welcome starts the game'` |
| F-3 | Low | `1`, `2`, `3`, and backtick refused at the `normalizeBindingKey` layer via `RESERVED_BINDING_KEYS`; healing drops them and `applyBinding`/capture refuse them. Layer choice verified first: dawn (`client/src/ui/dawn.ts`) and the dev console (`client/src/dev/dom-view.ts`) read raw `KeyboardEvent.key` and never call `normalizeBindingKey`, so they are undisturbed, while capture/heal/`applyBinding` all pass through it | `client/src/settings/settings.ts:63`, `client/src/settings/settings.ts:74-85` | `client-keybindings.test.ts` — `'refuses the reserved dawn/dev keys and drops them from stored bindings'` (line 110), `'refuses the reserved dawn/dev keys'` (line 154, `applyBinding`), `'refuses reserved dawn/dev keys during capture and keeps capturing'` (line 717) |
| F-4 | Low | `formatDownedState`/`formatRevivePrompt` take an optional `interactKeyLabel = 'E'` (mirroring `formatStokePrompt`); `Hud` stores the label, refreshed in `setControlsHint` from healed `bindings.interact` via `formatBindingKeys`, so prompts follow a rebind live (app already calls `setControlsHint` at boot and on settings-store subscribe). No `app-types.ts` change needed | `client/src/ui/hud.ts:224`, `client/src/ui/hud.ts:242`, `client/src/ui/hud.ts:578` | `client-revive-ui.test.ts` — `'names the current interact binding when one is given'` (lines 41, 89); `client-keybindings.test.ts` HUD controls-hint test extended: downed/revive copy shows default `E` before any hint and `F` after `setControlsHint` with `interact: ['f']` |
| F-5 | Low | `healBindings` drops duplicates: a later action falls back only to unclaimed defaults, and if all its defaults are claimed it stays unbound (empty array) instead of duplicating a key. Chosen semantics: heal-time drop (no `rebuildActionMap` change — healed records are unique, so its first-claim-wins ordering is unreachable). Doc comments updated | `client/src/settings/settings.ts:120` | `client-keybindings.test.ts` — `'leaves a later action unbound rather than duplicating a key when all its defaults are claimed'` (line 95) |
| F-6 | Low | `syncEscMenu` force-shows on snapshot pause only when `activePlayerCount === 1` (the same gate `toggleEscMenu` uses for its pause send); otherwise it hides (and disarms captures per F-2). `menu.show(snapshotPaused)` argument unchanged. Stops a co-op dev-pause snapshot trapping the menu open after Resume | `client/src/app.ts:972` | `client-app.test.ts` — `'does not force the Esc menu open for a co-op dev pause, but a solo pause still shows it'`, `'lets Resume close the Esc menu during a co-op dev pause'` |

## Deviations

- **F-3 layer choice (recorded per brief):** refused at `normalizeBindingKey`, not `applyBinding`, because it is the single layer every bind path passes through and the two hard-wired listeners provably never call it.
- **F-5 semantics choice:** heal drops the duplicate and leaves the later action unbound; `KeyboardInput.rebuildActionMap` unchanged.
- **`tests/unit/client-app.test.ts` fixture upgrades (test-only):** added `sendPause` to `FakeConnection`, a fake menu view via `menuFactory` capturing `EscMenuCallbacks`, and a dispatchable fake global `window` for the F-2/F-6 app-level tests (restored in `finally`).
- No changes outside the brief's Touches list; `client/src/app-types.ts` needed no edit.

## Notes

- `bun run verify` passed on the first synchronous run — no retries, no flakes observed.
- F-2's hide-branch disarm is a guarded no-op when nothing is capturing, so calling it on every `syncEscMenu` hide (i.e. per snapshot) does not force panel re-renders.
- F-1 needed no panel-side change: the capture handler already swallows and ignores repeats; the guard closes the leak into `KeyboardInput`.

## Primary Verification

Orchestrator verified on squashed head `fix R1`: `bun run verify` exit 0 on first synchronous run (typecheck/lint/fmt clean, 116 files / 1659 tests, client+server build). Squashed to one commit (branch unpushed).
