# Flame Wand and Chain Spark: burn and chain mechanics — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

This track expands Emberfall's Arsenal (`20261207-arsenal-foundation`) with two non-projectile weapon archetypes and their underlying status/arc mechanics: **Flame Wand** (short-range continuous fire cone that applies Burn DoT) and **Chain Spark** (electric bolt that chains across nearby enemies). It introduces the discriminated `cone` and `chain` weapon schemas, four new dawn cards (`w_flame`, `w_spark`, `kindling`, `wildfire`), server-authoritative Burn DoT + Wildfire spread, server-authoritative cone and chain-jump resolution, wire protocol v9 (carrying enemy/boss burning status and `chainArc` visual events), distinct flame-cone/lightning-arc/burn-ember visuals and weapon SFX, and dev-console support.

## Problem / Motivation

Today the Arsenal only supports `kind: 'projectile'` weapons (`ember_pistol`, `scatter`, `needle`), and the Fire tag has no status-effect identity (no Burn DoT or spread). Without `cone` and `chain` weapon kinds, Burn status simulation, and chain-arc broadcasting, two of the six v1 weapons remain unimplemented and downstream tracks (`RM-22` Dawn Bell & full card pool, `RM-7` balance pass) cannot build on Fire or Chain synergies.

## Goals & Success Metrics

- **Goal:** Ship Flame Wand (`flamewand`) and Chain Spark (`spark`) plus Burn (`kindling`) and spread (`wildfire`) as first-class, data-driven content and server-authoritative combat mechanics.
- **Metric:** All 5 weapons (`ember_pistol`, `scatter`, `needle`, `flamewand`, `spark`) and 14 cards pass Zod schema validation, unit/integration tests (>= 80% coverage on new `shared/` and `server/` code), and 2-client Playwright E2E smoke on protocol v9.
- **Goal:** Make Flame Wand and Chain Spark feel unmistakable in combat, visuals, HUD, and audio for both local and remote players without flooding the wire.
- **Metric:** Holding Flame Wand resolves cone ticks server-side on `ShotMessage` (no per-enemy `HitMessage` flood), ignites enemies and bosses with visible burn embers, spreads via `wildfire` without infinite recursion, and Chain Spark jumps deterministically across up to `3 + pierce` targets with synced lightning arcs on all clients.

## Scope

### In Scope

- Extend discriminated `weaponSchema` in `content/src/schemas.ts` with `kind: 'cone'` (`flamewand`, `wireId: 4`) and `kind: 'chain'` (`spark`, `wireId: 5`) in `content/src/weapons.ts`.
- Extend `cardModifiersSchema` with Burn modifiers (`burnDamagePerSecond`, `burnDurationMs`, `burnSpreadCount`) and add 4 cards to `CARDS_DATA` (`w_flame`, `w_spark`, `kindling`, `wildfire`), raising `CARDS_PER_BUNDLE` from `10` to `14`.
- Update `shared/src/loadout.ts` (`WeaponProfile`, `PlayerStats`, `computeStats`) to resolve `cone` and `chain` weapon properties plus Burn DPS, Burn duration, Burn spread count, and Chain Spark's `chainJumps` (`baseChainCount + pierceFlat`).
- Bump `PROTOCOL_VERSION` from `8` to `9` in `shared/src/protocol.ts` and `shared/src/codec.ts`: add 1-byte status flags (`burning`) to `SnapshotEnemy` and `SnapshotBoss`, and add `chainArc` (`MESSAGE_TAG.chainArc = 28`) server broadcast for lightning arc segments.
- Server-authoritative Flame Wand cone resolution on `ShotMessage` (respecting Warden Shield Wall front arc, applying direct damage + Burn, emitting `HitResult`s).
- Server-authoritative Burn DoT tick loop in `server/src/sim/` for enemies and bosses (refresh duration on reapply, scales with Kindling + damage multipliers, bypasses Shield Wall once burning, awards kill/ember credit on Burn lethal) + `wildfire` spread to 1 nearest unburned enemy within `120 px` once on initial Burn apply and once on burning enemy death (non-recursive).
- Server-authoritative Chain Spark jump resolution on primary `acceptHit`: jumps to up to `2 + pierceFlat` additional unique enemies (3 total at base) within `160 px` of the previous target at 100% hit damage, applying Burn if shooter has Kindling, respecting Shield Wall on boss targets, and broadcasting `chainArc`.
- Client support: Flame Wand continuous cone firing (no local projectiles, cone flame visual locally and remotely), Chain Spark bolt + jagged lightning arc renderer on `chainArc`, burning ember/flame overlay on enemies and bosses with the `burning` flag, HUD weapon names, and distinct `weapon.fire.flamewand` and `weapon.fire.spark` audio cues (local + remote attenuated).
- Dev console: `weapon flamewand`, `weapon spark`, and `card kindling` / `card wildfire` / `card w_flame` / `card w_spark` tab-completion and execution (`DEV_TOOLS=1`).

