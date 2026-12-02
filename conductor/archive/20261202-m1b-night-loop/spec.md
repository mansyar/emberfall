# M1b: Night Loop - Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

M1b turns the single endless campfire fight from M1a into a structured 10-night
run: pressure waves, a dawn phase with private upgrade picks, embers that feed
the fire, reload-based shooting, functional light, and a victory/defeat end
state. It is the second playable milestone and the foundation every later track
extends.

## Problem / Motivation

M1a proves combat, sync, and the container pipeline, but a run never progresses:
one arena, one enemy type, no upgrades, no night counter, and no ending.
Siblings cannot yet play "a session"; they can only fight until the fire dies.
M1b supplies the run structure the GDD describes so a full 10-night arc is
playable and testable.

## Goals & Success Metrics

- A 10-night run is completable and observable end to end.
- **Exit proof:** an automated integration test advances all 10 nights with
  shortened content timings to the victory state, plus a 2-player manual Blaze
  playtest through night 3 recorded as evidence.
- Every tuning value (durations, pulse points, enemy stats, card values) lives
  in `content/`, so future balance work never edits simulation code.

## Scope

**In**

- Server-owned night state machine: `night` -> `dawn` -> `night` ... ->
  `victory`, with `defeat` from fire death or team wipe.
- Pressure spawning from the GDD night table, 40-enemy cap, player scaling.
- All five trash enemies: Swarmling, Shade, Spitter, Cinder, Brute.
- Ember drops, pickup, auto-deposit, downed drop.
- 8-card upgrade pool, private 1-of-3 dawn picks, server-owned loadouts,
  stacking.
- Pistol magazine/reload and the in-light reload bonus.
- Functional campfire light: regen and card conditions, 5 px shrink per night.
- Minimal victory overlay and defeat handling; late-joiner catch-up picks; seed
  determinism.
- Protocol v3.

**Out**

- Warden and Gaunt, boss nights content, weak points.
- Stoke/flare channel, revive action, bleedout timer.
- Weapons beyond the pistol; cards beyond the 8; difficulty presets (Blaze
  only).
- Endless mode, meta-progression, run history UI, full Summary screen.
- Arenas beyond `campsite`, ping wheel, reconnect, settings, audio, PWA.

## Functional Requirements

- **FR-1 Night state machine.** The server runs exactly 10 nights from a content
  table of `{durationMs, pulsePoints}` per night and exposes
  `{night, phase, remainingMs}` in every snapshot. Phases are `night`, `dawn`,
  `victory`, `defeat`. State survives player join/leave and is identical for all
  clients.
- **FR-2 Pressure spawning.** Every 5 s of a night, the server spends that
  night's threat points on unlocked enemies, carrying leftover points to the
  next pulse. Threat costs: Swarmling 1, Shade 2, Cinder 2, Spitter 3, Brute 5.
  Concurrent cap 40; excess queues. Enemy HP scales
  x`1 + 0.185 x (night - 1)` and spawn count x`1 + 0.25 x (players - 1)`; HP
  additionally x`1 + 0.5 x (players - 1)`.
- **FR-3 Trash roster.** Swarmling (6 HP, 110 px/s, 4 contact), Spitter (18 HP,
  50 px/s, 8-damage glob at range), Cinder (14 HP, 85 px/s, charges the fire and
  detonates for 20 fire damage in an AoE), Brute (90 HP, 40 px/s, 22 contact,
  15 fire damage), and the existing Shade. Each unlocks from its `firstNight`
  value. Server simulates movement, attacks, and death; clients render from
  snapshots.
- **FR-4 Fire damage sources.** Only Shade, Cinder, and Brute damage the fire
  (5, 20, 15 per GDD). Swarmling and Spitter ignore the fire and target
  players.
