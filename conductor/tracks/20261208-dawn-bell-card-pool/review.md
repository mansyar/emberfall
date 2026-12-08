# Review: Dawn Bell and the full ~22-card pool

- **Track:** `20261208-dawn-bell-card-pool`
- **Type:** `feature`
- **Branch:** `feat/20261208-dawn-bell-card-pool`
- **Range:** `102c2c7ab605df8c02b959b77e6eb198d7f40c57..59c0e46`
- **Date:** `2026-12-08T14:35:00+11:00`
- **Verdict:** `PASS`

## Summary

The track delivers the complete 6-weapon / 22-card catalog, `computeStats` extensions, wire protocol v10, server simulation (Dawn Bell pulse & slow, crit validation, Kind Hands revive speed & overshield, Ember Pact HP clamp, Second Dawn 4-card offers), and accessible Canvas/DOM/Web Audio presentation. Round 1 flagged 5 High, 2 Medium, and 1 Low findings (`F1`–`F8`); Phase R1 (`59c0e46`) resolved every finding at root cause with regression tests, and Round 2 delta re-review confirmed `PASS` with zero remaining findings.

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| static | `bun check -b && bun lint && bun fmt --check && bun run build` | pass | `verification/integrated.md` (reused from `45a9551`) |
| unit & integration | `bun run test` | pass | `verification/integrated.md` (90 files / 1,446 tests) |
| coverage | `bun run test:coverage` | pass | `verification/integrated.md` (93.41% stmts / 86.29% branches) |
| e2e | `bun run test:e2e:smoke` | pass | `verification/integrated.md` (8 specs / 14 Playwright tests) |
| smoke | `bun run smoke` | pass | `verification/integrated.md` (`/health` 200) |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P1.T1, P1.T2 | `tests/unit/content.test.ts` | covered |
| FR-2 | P1.T2 | `tests/unit/content.test.ts` | partial (F2) |
| FR-3 | P1.T3 | `tests/unit/loadout.test.ts` | covered |
| FR-4 | P2.T1, P2.T2 | `tests/unit/protocol.test.ts` | partial (F6) |
| FR-5 | P3.T1, P4.T1 | `tests/unit/phase-3-cards.test.ts`, `tests/integration/phase-3-cards.test.ts` | covered (F8) |
| FR-6 | P3.T2, P4.T2 | `tests/unit/phase-3-cards.test.ts`, `tests/unit/client-phase4-cards.test.ts` | partial (F3) |
| FR-7 | P3.T3, P4.T3 | `tests/unit/phase-3-cards.test.ts`, `tests/unit/client-phase4-cards.test.ts` | partial (F1) |
| FR-8 | P4.T4 | `tests/unit/client-phase4-cards.test.ts` | covered (F7) |
| FR-9 | P1.T3, P3.T4, P4.T4 | `tests/unit/loadout.test.ts`, `tests/unit/phase-3-cards.test.ts` | covered |
| FR-10 | P3.T4, P5.T3 | `tests/unit/phase-3-cards.test.ts`, `tests/unit/client-phase5-card-pool.test.ts` | covered |
| FR-11 | P5.T1, P5.T2, P5.T4 | `tests/unit/client-phase5-card-pool.test.ts` | partial (F4, F5) |
| FR-12 | P3.T4, P5.T4 | `tests/unit/phase-3-cards.test.ts`, `tests/unit/client-phase5-card-pool.test.ts` | covered |
| NFR-1 | P2.T1, P2.T3 | `tests/unit/snapshot-budget.test.ts` (1,270 B) | covered |
| NFR-2 | P5.T1–P5.T3 | `tests/unit/client-phase5-card-pool.test.ts` | partial (F5) |
| NFR-3 | P6.T2 | `bun run test:coverage` (93.41% / 86.29% / 96.63% / 93.38%) | covered |
| NFR-4 | P5.T4 | Zero new runtime dependencies | covered |
| AC-1..AC-9 | P1–P6 | Unit, integration, E2E, build | partial (F1, F3, F4, F5, F6) |

## Findings

### Critical

- none

### High

- **F1 — Reviver never receives Kind Hands overshield on client**
  - **File:** `client/src/main.ts:301-311`
  - **What:** `onReviveBurst` ignores `message.shield` when `message.byId === playerId`.
  - **Why:** The server sends `RevivedMessage` only to the target and `ReviveBurstMessage` with the reviver's shield to the room; ignoring it leaves the reviver with 0 local shield and `sendState()` overwrites the server mirror to 0 within 50 ms.
  - **Fix:** Add `game.applyReviverShield(shield)` calling `grantShield(this.health, shield, this.stats.maxHp)`, invoke it in `onReviveBurst` when `message.byId === playerId && message.shield > 0`, and refresh `hud.setSelfHp(...)`.
  - **Requirement:** FR-7, AC-6
  - **Test gap:** Add unit test covering `applyReviverShield` / reviver shield retention after `reviveBurst`.

- **F2 — Deep Pockets never updates client magazine size without a weapon swap**
  - **File:** `client/src/game/run-controller.ts:159-187`
  - **What:** `applyLoadout` recomputes `self.stats.magazineSize` but never updates `self.ammo` when `self.activeWeapon.id === weapon.id`.
  - **Why:** `self.ammo.magazineSize` stays stuck at base weapon capacity across reloads and dawn resets.
  - **Fix:** After recomputing `self.stats` in `applyLoadout`, call `self.ammo = equipWeapon(self.ammo, { id: self.stats.weaponId, magazineSize: self.stats.magazineSize })`.
  - **Requirement:** FR-2, FR-3, AC-2
  - **Test gap:** Add unit test verifying `applyLoadout` updates `ammo.magazineSize` when `deep_pockets` is picked without swapping weapons.

