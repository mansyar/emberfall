# Dawn Bell and the full ~22-card pool — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Complete Emberfall's v1 weapon roster and dawn upgrade pool by shipping the sixth and final weapon (**Dawn Bell**, a support pulse weapon) alongside the remaining seven upgrade cards (**Deep Pockets**, **Split Shot**, **Ember Sight**, **Kind Hands**, **Shared Warmth**, **Ember Pact**, and **Second Dawn**), bringing the catalog from 14 to the full 22 cards defined in `docs/GDD.md` (§11–12.2).

## Problem / Motivation

The current build ships 5 of 6 weapons and 14 of 22 cards. Support builds lack their signature weapon (Dawn Bell) and core co-op cards (Kind Hands, Shared Warmth), precision builds lack Split Shot and Ember Sight, greed builds lack Ember Pact and Second Dawn, and high-cadence weapons lack Deep Pockets. Completing the pool finishes the v1 build-craft space ahead of the Gaunt boss and balance pass.

## Goals & Success Metrics

- **Goal:** Ship Dawn Bell and all 8 remaining cards end-to-end (content, shared stats, wire v10, server simulation, client VFX/HUD/audio, dev console).
- **Metric:** Content bundle validates 6 weapons and 22 cards; all unit, integration, and 2-client E2E smoke tests pass; `>= 80%` coverage on new `shared/` and `server/` code.

## Scope

### In Scope

- `pulse` weapon archetype (`Dawn Bell`, `wireId: 6`) and `w_bell` card.
- Seven new upgrade cards: `deep_pockets`, `split_shot`, `ember_sight`, `kind_hands`, `shared_warmth`, `ember_pact`, `second_dawn`.
- Extended `computeStats` in `shared/src/loadout.ts` for all new modifiers and archetype interactions.
- Wire protocol bump (`PROTOCOL_VERSION = 10`): `ENEMY_STATUS_FLAG.slowed`, `bellPulse` event, player `shield` sync, and 4-card `OfferMessage` support.
- Server-side enemy/boss slow, Dawn Bell pulse resolution, Kind Hands revive speed + 5 s overshield, Shared Warmth aura + self-regen, Ember Pact max-HP clamp, crit damage validation ceiling, and 4-card dawn offers.
- Client rendering (pulse ring, slowed enemy tint/indicator, overshield bar, aura ring, 4-card dawn overlay, cooldown HUD for Dawn Bell), `?art=off` fallbacks, and Web Audio chime/crit cues.
- Dev console support for all 22 cards.

### Out of Scope