- **FR-5 Embers.** Kills increment a pity counter: an ember drops every 5
  kills, or every 3 while fire HP is below 50%. Swarmlings count as half a
  kill. Embers are picked up by walking within 24 px (cap 3 carried),
  auto-deposit within 40 px of the fire for +5 HP each, and are dropped on the
  ground when the carrier is downed. Carried embers appear in the HUD.
- **FR-6 Dawn.** When a night timer reaches zero, the server clears all
  remaining trash, heals the fire +15 (clamped to max), revives downed players
  at 50% HP, enters `dawn`, and shrinks the light radius by 5 px for the next
  night. Dawn lasts at most 20 s; all players ready skips it. Then the next
  night starts, or `victory` after night 10.
- **FR-7 Upgrades.** The server owns each player's loadout and validates every
  pick. The pool is 8 cards with per-card max stacks: Sharpened Embers (+20%
  damage, x3), Quick Hands (+15% fire rate, x3), Thicker Cloak (+20 max HP,
  x3), Through and Through (+1 pierce, x2), Slow Warmth (+1 HP/s inside light,
  x2), Wider Hearth (+18 px light, +1 HP/s regen, x2), Quick Step (-30% dash
  cooldown, x2), Night Eyes (+10% damage and +5% speed outside light, x2). At
  each dawn each player privately receives 3 valid offers using the D19 rule
  (no maxed cards, at least one matching owned tag when possible), picks one,
  and readies. Timeout auto-picks the best tag-synergy offer. Other players see
  only the chosen tag.
- **FR-8 Ammo & reload.** The pistol holds 12 rounds and reloads in 1.2 s when
  empty, automatically; firing is blocked during reload, movement and dash are
  not. Inside the light, reload is 20% faster. HUD shows rounds and reload
  progress.
- **FR-9 Light.** The fire emits a light radius of 160 px, shrinking 5 px per
  night. "Inside light" is a real gameplay condition: +2 HP/s regeneration
  after 3 s without taking damage, +10% fire rate, and the Slow Warmth / Night
  Eyes / Wider Hearth conditions. The client renders the radius.
- **FR-10 End states.** Fire HP at 0 or all players downed ends the run
  immediately with the defeat overlay. Surviving night 10 shows a minimal
  victory overlay (nights, kills, seed with copy, Restart) and ends the run;
  there is no endless continuation.
- **FR-11 Late joiners.** A player joining during night N banks
  `min(3, floor(N/2))` catch-up picks, offered in addition to the normal pick at
  the next dawn. Joining during dawn adds them to that dawn immediately.
- **FR-12 HUD/UX.** Top center: fire HP, night number, night timer. Bottom left:
  own HP, ammo/reload, dash, embers carried. Bottom center: teammate pips with
  HP and downed state. Dawn: private card overlay with 3 cards, stack counts,
  tag color, Ready button, and the 20 s countdown.
- **FR-13 Determinism.** Spawn choices and card offers derive from the run seed,
  which derives from the room code. A run started with the same room code
  reproduces the same offer sequence and spawn picks. The seed is shown on the
  victory overlay.
- **FR-14 Protocol v3.** Add night state, carried/dropped embers, per-player
  loadouts and card offers, and the new enemy kinds/projectiles to the wire.
  Bump `PROTOCOL_VERSION` to 3; v2 clients are rejected with `version_mismatch`
  while the v3 server keeps serving.

## Non-Functional Requirements

- **NFR-1** 20 Hz snapshots with up to 40 enemies and 4 players stay under
  `MAX_FRAME_BYTES` (8192) and hold 60 fps on a mid-range desktop.
- **NFR-2** Malformed or oversized frames never stop the tick or crash a room.
- **NFR-3** Coverage gate: 80% on new `shared/` and `server/` code; `client/`
  excluded.
- **NFR-4** `bun run verify` under 60 s; PR CI under 5 minutes; no deploy on PR.
- **NFR-5** 1280x720 minimum, keyboard + mouse, readable with four players and
  40 enemies.
- **NFR-6** All M0/M1a behavior (rooms, codec, collision, combat, container,
  E2E) keeps working.
