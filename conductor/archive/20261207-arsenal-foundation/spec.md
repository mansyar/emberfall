# Arsenal foundation: weapon schema, Scattergun, and Needle Bow — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

This track establishes Emberfall's data-driven Arsenal foundation and ships the first two dawn-card weapons beyond the starter Ember Pistol: **Scattergun** (close-range 6-pellet cone burst) and **Needle Bow** (high-velocity piercing bolt). It upgrades the content weapon/card schemas, shared stat resolution, server multi-pellet hit validation, binary wire protocol (v8), client firing/ammo/visuals, HUD weapon readout, weapon fire SFX, and the dev console `weapon` verb — laying a clean seam for Flame Wand, Chain Spark (`RM-16`), and Dawn Bell (`RM-22`).

## Problem / Motivation

Today every player is locked to a single hardcoded `PISTOL` definition in `@emberfall/content`, `shared/src/loadout.ts`, `server/src/sim/combat.ts`, and `client/src/game/combat-controller.ts`. Dawn offers contain only 8 passive stat cards, and neither the wire protocol nor the server's per-sequence hit validator can represent multi-pellet shots or non-pistol weapon profiles. Without a real Arsenal foundation, builds lack weapon identity and downstream weapon tracks (`RM-16`, `RM-22`) have no schema, loadout, or netcode contract to build on.

## Goals & Success Metrics

- **Goal:** Establish an extensible, Zod-validated weapon schema and weapon-card replacement loop across content, shared, server, and client.
- **Metric:** All 3 weapons (`ember_pistol`, `scatter`, `needle`) and 2 weapon cards (`w_scatter`, `w_needle`) pass schema validation, unit/integration tests (>= 80% coverage on new `shared/` and `server/` code), and 2-client E2E smoke.
- **Goal:** Make Scattergun and Needle Bow feel distinct in combat, visuals, HUD, and audio for both local and remote players.
- **Metric:** Point-blank Scattergun bursts register up to 6 pellet hits per trigger pull without false server rejections; Needle Bow pierces 2 extra enemies at base (`3` bodies total, stacking with `Through and Through`); remote clients render distinct weapon trails and play distinct attenuated weapon SFX.

## Scope

### In Scope

- Discriminated `weaponSchema` (`kind: 'projectile'`) in `content/src/schemas.ts` and weapon catalog (`ember_pistol`, `scatter`, `needle`) in `content/src/weapons.ts`.
- Weapon-replacement card support (`replacesWeaponId`, neutral `tag: 0`) and adding `w_scatter` and `w_needle` to `CARDS_DATA`.
- Active weapon tracking in player loadout (`shared/src/loadout.ts`, `server/src/sim/loadout.ts`), permanent exclusion of previously picked weapon cards from future dawn offers in the same run, and weapon-aware `computeStats`.
- Binary protocol bump `PROTOCOL_VERSION = 8` carrying 1-byte `weaponId` (`wireId`) on `ShotMessage`, `ShotEventMessage`, `SnapshotPlayer`, and `LoadoutMessage`.
- Server weapon-aware hit validation (`acceptHit`): per-weapon damage ceiling, range ceiling, per-shot pellet/pierce budgets, and rate-limit headroom for multi-pellet bursts.
- Client multi-pellet cone firing, dynamic magazine/reload per weapon (resetting cleanly on swap), distinct local projectile and remote shot-trail visuals, HUD weapon readout, and distinct `weapon.fire.scatter` / `weapon.fire.needle` SFX.
- Dev console `weapon <id>` command (`DEV_TOOLS=1`) + client tab-completion.

### Out of Scope