- Balance pass / card weight tuning across the 22-card pool (`RM-7`).
- The Gaunt boss (`RM-5`), new arenas (`RM-21`), or post-v1 cards (`RM-9`).
- New external npm dependencies or non-CC0 assets.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | **Pulse weapon schema & Dawn Bell content:** Add `pulseWeaponSchema` (`kind: 'pulse'`) to `content/src/schemas.ts`, add `DAWN_BELL` (`id: 'bell'`, `wireId: 6`, `damage: 12`, `fireRatePerSecond: 1/6`, `pulseRadiusPx: 160`, `healAmount: 12`, `slowPct: 0.4`, `bossSlowPct: 0.2`, `slowDurationMs: 3000`, `magazineSize: 0`, `reloadMs: 0`) to `content/src/weapons.ts`, add `w_bell` (`support`, max 1) to `content/src/cards.ts`, and update `CARDS_PER_BUNDLE` to `22`. | must |
| FR-2 | **Remaining 7 upgrade cards:** Add `deep_pockets` (neutral, max 2, `+50%` magazine), `split_shot` (`pierce`, max 2, `+1` projectile / `-10%` dmg), `ember_sight` (`pierce`, max 3, `+10%` crit chance / `+50%` crit dmg), `kind_hands` (`support`, max 1, `+40%` revive speed / 25% max-HP shield for 5 s), `shared_warmth` (`support`, max 1, `+1 HP/s` self anywhere + `+1 HP/s` aura within 80 px), `ember_pact` (`greed`, max 1, `+25%` outside-light dmg / `-10` max HP), and `second_dawn` (`greed`, max 1, `+1` dawn card choice) to `content/src/cards.ts`. | must |
| FR-3 | **Loadout stat resolution:** Extend `CardModifiers`, `WeaponProfile`, and `PlayerStats` in `shared/src/loadout.ts` to resolve: cooldown-based `pulse` weapon stats; `magazineSize` scaled by `1 + magazinePct` (0 for pulse); `Split Shot` (`+1` pellet on projectile/chain weapons with fan spread, `+15°` cone angle per stack on cone weapons, `+20%` pulse radius per stack on pulse weapons, `-10%` damage additive per stack); `Ember Sight` (`critChance = min(1, stacks * 0.1)`, `critMultiplier = 1 + stacks * 0.5`); `Kind Hands` (`reviveSpeedPct`, `reviveShieldPct`, `reviveShieldMs`); `Shared Warmth` (`auraRegenPerSecond`, `auraRadiusPx`, `selfRegenAnywherePerSecond`); `Second Dawn` (`extraDawnChoices`); and `maxHp = max(10, base.maxHp + maxHpFlat)`. | must |
| FR-4 | **Wire protocol v10:** Bump `PROTOCOL_VERSION` to `10` in `shared/src/protocol.ts` and `shared/src/codec.ts`. Add `ENEMY_STATUS_FLAG.slowed = 1 << 1` and `slowed: boolean` on `SnapshotEnemy` and `SnapshotBoss`; add `bellPulse` (`MESSAGE_TAG.bellPulse`: `playerId`, `seq`, `x`, `y`, `radius`, `healAmount`); add `shield` (`0..MAX_HP`) to `SnapshotPlayer` and `StateMessage` plus shield grant on `RevivedMessage`/`ReviveBurstMessage`; and support up to 4 cards in `OfferMessage`. | must |
| FR-5 | **Dawn Bell pulse & slow simulation:** Firing Dawn Bell triggers a cooldown (`1000 / effectiveFireRatePerSecond` ms, scaled by fire-rate cards and inside-light bonus; no magazine/reload). The pulse hits enemies/bosses within `pulseRadiusPx` for scaled damage, applies `40%` movement slow to enemies and `20%` slow to bosses for `3 s` (refreshing on reapply), and broadcasts `bellPulse` so the wielder and living allies in range heal `+healAmount` HP (clamped to `maxHp`). | must |
| FR-6 | **Critical hits (`Ember Sight`):** Direct hits from projectile, cone, chain, and pulse weapons roll `critChance` and multiply hit damage by `critMultiplier`. Burn DoT ticks never crit. Server hit validation permits damage up to the player's resolved crit ceiling so valid crits are accepted. | must |
| FR-7 | **Kind Hands revive & overshield:** Revive channel time is divided by `1 + reviveSpeedPct + lastEmberRevivePct` (additive per D38). On revive completion, both the reviver and the revived ally gain a temporary overshield of `floor(0.25 * maxHp)` lasting `5000 ms` (refreshes duration/value on another revive, never exceeds 25% `maxHp`). Incoming damage depletes overshield before HP. | must |
| FR-8 | **Shared Warmth aura:** A player with `shared_warmth` regenerates `+1 HP/s` anywhere (inside or outside the light). Living allies within `80 px` gain `+1 HP/s` per distinct nearby aura holder, anywhere in the arena. | must |
| FR-9 | **Ember Pact HP clamp:** Picking `ember_pact` reduces `maxHp` by `10` (clamped `>= 10`), clamps current HP to the new `maxHp`, and adds `+25%` outside-light damage (additive with base +15% and `Night Eyes`). | must |
| FR-10 | **Second Dawn 4-card offers & UI:** Server generates `3 + extraDawnChoices` cards (4 with `second_dawn`), preserving owned-weapon exclusion, max-stack exclusion, and the tag-synergy guarantee. Dawn DOM overlay displays 3 or 4 cards cleanly at 1280×720 with keyboard shortcuts `1`–`4`. | must |
| FR-11 | **Client visuals, HUD & audio:** Render expanding warm-gold Dawn Bell pulse ring (with `?art=off` fallback), slowed enemy frost/indigo tint + visual slow marker, overshield segment on player HP bar/HUD, Shared Warmth 80 px subtle ring, crit flash/hit-stop accent, Dawn Bell cooldown HUD bar (no ammo count), and Web Audio chime/crit cues. | must |
| FR-12 | **Dev Console compatibility:** Dev console `card <id>` supports all 22 cards (`w_bell` and the 7 new cards), and `loadout` surfaces the updated stats. | should |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Binary snapshots remain well under `MAX_FRAME_BYTES` (8 KB) and target `< 2 KB` at 4 players + 40 enemies. |
| NFR-2 | Accessibility: slowed status, overshield, aura radius, and bell pulse combine shape/motion with color; no flashing > 3 Hz; 4-card dawn picker is fully keyboard-navigable (`1`–`4`) at 1280×720. |
| NFR-3 | New code in `shared/` and `server/` meets the `>= 80%` coverage gate. |
| NFR-4 | Zero new runtime dependencies; audio uses native Web Audio API / existing CC0 assets. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | Content validation passes with 6 weapons (including `bell` with `kind: 'pulse'`, `wireId: 6`) and 22 unique cards (including `w_bell`). | FR-1, FR-2 |
| AC-2 | Unit tests verify `computeStats` for every new card, additive stacking, Split Shot per-archetype scaling, Ember Sight crit math, Deep Pockets mag scaling (and pulse no-op), and Ember Pact `maxHp >= 10` clamp. | FR-3, FR-9 |
| AC-3 | Codec round-trip tests verify `PROTOCOL_VERSION === 10`, `ENEMY_STATUS_FLAG.slowed`, `bellPulse`, player `shield`, 4-card `OfferMessage`, and rejection of v9 frames. | FR-4 |
| AC-4 | Server unit/integration tests verify Dawn Bell pulse deals damage, slows enemies by 40% and bosses by 20% for 3 s (refreshing on reapply), enforces cooldown scaling, and broadcasts `bellPulse` for self + ally healing. | FR-5 |
| AC-5 | Unit/server tests verify `Ember Sight` crits multiply direct/chain/pulse hits, never crit Burn DoT ticks, and pass server hit validation. | FR-6 |
| AC-6 | Server/unit tests verify `Kind Hands` shortens revive channel time by 40% (additive with Last Ember) and grants a 5 s 25% max-HP overshield to both reviver and revived that absorbs damage before HP. | FR-7 |
| AC-7 | Unit/client tests verify `Shared Warmth` heals the holder +1 HP/s anywhere and heals allies within 80 px by +1 HP/s per distinct nearby holder. | FR-8 |
| AC-8 | Server tests verify `Second Dawn` offers 4 unique valid cards with tag guarantee, and 2-client E2E smoke passes on protocol v10. | FR-10, FR-4 |
| AC-9 | Client build, visual verification (pulse ring, slowed enemy, overshield bar, 4-card dawn UI, Dawn Bell cooldown HUD), and dev console `card w_bell` / new card commands succeed cleanly. | FR-11, FR-12 |

