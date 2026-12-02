# M1a: Combat Core — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

M1a turns the M0 lobby-and-movement skeleton into a playable fight. A room gains
a campsite arena with obstacles, a campfire with server-owned health, Shade
enemies that path toward the nearest player, and a pistol the player fires with
the mouse. Players can dash, take contact damage, and go down. The client shows
the fire, enemies, projectile trails, HP, and downed or ended state.

This is deliberately the combat half of the M1 milestone. The night loop
(timer, waves, dawn), embers, and revive arrive in the dependent M1b track.

## Problem / Motivation

M0 proved rooms, snapshots, interpolation, and deployment, but there is nothing
to do in a room and no reason for four siblings to cooperate. The riskiest
unknown left in the design is the authority split in GDD §16: clients own their
avatar, HP, and projectiles, while the server owns enemies, fire, and run state.
That split needs to be proven with one weapon and one enemy before it is scaled
to six weapons, five enemies, and bosses.

Without this track, the sibling playtest cannot start, and every later combat
feature would be built on an unvalidated protocol.

## Goals & Success Metrics

- **Goal:** two clients in one room see the same fire and Shades, and a player
  can shoot a Shade to death while the fire takes damage.
- **Metric:** an integration test drives two WebSocket clients through join,
  enemy spawn, three hit reports, and enemy death; the built container serves a
  two-client Playwright smoke; `bun run verify` stays under 60 seconds.

## Scope

### In Scope

- Protocol version 2: fire, enemies, player HP/downed, shot and hit messages.
- Data-driven pistol, Shade, and campsite definitions in `content/`, validated
  at server startup.
- Shared obstacle and arena-bounds collision used by client and server.
- Server-owned fire HP and room-ended state.
- Shade spawning, flow-field pathing, contact hitboxes, death, and respawn.
- Client-simulated pistol projectiles, hit detection, and server-validated
  damage reports.
- Dash at 320 px/s for 0.16 s, 1.4 s cooldown, no invulnerability frames.
- Player HP and downed state, with all-downed ending the room.
- Placeholder-shape rendering, HUD, downed and ended overlays.

### Out of Scope

- Night timer, wave director, dawn transition, and run summary (M1b).
- Ember drops, pickup, deposit, stoke, and flare (M1b).
- Bleedout, revive, spectate, and reconnect-to-seat (M1b).
- More than one weapon, one enemy type, or one arena.
- Upgrades, bosses, audio, sprites, meta-progression, accounts, and text chat.
- Server-authoritative player movement or projectile simulation.

## Functional Requirements

| ID    | Requirement                                                                                                                                                                                                                   | Priority |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| FR-1  | Protocol version 2 snapshots carry player HP/downed flags, fire HP, and a bounded enemy list; a version-1 frame is rejected with a version error.                                                                               | must     |
| FR-2  | Pistol, Shade, and campsite are typed definitions in `content/`, validated at startup; invalid content fails the server before it accepts players.                                                                              | must     |
| FR-3  | Shared geometry resolves circle-versus-rectangle and point-versus-rectangle collisions so players, enemies, and projectiles stop at obstacles and arena bounds on both client and server.                                        | must     |
| FR-4  | The server spawns at most six Shades at arena edge points, paths each toward the nearest alive player (or the fire when none are alive) on a 16 px flow field recomputed every 200 ms, emits a contact hitbox every 500 ms, and removes a Shade at 0 HP with an 8 s respawn. | must     |
| FR-5  | The client fires the pistol at 3 shots per second with local projectiles, detects hits against the latest snapshot, and dashes 320 px/s for 0.16 s on a 1.4 s cooldown without invulnerability.                                  | must     |
| FR-6  | The server accepts a hit report only for a live enemy within pistol range, for at most 8 damage, and within a per-player 5-per-second bucket; it applies the damage, removes the enemy at 0 HP, and broadcasts the shot and result. | must     |
| FR-7  | The fire has 100 HP, is owned by the server, takes 4 damage per second from a Shade within 24 px, exposes its HP in the snapshot, and ends the room when it reaches 0.                                                          | must     |
| FR-8  | Players have 100 HP, take 10 damage per enemy contact tick, enter a downed state at 0 HP (input stops, enemies retarget, marker shown), and the room ends when every player is downed.                                          | must     |
| FR-9  | The client renders obstacles, interpolated Shades, the fire, projectile trails, hit flash, HP/fire/enemy/kill HUD, and downed/ended overlays without hiding the arena.                                                           | must     |
| FR-10 | A two-client room demonstrates the full combat loop from the built container: both clients see the enemy and fire, and one client's shots visibly reduce and remove it.                                                         | must     |

## Non-Functional Requirements

