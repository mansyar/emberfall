# Review: Settings, three difficulty presets, and solo pause

- **Track:** `20261209-settings-presets-solo-pause`
- **Type:** `feature`
- **Branch:** `t3/conductor-implement-settings-presets-solo-pause`
- **Range:** `257069e4b61ddfdc49a60e1af36feb9713635fb7..26ec7e954b49cea4106a1eb8a74a90b0dcd5088b`
- **Date:** `2026-12-09`
- **Verdict:** `PASS`

## Summary

The track faithfully implements the GDD §14.3 presets (exact math, Blaze-identical, boss HP and dawn heal correctly unscaled), the exactly-one-active solo-pause gate with auto-unpause and frozen-sim/snapshots-flowing semantics, and the localStorage settings store with live-applied shake/UI-scale/outlines/volume, backed by behavioral tests and green primary verification. One High finding (held-Escape auto-repeat leaks past capture cancel and toggles the menu/pause, F-1) blocks; F-2 (capture stays invisibly armed on external panel-hide paths) is Medium. Four Low findings cover bindable reserved keys, stale revive prompts, a corrupt-storage healing contradiction, and a dev-pause Esc-menu trap in co-op. All six are objective, local, and in scope; they go to Review Fixes phase R1, followed by delta re-review.

## Verification

Checks reused from `verification/integrated.md` (primary runs on squashed head `26ec7e9`; no application/test code changed since, only conductor state):

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| test | `bun run verify` (typecheck+lint+fmt+test+build) | pass (known load flakes targeted-green) | `verification/integrated.md` Primary Verification |
| integration | `bun run test:integration` | pass (targeted re-runs) | `verification/integrated.md`, `verification/phase-2.md` |
| e2e smoke | `bun run test:e2e:smoke` (image rebuilt) | pass | `verification/integrated.md` |
| coverage | `bun run test:coverage` | pass — 88.18% stmts / 80.19% branches / 91.45% funcs / 88.11% lines, 1645 tests | `verification/integrated.md` |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 / AC-3 / AC-4 | P1.T1–P1.T4 | `tests/unit/presets.test.ts`, `tests/integration/rooms.test.ts` | covered |
| FR-2 / AC-1 | P1.T3 | `tests/unit/presets.test.ts` (GDD §14.3 table exact) | covered |
| FR-3 / AC-2 | P1.T3 | Blaze golden tests | covered |
| FR-4 / AC-4 | P1.T5–P1.T6 | wire + e2e smoke preset visibility | covered |
| FR-5 / AC-6 | P2.T1–P2.T3 | `tests/integration/solo-pause.test.ts`, e2e solo Esc | covered |
| FR-6 / AC-7 / AC-8 | P2.T2, P2.T4 | `tests/integration/solo-pause.test.ts` | covered |
| FR-7 / AC-9 | P3.T1 (+P4 bindings) | `tests/unit/client-settings.test.ts`, `client-keybindings.test.ts` | covered modulo F-5 |
| FR-8 / AC-10 | P3.T2–P3.T5 | apply-mapping + panel tests | covered |
| FR-9 / AC-11 | P4.T1–P4.T4 | `tests/unit/client-keybindings.test.ts` | partial — F-1…F-4 |
| FR-10 / AC-12 | P2.T3, P3.T2, P4.T2 | panel mounts + two-mount sync test, e2e Esc paths | covered |
| NFR-1…NFR-6 / AC-13 | P1.T2, P2.T1, P4.T5 | codec/fixtures, integrated verification | covered |

## Findings

### Critical

- <none>

### High