- Flame Wand, Chain Spark, Burn DoT, and chain-lightning mechanics (`RM-16`).
- Dawn Bell, support pulses, and the remaining ~12 passive cards (`RM-22`).
- Held-weapon sprites on player avatars or new external art/audio asset downloads (use existing CC0/procedural audio and crisp PixiJS projectile/trail visuals).
- Weapon balance tuning beyond the locked GDD §11 baseline values (`RM-7`).

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | Define a discriminated `weaponSchema` (`kind: 'projectile'`, extensible for future `beam`/`chain`/`pulse` kinds) in `content/src/schemas.ts` with `id`, `wireId` (unique uint8 1–255), `name`, `damage`, `fireRatePerSecond`, `projectileSpeed`, `range`, `projectileRadius`, `magazineSize`, `reloadMs`, `pellets` (int >= 1), `spreadDeg` (>= 0), and `basePierce` (int >= 0). Populate `content/src/weapons.ts` with `ember_pistol` (`wireId: 1`, 8 dmg, 3/s, mag 12, 1200 ms, 600 px/s, 520 px range, r=3, 1 pellet, 0 deg, 0 pierce), `scatter` (`wireId: 2`, 5 dmg, 1.2/s, mag 6, 1200 ms, 560 px/s, 260 px range, r=2.5, 6 pellets, 30 deg cone, 0 pierce), and `needle` (`wireId: 3`, 18 dmg, 1.5/s, mag 8, 1200 ms, 820 px/s, 680 px range, r=3, 1 pellet, 0 deg, 2 base pierce), plus `weaponById` / `weaponByWireId` lookups. | must |
| FR-2 | Extend `cardSchema` in `content/src/schemas.ts` to allow `tag: 0` (neutral/untagged) alongside `1..4` and optional `replacesWeaponId` validated against `content.weapons`. Update `CARDS_DATA` with `w_scatter` (`Scattergun`, `tag: 0`, `maxStacks: 1`, `replacesWeaponId: 'scatter'`) and `w_needle` (`Needle Bow`, `tag: 2` Pierce, `maxStacks: 1`, `replacesWeaponId: 'needle'`), relaxing the hardcoded 8-card bundle assertion to match the expanded pool. | must |
| FR-3 | Track each player's active `weaponId` (default `'ember_pistol'`) in server player state and resolve stats via `computeStats` against the active weapon: `damage`, `fireRatePerSecond`, `pierce` (`weapon.basePierce + pierceFlat`), `magazineSize`, `reloadMs`, `pellets`, `spreadDeg`, `range`, `projectileSpeed`, and `projectileRadius`. Picking a weapon card replaces the player's active weapon while preserving all passive upgrade stacks; any weapon card picked once in a run stays excluded from future dawn offers in that run (D18). Neutral (`tag: 0`) cards do not enter `ownedTags` or overwrite a player's visible tag badge with an invalid tag. | must |
| FR-4 | Bump `PROTOCOL_VERSION` from `7` to `8` in `shared/src/protocol.ts` and `shared/src/codec.ts`. Encode a 1-byte `weaponId` (`wireId`) in `ShotMessage`, `ShotEventMessage`, `SnapshotPlayer`, and `LoadoutMessage`. Reject v7 frames cleanly with `version_mismatch`. | must |
| FR-5 | Update server combat validation (`server/src/sim/combat.ts`) to use the shooter's active weapon: validate hit damage against the active weapon's resolved `stats.damage` ceiling, hit range against `weapon.range + HIT_RANGE_TOLERANCE_PX`, per-sequence hits up to `weapon.pellets * (stats.pierce + 1)` total and `weapon.pellets` per distinct enemy (allowing point-blank Scattergun pellets to stack on one target), and adjust `HIT_RATE_LIMIT` so full Scattergun / piercing Needle Bow bursts are never false-rejected. | must |
| FR-6 | Update client firing, projectiles, and ammo (`client/src/game/combat-controller.ts`, `ammo.ts`, `render/combat.ts`): `tryFire` emits 1 `ShotMessage` per trigger pull and spawns `weapon.pellets` projectiles evenly distributed across `weapon.spreadDeg` centered on `aimRad` using the active weapon's speed, range, radius, and `stats.pierce`. `AmmoState` and `reloadDurationMs` use the active weapon's `magazineSize` and `reloadMs` (0.8x in light), resetting immediately to a full magazine and cancelling any in-progress reload when the equipped weapon changes. Render distinct local projectiles and remote shot trails per weapon (amber bolt for Ember Pistol, 6-pellet short cone for Scattergun, long crisp piercing bolt for Needle Bow). | must |
| FR-7 | Display the active weapon name in the HUD alongside the ammo/reload readout (e.g. `Ember Pistol`, `Scattergun`, `Needle Bow`), and add distinct `weapon.fire.scatter` and `weapon.fire.needle` audio cues (with procedural/sample synthesis and remote attenuation) wired to both local shots and remote `ShotEventMessage`s. | must |
| FR-8 | Add a server-authoritative `weapon <id>` dev console command (gated by `DEV_TOOLS=1`) that equips any valid weapon (`ember_pistol`, `scatter`, `needle`), pushes an updated `LoadoutMessage` and snapshot immediately, and supports tab-completion in the client dev console. | should |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | All new `shared/` and `server/` logic meets the >= 80% Vitest coverage gate and passes `bun run verify` (`bun check -b`, `bun lint`, `bun fmt --check`, `bun run test`, `bun run build`). |
| NFR-2 | Wire protocol v8 keeps snapshot frames well under `MAX_FRAME_BYTES` (target < 2 KB) and adds only 1 byte per player in `SnapshotMessage` and 1 byte per `shot`/`shotEvent`/`loadout`. |
| NFR-3 | All player-facing weapon names, card copy, and HUD labels follow `conductor/product-guidelines.md` (terse, sentence case, no exclamation marks, canonical weapon names). |
| NFR-4 | Weapon fire audio respects the existing 4-bus mixer, voice cap, and remote attenuation rules without adding new external runtime dependencies. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | `contentSchema` validates `ember_pistol`, `scatter`, and `needle` with exact GDD/spec stats and rejects duplicate `wireId`, non-positive `pellets`, or negative `spreadDeg`/`basePierce`. | FR-1 |
| AC-2 | `contentSchema` validates `w_scatter` (`tag: 0`) and `w_needle` (`tag: 2`), rejects a card whose `replacesWeaponId` does not exist in `content.weapons`, and `buildOffer` never re-offers a weapon card already picked earlier in the run. | FR-2, FR-3 |
| AC-3 | `computeStats` resolves active weapon stats plus passive card stacks (e.g. Needle Bow + 1 stack `through_and_through` -> `pierce === 3`; Scattergun + 1 stack `sharpened_embers` -> `damage === 6`), and replacing Scattergun with Needle Bow keeps all passive stacks intact while updating the active weapon. | FR-3 |
| AC-4 | Protocol v8 round-trips `weaponId` on `ShotMessage`, `ShotEventMessage`, `SnapshotPlayer`, and `LoadoutMessage`, and rejects a v7 frame with `version_mismatch`. | FR-4 |
| AC-5 | Server `acceptHit` accepts up to 6 pellet hits from one Scattergun `seq` on the same enemy (and rejects the 7th as `duplicate`), accepts 3 distinct enemy hits from one base Needle Bow `seq` (and rejects the 4th as `pierce`), and enforces per-weapon `range` and `damage` ceilings. | FR-5 |
| AC-6 | Client `tryFire` with Scattergun spawns 6 projectiles evenly fanned across 30 deg under one `seq` with `magazineSize: 6`; switching weapons resets ammo immediately to the new weapon's full magazine; remote `ShotEventMessage` renders weapon-specific trails (cone for Scattergun, long bolt for Needle Bow). | FR-6 |
| AC-7 | HUD displays the active weapon name and updates magazine capacity on swap; `weapon.fire.scatter` and `weapon.fire.needle` play distinct cues locally and attenuated remotely. | FR-7 |
| AC-8 | With `DEV_TOOLS=1`, running `weapon scatter` or `weapon needle` in the dev console equips the weapon immediately and rejects unknown weapon IDs with a clear error; with `DEV_TOOLS` unset, no dev handler exists. | FR-8 |
| AC-9 | 2-client Playwright E2E smoke passes against protocol v8. | FR-4, FR-6 |

