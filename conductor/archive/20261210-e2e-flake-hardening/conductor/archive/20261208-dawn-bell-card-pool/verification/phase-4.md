# Phase 4 Verification — Client Card Behavior — Dawn Bell, Split Shot, Ember Sight, Kind Hands & Shared Warmth

- **Track:** 20261208-dawn-bell-card-pool — Dawn Bell and the full ~22-card pool
- **Phase:** 4 — Client Card Behavior — Dawn Bell, Split Shot, Ember Sight, Kind Hands & Shared Warmth
- **Date:** 2026-12-08
- **Branch:** `feat/20261208-dawn-bell-card-pool`
- **Base commit:** `4e012ee103e5eb26b192b00ab788091e22eb8da9`
- **Head commit:** `e50692bc15df6801b2cdcc926719c12e184fe76e`
- **Result:** **verified**

## Commands

| Layer | Command | Exit | Summary |
|-------|---------|------|---------|
| repo | `bun check -b` (first reconnaissance) | 1 | `isCooldownWeapon` received a number instead of ammo state; `RoomPlayer` has no `loadout`/`weaponId`. |
| repo | `bun check -b` (after fixes) | 0 | No type errors in 212 files. |
| client/unit | `bun run test tests/unit/client-phase4-cards.test.ts tests/unit/client-revive.test.ts` (first run) | 1 | 6 failures: pellet angle uniqueness, cone burst field, missing `latestBoss` harness field, shield arithmetic expectation, and two aura expectations. |
| client/unit | `bun run test tests/unit/client-phase4-cards.test.ts tests/unit/client-revive.test.ts` (second run) | 1 | 1 failure: an out-of-range aura expectation counted an in-range holder. |
| client/unit | `bun run test tests/unit/client-phase4-cards.test.ts tests/unit/client-revive.test.ts` | 0 | 35 pass / 0 fail. |
| repo | `bun run test` (first run) | 1 | 12 failures: codec decode emitted `aura: false` on every player, breaking exact round-trip fixtures and the snapshot byte-count assertion. |
| repo | `bun run test` | 0 | 89 test files / 1,436 tests passed. |
| repo | `bun fmt --check` | 1 | 4 files needed formatting. |
| repo | `bun fmt client/src/game/combat-controller.ts client/src/game/game.ts client/src/game/health.ts tests/unit/client-phase4-cards.test.ts` | 0 | Formatted 4 files. |
| repo | `bun lint` | 0 | oxlint clean. |
| repo | `bun run verify` (first attempt) | 1 | Typecheck found `LocalShot` has no `seq`; fixed the test to read `shot.projectile.seq`. |
| repo | `bun run verify` | 0 | Typecheck (213 files), oxlint clean, format check (239 files), 89 test files / 1,436 tests passed, client Vite build and server Bun build succeeded. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|----|-----------|----------|--------|
| FR-5 / AC-4 | Dawn Bell fires on its own 6 s cooldown with fire-rate and light-scaled cadence; `bellPulse` heals the holder and allies in radius | `client/src/game/ammo.ts` (`isCooldownWeapon`, `fireCooldownMs`, `cooldownStatus`), `client/src/game/combat-controller.ts` (cooldown branch, no ammo consumption), `client/src/game/game.ts` (`handleBellPulse`), `client/src/main.ts`, `server/src/server.ts` (`broadcastBellPulse`), `tests/unit/client-phase4-cards.test.ts`, `tests/unit/protocol.test.ts` (aura/bit round-trip) | verified |
| FR-6 / AC-5 | Split Shot fires one projectile per pellet, Flame Wand uses a stats-driven cone, and Ember Sight rolls one crit per direct hit without critting Burn DoT | `client/src/game/combat-controller.ts` (pellet loop, `critFeedback` in `advance`), `client/src/game/projectiles.ts`, `client/src/game/feedback.ts`, `server/src/sim/combat.ts` (crit-aware validation), `tests/unit/client-phase4-cards.test.ts` | verified |
| FR-7 / AC-6 | Kind Hands shortens the revive channel additively with Last Ember and grants a 5 s 25%-max-HP overshield that absorbs damage before HP and clears on expiry/down | `client/src/game/revive.ts` (`reviveSpeedMultiplier`, divided channel duration), `client/src/game/simulation-controller.ts`, `client/src/game/health.ts` (`grantShield`, `applyDamage`, `stepShield`, `clearShield`), `client/src/game/combat-controller.ts`, `server/src/sim/revive.ts`, `tests/unit/client-phase4-cards.test.ts`, `tests/unit/client-revive.test.ts` | verified |
| FR-8 / AC-7 | Shared Warmth heals the holder +1 HP/s anywhere and each distinct living holder within 80 px adds +1 HP/s | `client/src/game/health.ts` (`auraRegenPerSecond`, `stepRegen`), `client/src/game/simulation-controller.ts`, `shared/src/protocol.ts` + `shared/src/codec.ts` (`aura` snapshot bit), `server/src/server.ts`, `tests/unit/client-phase4-cards.test.ts` | verified |
| FR-9 | Ember Pact clamps current HP (and overshield) to the reduced max HP on loadout update | `client/src/game/run-controller.ts` (`applyLoadout`), `client/src/game/health.ts` (`clampShield`, `healBy`, `reviveAt`), `tests/unit/client-phase4-cards.test.ts` | verified |
| NFR-1 | No extra bytes on the wire; four-player/forty-enemy snapshot stays under the frame cap at 1,270 bytes | `shared/src/codec.ts` (bit 1 packed into the existing downed byte), `tests/unit/protocol.test.ts`, `tests/unit/snapshot-budget.test.ts` | verified |