### Out of Scope

- Dawn Bell (`bell`, `kind: 'pulse'`), slow status, and the remaining passive cards (`RM-22`).
- The Gaunt Night-7 boss (`RM-5`).
- Held-weapon sprites on player avatars or downloading new external art/audio assets (use existing CC0/procedural audio and crisp PixiJS visuals).
- Global weapon/card balance tuning beyond the locked baseline numbers (`RM-7`).

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | Extend `weaponSchema` in `content/src/schemas.ts` with `coneWeaponSchema` (`kind: 'cone'`, `id`, `wireId`, `name`, `damage`, `fireRatePerSecond`, `range`, `coneAngleDeg`, `magazineSize`, `reloadMs`, `burnDamagePerSecond`, `burnDurationMs`) and `chainWeaponSchema` (`kind: 'chain'`, all projectile fields plus `baseChainCount` int >= 1 and `chainRangePx` > 0). Add `FLAME_WAND` (`kind: 'cone'`, `id: 'flamewand'`, `wireId: 4`, `name: 'Flame Wand'`, `damage: 3`, `fireRatePerSecond: 6`, `range: 180`, `coneAngleDeg: 50`, `magazineSize: 40`, `reloadMs: 1200`, `burnDamagePerSecond: 3`, `burnDurationMs: 3000`) and `CHAIN_SPARK` (`kind: 'chain'`, `id: 'spark'`, `wireId: 5`, `name: 'Chain Spark'`, `damage: 10`, `fireRatePerSecond: 2`, `projectileSpeed: 680`, `range: 520`, `projectileRadius: 3`, `magazineSize: 10`, `reloadMs: 1200`, `pellets: 1`, `spreadDeg: 0`, `basePierce: 0`, `baseChainCount: 2`, `chainRangePx: 160`) to `WEAPONS`. | must |
| FR-2 | Extend `cardModifiersSchema` with optional `burnDamagePerSecond`, `burnDurationMs`, and `burnSpreadCount`. Update `CARDS_PER_BUNDLE` to `14` and add `w_flame` (`Flame Wand`, `tag: 1`, `maxStacks: 1`, `replacesWeaponId: 'flamewand'`), `w_spark` (`Chain Spark`, `tag: 2`, `maxStacks: 1`, `replacesWeaponId: 'spark'`), `kindling` (`Kindling`, `tag: 1`, `maxStacks: 2`, `modifiers: { burnDamagePerSecond: 3, burnDurationMs: 3000 }`), and `wildfire` (`Wildfire`, `tag: 1`, `maxStacks: 1`, `modifiers: { burnSpreadCount: 1 }`). | must |
| FR-3 | Update `shared/src/loadout.ts` (`WeaponProfile`, `PlayerStats`, `computeStats`) to expose `weaponKind` (`'projectile' \| 'cone' \| 'chain'`), `coneAngleDeg`, `chainJumps` (`weapon.baseChainCount + pierceFlat` for `chain` weapons, `0` otherwise), `chainRangePx`, `burnDamagePerSecond` (additive across weapon innate burn + `kindling` stacks, scaled by `(1 + damagePct)`), `burnDurationMs` (max of active weapon and card burn duration, `3000 ms` when any burn source is active), and `burnSpreadCount`. | must |
| FR-4 | Bump `PROTOCOL_VERSION` from `8` to `9` in `shared/src/protocol.ts` and `shared/src/codec.ts`. Add a 1-byte `statusFlags` bitmask (`bit 0 = burning`) to `SnapshotEnemy` and `SnapshotBoss`, and add `ChainArcMessage` (`MESSAGE_TAG.chainArc = 28`, carrying `playerId`, `seq`, and `points: readonly Vec2[]`, max 8 points). Reject v8 frames cleanly with `version_mismatch`. | must |
| FR-5 | Resolve Flame Wand cone attacks server-side on `ShotMessage` when the shooter's active weapon has `kind === 'cone'`: clamp origin, verify the shooter is targetable, find all live enemies (and active boss) whose body intersects the cone (`range` + target radius, half-angle `coneAngleDeg / 2` around `aimRad`), respect the Warden's front Shield Wall arc, apply resolved direct damage (including Last Ember / outside-light / weak-point multipliers), apply Burn, emit `HitResult` for each hit, and enforce a per-player cone tick rate guard so forged `ShotMessage` floods cannot exceed fire rate. | must |
| FR-6 | Implement server-authoritative Burn DoT and Wildfire spread on enemies and bosses: applying Burn sets/refreshes `remainingMs` to `burnDurationMs` and keeps `max(existingDps, newDps)` (attributing kills to the latest applier); world simulation ticks Burn continuously (`dps * dt`), deals damage ignoring Warden Shield Wall once ignited, clears Burn on death/run-restart/night-clear, and credits kills + ember pity when Burn deals lethal damage. When the applier has `burnSpreadCount >= 1` (`wildfire`), spread Burn (with `allowSpread = false` to prevent recursion) to the 1 nearest unburned live enemy within `120 px` once on initial Burn apply (transition from not burning → burning) and once on burning enemy death. | must |
| FR-7 | Implement server-authoritative Chain Spark jumping when a `kind === 'chain'` primary hit is accepted in `acceptHit`: starting from the primary target's position, iteratively find the nearest unvisited live enemy (or boss) within `chainRangePx` (160 px) up to `stats.chainJumps` hops (`2 + pierceFlat`), apply 100% of the primary hit's damage (respecting Warden Shield Wall / weak-point multiplier if a hop lands on the boss), apply Burn if shooter has `burnDamagePerSecond > 0`, emit `HitResult` for each jumped hit, and broadcast a `chainArc` message with the ordered target coordinates whenever at least 1 jump occurs. | must |
| FR-8 | Update client combat, rendering, HUD, and audio: for `flamewand`, `tryFire` consumes 1 ammo per tick at `fireRatePerSecond` and sends `ShotMessage` without spawning local projectiles, rendering a crisp pixel-styled orange/amber flame cone locally and on remote `ShotEventMessage`; for `spark`, `tryFire` fires a fast cyan-white spark bolt and renders jagged lightning segments on `chainArc` events; render rising ember/flame particles on any enemy or boss with `burning === true` in snapshots; display `Flame Wand` / `Chain Spark` in HUD; add distinct `weapon.fire.flamewand` and `weapon.fire.spark` audio cues (local + remote attenuated). | must |
| FR-9 | Ensure the `DEV_TOOLS=1` dev console `weapon <id>` and `card <id>` commands and client tab-completion support `flamewand`, `spark`, `w_flame`, `w_spark`, `kindling`, and `wildfire`. | should |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | All new `shared/` and `server/` logic meets the >= 80% Vitest coverage gate and passes `bun run verify` (`bun check -b`, `bun lint`, `bun fmt --check`, `bun run test`, `bun run build`). |
| NFR-2 | Protocol v9 keeps full 4-player / 40-enemy snapshot frames well under `MAX_FRAME_BYTES` (target < 2 KB; adds 1 byte per enemy and 1 byte for boss). |
| NFR-3 | All player-facing weapon names, card descriptions, and HUD labels follow `conductor/product-guidelines.md` (terse, sentence case, no exclamation marks, canonical names). |
| NFR-4 | Burn particles, flame cones, and lightning arcs respect frame particle caps and the accessibility rules (no flashing > 3 Hz, readable at 1280×720 with 4 players, zero new runtime audio/art dependencies). |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | `contentSchema` validates `flamewand` (`kind: 'cone'`, `wireId: 4`) and `spark` (`kind: 'chain'`, `wireId: 5`) with exact spec values and rejects invalid cone angles (<= 0 or > 360), non-positive `chainRangePx`, or duplicate `wireId`. | FR-1 |
| AC-2 | `contentSchema` validates `w_flame`, `w_spark`, `kindling`, and `wildfire` (14 cards total), rejects negative burn values, and `buildOffer` excludes already-picked `w_flame` / `w_spark` from future dawn offers. | FR-2 |
| AC-3 | `computeStats` resolves `flamewand` + 2 stacks `kindling` + 1 stack `sharpened_embers` to `burnDamagePerSecond === (3 + 6) * 1.2` (`10.8`) and `burnDurationMs === 3000`; resolves `spark` + 2 stacks `through_and_through` to `chainJumps === 4` (5 enemies total). | FR-3 |
| AC-4 | Protocol v9 round-trips `burning` status on `SnapshotEnemy` and `SnapshotBoss` and `ChainArcMessage` (2–8 points), and rejects a v8 frame with `version_mismatch`. | FR-4 |
| AC-5 | Server Flame Wand `ShotMessage` damages all enemies inside the 180 px / 50° cone, misses enemies outside the cone or range, respects the Warden's Shield Wall front arc, applies Burn, and rejects/throttles forged burst spam above fire-rate headroom. | FR-5 |
| AC-6 | Burn ticks deal `dps * dt` damage to enemies and bosses (bypassing Shield Wall once burning), refresh duration on reapply without stacking infinitely, award kill + ember pity on lethal tick, and `wildfire` spreads Burn to 1 nearest unburned enemy within 120 px on initial apply and on burning death without triggering recursive spread. | FR-6 |
| AC-7 | Chain Spark primary hit jumps to the nearest unvisited enemies within 160 px (up to `2 + pierceFlat` jumps, 100% damage each), never hits the same enemy twice in one chain, applies Burn when the shooter owns `kindling`, and broadcasts a `chainArc` message with the exact target coordinates. | FR-7 |
| AC-8 | Client renders Flame Wand cones (local + remote), Chain Spark lightning arcs (`chainArc`), and burning ember particles on enemies/bosses with `burning === true`; HUD updates weapon name/mag on swap; `weapon.fire.flamewand` and `weapon.fire.spark` play distinct cues locally and attenuated remotely. | FR-8 |
| AC-9 | With `DEV_TOOLS=1`, `weapon flamewand`, `weapon spark`, `card kindling`, and `card wildfire` equip/apply immediately and appear in client dev console tab-completion. | FR-9 |
| AC-10 | 2-client Playwright E2E smoke passes against protocol v9. | FR-4, FR-8 |