## Edge Cases

- **Weapon swap mid-reload:** Picking a weapon card at dawn or running `weapon <id>` in dev console while reloading cancels the reload and sets rounds to the new weapon's full `magazineSize`.
- **Neutral tag (`tag: 0`) on `w_scatter`:** Picking `w_scatter` must not add `0` to `ownedTags` (which would break tag-synergy offer guarantees) and must not overwrite a player's previous non-zero `tag` badge in snapshots.
- **Run restart (`restart`):** Resetting the run resets every player's `weaponId` back to `'ember_pistol'` and clears picked weapon history so `w_scatter` and `w_needle` can be offered again.
- **Late joiner & dawn auto-pick:** Late joiners spawn with `'ember_pistol'`; `autoPickCard` handles `tag: 0` deterministically without crashing or treating `0` as a matching synergy tag.
- **Scattergun vs. Warden Shield Wall:** Each pellet hit report still passes through the Warden's front-arc shield check and weak-point 2x multiplier cleanly.
- **Legacy `PISTOL` symbol:** Keep `PISTOL` exported from `@emberfall/content` (pointing to the `ember_pistol` entry) or update all callers cleanly so no stale `'pistol'` ID mismatches occur.

## Dependencies

- **Tracks:** none
- **External:** none

## Open Questions & Assumptions

- **Assumption:** `ember_pistol` replaces the earlier `'pistol'` ID everywhere in content/shared/server/client; `PISTOL` may remain as a convenience constant alias for `EMBER_PISTOL`, with `id: 'ember_pistol'`.
- **Assumption:** Scattergun pellets are evenly spaced across `spreadDeg` (`-spread/2` to `+spread/2`) rather than random jitter, making shots deterministic, legible, and cleanly testable.
- **Assumption:** Existing CC0 audio samples + Web Audio procedural synthesis provide distinct `weapon.fire.scatter` and `weapon.fire.needle` cues without needing new binary downloads.

## References

- `docs/GDD.md` (§11 Weapons, §12 Upgrade Pool, §16 Multiplayer & Networking, Decision Log D18/D19/D24/D38/D57/D64)
- `conductor/product-guidelines.md`
- `conductor/roadmap.md` (`RM-4`)