## Evidence paths

- `client/src/game/ammo.ts` — cooldown weapons keep an empty magazine, never reload, and expose cooldown status for the HUD.
- `client/src/game/combat-controller.ts` — Dawn Bell cooldown path, per-pellet spawn, per-hit Ember Sight crit, and shield clearing on down.
- `client/src/game/projectiles.ts` — optional crit fields carried per projectile.
- `client/src/game/feedback.ts` — `critFeedback` rolls once per direct hit.
- `client/src/game/health.ts` — shield absorption/decay/cap, flat heal, and aura aggregation with dedupe.
- `client/src/game/revive.ts` — additive Kind Hands/Last Ember channel speed; progress accrues in real milliseconds.
- `client/src/game/simulation-controller.ts` — unconditional shield decay, day-or-night aura regen, and revive-speed wiring.
- `client/src/game/game.ts` / `client/src/game/game-types.ts` — bell pulse queue and crit feedback state for Phase 5 presentation.
- `client/src/game/run-controller.ts` — Ember Pact HP and overshield clamp on loadout update.
- `client/src/main.ts` — `onBellPulse` handler, revive shield forward, and shield upload.
- `shared/src/protocol.ts` / `shared/src/codec.ts` — optional `aura` snapshot flag packed as bit 1 of the existing downed byte with no added bytes.
- `server/src/server.ts` — snapshot `aura` flag from recomputed stats.
- `tests/unit/client-phase4-cards.test.ts` — new 13-test suite for P4.T1–P4.T5.
- `tests/unit/client-revive.test.ts`, `tests/unit/protocol.test.ts` — updated Last Ember expectation and new aura wire round-trip test.

## Deviations

| File | Reason |
|------|--------|
| `shared/src/protocol.ts`, `shared/src/codec.ts` | The wire note required packing the aura holder bit into the existing 1-byte `downed` field. `aura` is optional so existing fixtures and senders remain valid; false is the absence of the bit. `PROTOCOL_VERSION` stays 10 and zero bytes were added. |
| `server/src/server.ts` | Sole producer of `SnapshotPlayer`; minimal change to populate `aura` from recomputed `statsFor(combat.loadout, CARDS, combat.weaponId).auraRegenPerSecond > 0`. Commit `28ceffc`. |
| `client/src/main.ts` | Connection handlers and state upload live here, outside the brief's `Touches`. Minimal changes: forward `message.shield` to `applyRevive`, add `onBellPulse`, and upload a rounded non-negative shield. Commit `28ceffc`. |

## Notes

- Task commits (conventional, no amends): `28ceffc` — `feat(client): wire Phase 4 card behavior and aura snapshot bit`; `e50692b` — `test(client): cover Phase 4 cooldown, crits, shield, and aura regen`.
- This evidence file is intentionally left uncommitted for the primary Conductor state commit, as allowed by the brief.
- Server-side pulse, slow, crit validation, revive speed/shields, and Ember Pact clamping were already verified in Phase 3 (`cefa594`); Phase 4 adds the client behavior and tests without changing that simulation.
- Dawn Bell's local fire is visual/audio cadence plus the uploaded `shot`; the server remains authoritative for damage, slow, and the `bellPulse` heal payload.
- The aura bit is decoded only when set, so a sender that omits `aura` round-trips byte-for-byte unchanged; the field byte is bounded to the two defined flags so malformed values are still rejected.
- No plan, spec, metadata, track registry, review, PR, or product documentation files were modified. No subagents, user questions, web access, git push/merge/rebase/reset/clean/switch/checkout/tag/stash were used.
- All verification/test/lint/build commands ran synchronously in the foreground. `bun run verify` was run exactly twice; the first typecheck failure was fixed and the second passed.

## Primary verification

- **Command:** `bun run verify`
- **Exit code:** `0`
- **Summary:** Independently verified typecheck (213 files), oxlint (0 warnings, 0 errors), format check (239 files), Vitest (89 test files, 1,436 tests passed), client Vite build, and server Bun build.
- **Deviations reviewed:** Accepted minimal wire/codec/server/main wiring for the zero-byte `aura` snapshot flag, `onBellPulse`, and shield upload.
- **Result:** verified (checkpoint `a2079af`)