## Edge Cases

- **Wildfire recursion guard:** A spread-ignited enemy must NOT immediately trigger another on-apply Wildfire spread; otherwise a dense Swarmling pack would ignite the entire arena in a single frame.
- **Burn kill credit & Cinder fuse:** If Burn kills a Cinder before its fuse expires, the Cinder dies cleanly without detonating, and the kill increments ember pity and drops an ember at the Cinder's position.
- **Burn on downed shooter:** If a player ignites an enemy and is later downed before the Burn expires, the existing Burn continues ticking on the enemy until it expires or kills the target.
- **Chain Spark with 0 nearby enemies:** If no other enemy is within `160 px` of the primary target, Chain Spark deals normal primary hit damage and does NOT broadcast a degenerate 1-point `chainArc`.
- **Chain Spark primary hit kills target:** Even when the primary hit kills the first enemy, Chain Spark still measures the first jump from that enemy's last position so chains work cleanly against low-HP Swarmlings.
- **Flame Wand vs. obstacles:** Flame cone checks distance and angle cleanly; enemies behind the player or outside the 50° cone are never hit.
- **Weapon swap mid-stream:** Switching away from Flame Wand (via dawn pick or dev console) cancels reload and stops cone firing immediately.
- **Run restart / dawn transition:** All active Burn timers on enemies/bosses clear cleanly when enemies are despawned or a run restarts.

## Dependencies

- **Tracks:** `20261207-arsenal-foundation`
- **External:** none

## Open Questions & Assumptions

- **Assumption:** Flame Wand's `outsideLightDamageMultiplier` is applied on the server using the shooter's server-tracked distance to the campfire (since Flame Wand cone hits are server-resolved rather than client-reported).
- **Assumption:** `through_and_through` (`+1 pierce`) adds `+1` chain jump on Chain Spark (instead of piercing the primary bolt) so Pierce cards synergize directly with Chain Spark's `pierce` tag.
- **Assumption:** Existing CC0 audio samples + Web Audio procedural synthesis provide distinct `weapon.fire.flamewand` (soft crackling flame whoosh) and `weapon.fire.spark` (crisp electric snap) cues without downloading new audio assets.

## References

- `docs/GDD.md` (§7 Combat, §11 Weapons, §12 Upgrade Pool, §16 Multiplayer & Networking)
- `conductor/archive/20261207-arsenal-foundation/spec.md`
- `conductor/product-guidelines.md`
- `conductor/roadmap.md` (`RM-16`)