- **NFR-7** Night table, enemy stats, and card values are data-only changes.
- **NFR-8** The server is authoritative for night phase, embers, and upgrades; a
  client cannot fabricate picks or stacks.

## Acceptance Criteria

- **AC-1** (FR-1) Two clients in one room report the same night number, phase,
  and timer within 3 s across a night transition.
- **AC-2** (FR-6, FR-9) At a night's end: trash is cleared, fire gains +15,
  downed players return at 50%, light radius shrinks by 5 px, and the next
  night starts after dawn.
- **AC-3** (FR-2) Over a full night, spawned threat matches the pulse budget,
  never exceeds 40 alive, and scales with player count.
- **AC-4** (FR-3, FR-4) All five trash kinds spawn from their `firstNight`;
  Cinder/Brute damage the fire, Swarmling/Spitter do not.
- **AC-5** (FR-5) A kill streak produces an ember at the pity threshold,
  pickups cap at 3, deposit heals +5, and a downed carrier drops them.
- **AC-6** (FR-7) Offers contain 3 valid cards, exclude maxed cards, honor the
  tag guarantee, apply the chosen modifiers, and refuse picks beyond max
  stacks.
- **AC-7** (FR-8) Twelve shots empty the pistol, reload takes 1.2 s, firing is
  blocked until it completes, movement continues, and in-light reload is
  faster.
- **AC-8** (FR-9) Standing outside the light grants no light regeneration;
  inside, regeneration starts after 3 s and the fire-rate bonus applies.
- **AC-9** (FR-10) Fire death and a team wipe each show defeat immediately;
  surviving night 10 shows victory with seed and Restart, and the run does not
  continue.
- **AC-10** (FR-11) A player joining at night 4 and a player joining during dawn
  receive the correct catch-up picks at the correct time.
- **AC-11** (FR-14) A v2 client is rejected with `version_mismatch`; a v3 client
  joins and syncs.
- **AC-12** (NFR-3, NFR-4) `bun run verify`, `bun run test:integration`,
  coverage, container smoke, and the two-client E2E all pass.
- **AC-13** (FR-13) Two rooms created with the same code produce the same
  card-offer sequence.

## Edge Cases

- Fire reaches 0 on the same tick the last player goes down: defeat once, never
  twice.
- A player joins or leaves during dawn: offers recompute without duplicating
  picks.
- Fewer than 3 valid cards remain: duplicates of non-maxed cards are allowed.
- Carrying 3 embers and walking over a fourth: the fourth stays on the ground.
- Depositing at full fire HP: embers are consumed, no overheal.
- Reload interrupted by going down or dawn: reload cancels; ammo state resets
  on revive at full magazine.
- Night timer expires during a pulse: no spawn after the timer; queued threats
  are discarded.
- Empty room: simulation freezes; timers do not advance while nobody is
  connected.
- An ended room never restarts; Restart creates a new room.

## Dependencies

- **Track:** `20261202-m1-combat-core` (complete, merged).
- **External:** none. Assets stay placeholder shapes this track.

## Open Questions & Assumptions

- **Assumption:** Blaze baseline only; presets are M3.
- **Assumption:** Spitter globs are server-simulated and clients apply damage to
  their own avatar, consistent with client-owned HP.
- **Assumption:** Ember pickup radius is 24 px (GDD does not specify); deposit
  radius is 40 px.
- **Assumption:** Enemy positions and projectiles ride the existing snapshot
  cadence; no new interpolation model.
- **Assumption:** "Restart" creates a fresh room with a new code rather than
  replaying the same seed.

## References

- `docs/GDD.md` section 6 fire/embers, 9 upgrades, 10 enemies, 12 cards, 14
  waves, 17 UI, 24 milestones.
- `conductor/archive/20261202-m1-combat-core/spec.md` for the M1a contract.
- Decision log D06, D11, D17-D21, D36-D42, D57-D64, D74, D77, D80, D93-D104.