- **F-1 — Held Escape auto-repeat toggles the menu / leaks past capture cancel**
  - **File:** `client/src/game/input.ts:131-133`; interaction with `client/src/ui/settings.ts:255-272`
  - **What:** `KeyboardInput.handleKeyDown` fires `onEscape` on every Escape keydown with no `event.repeat` guard (dash/help-ping at lines 157–162 do guard). In capture, the first Escape cancels and disarms; subsequent auto-repeat Escapes fall through the disarmed capture handler to `KeyboardInput` and toggle the Esc menu / send pause intent.
  - **Why:** Holding Escape flickers the menu and spams solo pause/unpause; in capture it violates AC-11's "Esc cancels capture without opening the menu" for the held case (spec edge case line 118).
  - **Fix:** Ignore repeats for Escape in `handleKeyDown` (`if (event.key === 'Escape' && !event.repeat)`), which also covers the capture-cancel leak. Tests: repeat Escape does not re-fire `onEscape`; capture Escape followed by repeat Escape does not open the menu.
  - **Requirement:** FR-9, AC-11
  - **Test gap:** `client-keybindings.test.ts:570` covers repeat for bindable keys only.

### Medium

- **F-2 — Capture stays armed when the panel is hidden by an external path**
  - **File:** `client/src/ui/settings.ts:335-343` (disarm only on panel-toggle close); external hides at `client/src/app.ts:959-965` (`closeEscMenu`/Resume), `client/src/app.ts:998-1009` (`leaveRoom`), lobby→game start transition
  - **What:** Clicking Resume/Leave or starting a game hides the surface without disarming; the window capture listener stays armed invisibly and the next keypress anywhere is swallowed and bound. E.g. arm a bind on landing, click Start, press W → W binds instead of moving, with no visible capture UI.
  - **Why:** Silent mis-binding and swallowed gameplay input; violates FR-9/AC-11 capture semantics.
  - **Fix:** Expose a public disarm (promote `cancelCapture()` at `settings.ts:249`) and call it from `syncEscMenu` when hiding the menu and when the lobby section hides on game start. Test: arm capture, hide externally, press a key → no binding change, key not swallowed.
  - **Requirement:** FR-9/AC-11, FR-10
  - **Test gap:** `client-keybindings.test.ts:628` covers panel-toggle close only.

### Low