- **F3 — Ember Sight never crits on server-resolved Flame Wand / Dawn Bell hits and `acceptHit` allows `pulse` hits**
  - **File:** `server/src/sim/combat.ts:280,492,604`
  - **What:** `resolveConeShot` and `resolveBellPulse` do not roll `stats.critChance` / `stats.critMultiplier`; `acceptHit` rejects `'cone'` but not `'pulse'`.
  - **Why:** Flame Wand and Dawn Bell can never crit (violating FR-6), and forged `hit` frames while holding Dawn Bell bypass `resolveBellPulse`.
  - **Fix:** Roll crits via `world.random() < stats.critChance` in `resolveConeShot` and `resolveBellPulse` (multiplying direct damage by `stats.critMultiplier`, never Burn DoT); reject `stats.weaponKind === 'pulse'` alongside `'cone'` in `acceptHit`.
  - **Requirement:** FR-6, AC-5
  - **Test gap:** Add server tests for `ember_sight` crits in `resolveConeShot` / `resolveBellPulse` and `acceptHit` rejection for `pulse`.

- **F4 — Dawn Bell HUD cooldown bar stuck at 100%**
  - **File:** `client/src/main.ts:126-136` & `client/src/ui/hud.ts:139-151`
  - **What:** `syncAmmo` passes `status.progress` (`reloadProgress`, always `0` for cooldown weapons) instead of `status.cooldownProgress` into `hud.setAmmo(...)`, and `formatWeaponStatus` reads `status.progress`.
  - **Why:** `#cooldown-fill` width stays `100%` throughout the 6 s cooldown.
  - **Fix:** Pass `progress: isCooldownWeapon(status) ? status.cooldownProgress : status.progress` in `syncAmmo` (and/or read `status.cooldownProgress ?? status.progress` in `formatWeaponStatus`).
  - **Requirement:** FR-11, AC-9
  - **Test gap:** Add unit test verifying `getAmmoStatus` → `formatWeaponStatus` produces draining/filling bar widths during Dawn Bell cooldown.

- **F5 — Overshield HUD bar clipped invisible and flickers at 20 Hz**
  - **File:** `client/src/main.ts:749` & `client/src/styles/hud.css:167-197`
  - **What:** `sendState()` calls `hud.setSelfHp` without `health.shield ?? 0` (20 Hz flicker); `.hud-meter` clips `#shield-fill` vertically below `#hp-fill`; `.hud-meter-fill--shield` gradient stops collapse the dark stripe to 0 px.
  - **Why:** Overshield bar is invisible and `+shield` readout flickers at 20 Hz (violating NFR-2's `<= 3 Hz` rule).
  - **Fix:** Pass `health.shield ?? 0` in `sendState()`; position `.hud-meter-fill--shield` absolutely inside `position: relative` `.hud-meter` (aligned right/top), and fix gradient stops (`transparent 0, transparent 4px, var(--color-night) 4px, var(--color-night) 6px`).
  - **Requirement:** FR-11, NFR-2, AC-9
  - **Test gap:** Add unit tests covering `sendState` shield preservation and `.hud-meter-fill--shield` positioning/gradient CSS.

### Medium

- **F6 — `encodeMessage` omits bounds validation on `reviveBurst.shield`**
  - **File:** `shared/src/codec.ts:811-815`
  - **What:** `assertHpFields` validates `shield` for `state`, `snapshot`, and `revived`, but not `reviveBurst`.
  - **Why:** Out-of-range `reviveBurst.shield` encodes without throwing and fails on decode.
  - **Fix:** Validate `assertIntInRange(message.shield, 0, MAX_HP, 'shield')` for `reviveBurst` in `assertHpFields`.
  - **Requirement:** FR-4, AC-3
  - **Test gap:** Add protocol test asserting `encodeMessage` rejects out-of-range `reviveBurst.shield`.

- **F7 — Local Shared Warmth aura ring stays visible while downed**
  - **File:** `client/src/game/presentation.ts:153`
  - **What:** `updateAuraRings` draws the local 80 px ring without checking `!self.health.downed`.
  - **Why:** Downed wisps do not project the healing aura.
  - **Fix:** Guard line 153 with `&& !self.health.downed`.
  - **Requirement:** FR-8, FR-11
  - **Test gap:** Add unit test verifying downed local player hides the aura ring.

### Low

- **F8 — `resolveBellPulse` has zero WebSocket jitter tolerance**
  - **File:** `server/src/sim/combat.ts:586-590`
  - **What:** Enforces exact `Math.floor(1000 / Math.max(ceiling, 0.001))` with no jitter margin.
  - **Why:** Normal 10–30 ms arrival jitter while holding fire inside light can silently drop a valid pulse.
  - **Fix:** Apply a small jitter grace (e.g., `ceiling * 1.05` or 50 ms grace) matching `resolveConeShot`'s jitter-tolerant pattern.
  - **Requirement:** FR-5
  - **Test gap:** Add unit test verifying small arrival jitter (~30 ms) is accepted while obvious spam is still rejected.

## Overrides

- none

## Plan compliance

All 6 planned phases (`921e13e`, `552ebcc`, `cefa594`, `a2079af`, `fae4158`, `45a9551`) and 23 tasks were executed, verified, and checkpointed in order with `verification/integrated.md` recorded.

## Out of scope

- none

## Debt

- none

## Doc sync

`none` — all Phase R1 fixes aligned implementation with the approved spec without changing product, tech-stack, or guideline contracts.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | BLOCK | 0 | 5 | 2 | 1 | 0 |
| 2 | PASS | 0 | 0 | 0 | 0 | 8 |