| ID    | Requirement                                                                                                                   |
| ----- | ----------------------------------------------------------------------------------------------------------------------------- |
| NFR-1 | The server keeps a 20 Hz tick with at most six enemies; a snapshot with six enemies stays under the 8 KiB frame cap; the client holds 60 fps at 1280×720 on the M0 hardware assumptions. |
| NFR-2 | Malformed, oversized, non-finite, or out-of-order frames are rejected without stopping the room tick, and all new protocol fields are range-checked on decode and encode. |
| NFR-3 | New `shared/` and `server/` code keeps the 80% coverage gate; `client/` stays excluded.                                        |
| NFR-4 | `bun run verify` stays under 60 seconds; PR CI stays under 5 minutes and never deploys.                                        |
| NFR-5 | Controls are WASD/arrows, mouse aim, hold LMB to fire, Space to dash, and every telegraph or state uses shape or motion, not color alone. |
| NFR-6 | M0 behavior does not regress: room create/join, four-player cap, roster, snapshots, `/health`, and the disconnect overlay still work. |

## Acceptance Criteria

| ID   | Criterion                                                                                                                                        | Verifies        |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| AC-1 | Two clients in one room receive the same fire HP and the same enemy IDs within 3 seconds of joining.                                              | FR-1, FR-4      |
| AC-2 | Three pistol hits (8 damage each) remove a 24 HP Shade, and the killer's kill count increments.                                                   | FR-4, FR-6      |
| AC-3 | A hit report for a dead enemy, an out-of-range enemy, or a ninth shot within one second is rejected and does not change enemy HP.                  | FR-6            |
| AC-4 | An obstacle stops a walking player, a dashing player, and a pistol projectile; a player cannot leave the arena bounds.                            | FR-3, FR-5      |
| AC-5 | A Shade that reaches the fire reduces its HP at 4 per second, and the room ends with an ended overlay when it reaches 0.                          | FR-7            |
| AC-6 | A player at 0 HP stops moving and shows a downed marker; when the last player goes down the room ends.                                            | FR-8            |
| AC-7 | A version-1 client is rejected with a version error and the room keeps serving version-2 clients.                                                  | FR-1            |
| AC-8 | Dash travel is about 51 px and a second dash before 1.4 s is ignored.                                                                             | FR-5            |
| AC-9 | `bun run verify`, coverage, `bun run test:integration`, the container smoke, and the two-client E2E all pass; M0 room tests still pass.            | FR-10, NFR-3, NFR-4, NFR-6 |

## Edge Cases

- No alive players: Shades retarget the fire instead of idling.
- A player disconnects while downed: the room recomputes the all-downed condition.
- Duplicate or stale shot sequence numbers: ignored without damaging the enemy.
- A projectile is in flight when its target dies: the client drops it without a report.
- A spawn point overlaps an obstacle: the server retries another edge point.
- Every player goes down on the same tick: the room ends once, not once per player.
- Four players firing at one Shade: damage applies once per accepted report; death is idempotent.
- The fire reaches 0 while enemies are alive: spawning stops and remaining enemies are cleared from the snapshot.

## Dependencies

- **Tracks:** `20261202-m0-foundation` (complete; merge `c1c3aaf` is an ancestor of
  `main`).
- **External:** none. Coolify deployment is configured and not required to build
  this track.

## Open Questions & Assumptions

- **Assumption:** M1a uses the placeholder-shape renderer; the CC0 sprite and
  audio pipeline lands in M2 per the GDD milestone table.
- **Assumption:** player damage stays client-reported (D57) with a server-side
  range, damage, liveness, and rate check; full anti-cheat is out of scope.
- **Assumption:** the Shade uses 24 HP, 90 px/s, 10 contact damage per 500 ms,
  and 8 s respawn, matching the GDD night-1 anchors.
- **Assumption:** fire damage from a Shade is 4 per second within 24 px, applied
  by the server because both entities are server-owned.
- **Assumption:** downed players are ignored by enemies and cannot be revived in
  M1a; M1b replaces the placeholder with bleedout and revive.
- **Assumption:** a room that ends stays ended; there is no in-place restart
  until M1b's run summary.
- **Open:** exact pistol projectile speed (600 px/s proposed) and trail length
  are tuning values; they may change during P5 without a spec revision.

## References

- `docs/GDD.md` §5.2–§5.3 movement and dash, §6 campfire, §8 down/revive, §10
  enemies, §12 weapons, §13 arenas, §16 netcode authority, §20 architecture,
  §24 milestones.
- `conductor/archive/20261202-m0-foundation/spec.md` and `verification/integrated.md`.
- Decision log D57–D64 (authority split), D87–D92 (game feel), D82–D86 (arena
  spawning and hazards).