- **F-3 — Fixed keys 1/2/3 and backtick are bindable**
  - **File:** `client/src/settings/settings.ts:63-79`, `client/src/settings/settings.ts:181-199`
  - **What:** `normalizeBindingKey` refuses only Escape/Unidentified/empty and `applyBinding` checks conflicts only among bindable actions, so dash can bind to `1` (also picks a dawn card) or backtick (also toggles the dev console in dev builds).
  - **Why:** FR-9 says dawn 1/2/3 and the dev-console backtick stay fixed; double-firing keys confuse input.
  - **Fix:** Refuse `1`, `2`, `3`, `` ` `` as binds with a `refused` result (choose the layer that doesn't disturb dawn/dev listeners; verify their independence). Test each reserved key refused.
  - **Requirement:** FR-9
  - **Test gap:** No test binds a reserved key.

- **F-4 — Revive HUD prompts still hardcode "E" after interact is rebound**
  - **File:** `client/src/ui/hud.ts:232`, `hud.ts:245`, `hud.ts:247`
  - **What:** The controls hint follows bindings, but downed/revive prompts still say "hold E"; after rebinding interact (e.g. to F) they misdirect the player.
  - **Why:** FR-9 HUD-hint requirement only partially met in practice; noted in Phase 4 evidence.
  - **Fix:** Thread the interact binding label into the revive/downed prompt formatting the same way `setControlsHint` does, defaulting to E. Test prompts under a rebound interact key.
  - **Requirement:** FR-9, AC-11
  - **Test gap:** No test renders revive prompts under a rebound interact key.

- **F-5 — `healBindings` pathological fallback contradicts its no-duplicate guarantee**
  - **File:** `client/src/settings/settings.ts:121-128` vs doc at `settings.ts:98-99`
  - **What:** With corrupt storage where an earlier action claims all of a later action's defaults, the later action falls back to full defaults, duplicating a key across actions; `rebuildActionMap` (later-action-wins) then deadens the earlier action's custom key in gameplay while the panel still shows it. Reachable only via corrupt storage.
  - **Why:** FR-7 healing should never yield a self-contradictory record.
  - **Fix:** Make the layers consistent — preferably drop the duplicate from the later action (or first-action-wins in `rebuildActionMap` to match claim order) — and correct the doc. Test the all-defaults-claimed corrupt case.
  - **Requirement:** FR-7, FR-9
  - **Test gap:** No pathological-duplicate healing test.

- **F-6 — Co-op dev-pause makes the Esc menu undismissable**
  - **File:** `client/src/app.ts:948-965`
  - **What:** With a dev-console pause active in co-op, Esc-toggle and Resume call `closeEscMenu`, but `syncEscMenu` immediately re-shows the menu because `snapshotPaused` is still true and the server no-ops co-op unpause; only the dev console can unpause. Dev-only path; server NFR-5 behavior unchanged.
  - **Why:** Trapped menu state in dev builds.
  - **Fix:** When the room is not solo-pausable, don't force-show the menu from `snapshotPaused` alone (gate on the same exactly-one-active check as `toggleEscMenu`), or dismiss locally until the next snapshot transition. Test with `snapshotPaused=true` and two active players.
  - **Requirement:** FR-5 interaction with NFR-5
  - **Test gap:** No dev-pause × Esc-menu co-op test.

## Overrides

- <none>

## Plan compliance

All four phases verified with checkpoints and evidence; 57/57 tasks checked. Deviations are documented in phase evidence (index markup, connection/app-types/plumbing setters, render outline child, fuzz-fixture literals). One documentation mismatch noted by the reviewer (not a finding): `verification/phase-1.md:75` says the scripted night-1 opening pack "is not scaled," but its HP is scaled via `spawnEnemy`→`createEnemy` (`server/src/sim/enemies.ts:59,161-163`); only its count is fixed. This matches FR-2 (scaling applies to all non-boss enemy HP); the phase-1 note is the error. `createWorld` always overriding caller-supplied light shrink is a behavior-preserving deviation (Blaze equals the LIGHT default).

## Out of scope

- The phase-1 evidence note correction (above) — documentation only; may be folded into R1 evidence if touched, otherwise a future cleanup.
- `.settings-credits p` descendant selector (`client/src/styles/settings.css:130`) — arguable style point, not raised as a finding.

## Debt

- <none — F-1…F-6 fixed in R1 (`dc53be8`, delta re-review confirmed each fixed with behavioral tests); F-7/F-8 (Low, from delta re-review) fixed in R2 fast path (`d26366b`)>

### Round 2 delta findings (fixed in R2)

- **F-7 — Blank interact label when heal leaves `interact` unbound** (`client/src/ui/hud.ts` `setControlsHint`, `client/src/app.ts` stoke prompt): prompts rendered "hold  beside you". Fixed with `|| 'your interact key'` fallback; test in `client-keybindings.test.ts`.
- **F-8 — Co-op Esc could not open the menu during a dev pause** (`client/src/app.ts` `toggleEscMenu`): close-intent now gated like the force-show (`snapshotPaused && activePlayerCount === 1`); test in `client-app.test.ts`.

## Doc sync

`updated` — product/guidelines/tech-stack needed no changes (already describe presets/solo pause; no stale protocol version). README "Limits in M1b" bullets falsified by this track ("No difficulty presets", "No settings") updated in the post-review sync commit. Other pre-existing staleness in that section (Gaunt/audio/reconnect lines from earlier tracks) left untouched as out of scope.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | BLOCK | 0 | 1 | 1 | 4 | 0 |
| 2 (delta re-review of R1) | PASS | 0 | 0 | 0 | 2 (F-7, F-8 new) | F-1…F-6 all fixed; F-7/F-8 fixed in R2 fast path, `bun run verify` exit 0 (1660 tests) |