## Edge Cases

- **Ember Pact at low HP:** Picking `ember_pact` when `hp > newMaxHp` clamps `hp` to `newMaxHp` without downing the player; `maxHp` never drops below `10`.
- **Dawn Bell + Deep Pockets:** `magazineSize` stays `0` (no reload triggered, no division by zero).
- **Dawn Bell in solo play:** Still deals light pulse damage (`12` base, scales with damage/crit/outside-light/Kindling), slows enemies, and heals the solo player `+12 HP`.
- **Split Shot on single-pellet weapons (`ember_pistol`, `needle`, `spark`):** When `spreadDeg === 0` and `extraProjectiles > 0`, applies a small default fan spread (`8°` per extra projectile) so extra projectiles do not overlap identically.
- **Overshield expiry & damage:** Damage exceeding remaining overshield carries the remainder to HP; expiring at 5 s clears remaining overshield without altering HP; downing clears overshield.
- **Exhausted card pool with Second Dawn:** If fewer than 4 distinct valid cards remain, falls back cleanly per GDD §9.1 step 5 without crashing or looping.
- **Boss slow immunity/reduction:** Bosses take reduced slow (`20%`) rather than full `40%`, and slow never stalls boss attack windups or telegraphs.

## Dependencies

- **Tracks:** `20261208-flame-wand-chain-spark` (merged to `main` via PR #14 — satisfied).
- **External:** none.

## Open Questions & Assumptions

- **Assumption:** Default fan spread for `Split Shot` on zero-spread weapons (`Ember Pistol`, `Needle Bow`, `Chain Spark`) is `8°` per extra projectile; `Scattergun` keeps its `30°` cone.
- **Assumption:** Crit rolls happen client-side alongside client-authoritative projectile hit detection (D03, D57); server validates hit damage against the player's resolved crit ceiling.
- **Assumption:** Exact card balance tuning (e.g., Dawn Bell heal/damage numbers) will be revisited holistically in `RM-7` (Balance and onboarding pass).

## References

- `docs/GDD.md` (§11 Weapons, §12 Upgrade Pool)
- `conductor/roadmap.md` (`RM-22`)
