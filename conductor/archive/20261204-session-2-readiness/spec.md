# Specification: Session-2 Readiness - Legibility and End-of-Run Actions

## Overview

Session 1 produced four findings and two of them are High: the fixed wide view
makes the player and the bullet hard to see, and a finished run offers no
restart or lobby exit, so the only way out is a page reload that drops the
room. This track fixes both before the next playtest, so session 2 can measure
the fun and social gates instead of fighting the interface.

It covers roadmap RM-12 (legibility) and RM-13 (end-of-run actions) in one
branch because neither half alone unblocks a session: a readable game without a
restart still strands the family, and a restart without readable characters
still yields no signal.

## Problem

The shipped build renders a `PLAYER_RADIUS_PX = 6` body (12 px across, roughly
1.7% of the 720 px design height) in a fixed 1280x720 view, with a 3 px pistol
core and particle spawn groups between 0.35 and 0.9. The host could not track
their own character or their shots, and the VFX read larger than the people
shooting them - so a night-4 wipe in about five minutes cannot be attributed to
difficulty rather than to not seeing the threat.

Separately, `#ended` carries a title and a summary line but no controls. The
only restart control is `#victory-restart` inside the dawn victory panel, and
its handler reloads the page, which closes the socket and loses the room. The
protocol has no `restart` or `leave` message, and the server's `restartRun`
exists but is reachable only through dev commands.

## Goals & Success Metrics

- In a four-player run, every player can point at their own character and their
  own shot within a second of looking (host judgement in session 2).
- No session needs a page reload to play another run: restart happens in place
  and keeps the room code.
- No frame-rate regression at four players and forty enemies against the
  recorded 240 fps headed baseline.
- Session 2 records zero reload-to-restart events.

## Scope

**In scope**

- A follow camera with bounded zoom, a dead zone, smoothing, arena clamping, and
  a `?camera=fixed` fallback to the shipped view.
- A larger player body, a wider pistol core with a longer trail, and VFX scaled
  to the new body size.
- Protocol v5: `restart` and `leave` client messages with server-side room
  reset and roster removal.
- Restart and Back to lobby on the defeat overlay, plus the existing summary.
- README controls and the GDD view/camera delta (D04 and §5.4).
- Container E2E proof of wipe -> restart -> readable and leave -> lobby.

**Out of scope**

- Tuning, pacing, enemy counts, card balance, and difficulty presets.
- Stoke and the dawn flare (RM-11), bosses, audio, weapons.
- Reconnect, host migration, settings, and presets (RM-6).
- New art assets, new arenas, mobile or touch input.

## Functional Requirements

| ID    | Requirement                                                                                                                                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-1  | The renderer follows the local player with a smoothed camera and a dead zone; zoom stays within 1.6-2.0 and the view never shows outside the arena bounds.                        |
| FR-2  | `?camera=fixed` restores the shipped fixed 1280x720 view; the flag changes presentation only, never gameplay.                                                                   |
| FR-3  | The player body renders at roughly 10 px radius (from 6) with the sprite or shape scaled to match; collision and movement radius stay unchanged.                                |
| FR-4  | The pistol projectile renders a wider core (from 3 px) and a longer trail; damage, cadence, projectile speed, and reload timing are unchanged.                                   |
| FR-5  | Particle groups, the revive burst ring, and the wisp glow scale with the body so no effect reads more than roughly twice a character's size.                                     |
| FR-6  | Protocol v5 adds a `restart` client message; the server resets the run in place for the whole room, keeps the room code, and every client returns to night 1 with full HP and the same roster. |
| FR-7  | Restart is available from the ended state and by a downed or spectating player; the caller does not need to be alive or the host.                                                |
| FR-8  | Protocol v5 adds a `leave` client message; the server removes the player from the room, closes the socket, the client returns to the lobby with the room code cleared, and the remaining roster updates. |
| FR-9  | The defeat overlay offers Restart and Back to lobby alongside the existing nights, kills, and revives line.                                                                       |
| FR-10 | Aim, fire cadence, reload duration, movement speed, dash, and enemy contact behaviour are unchanged; this track moves the picture, not the gun.                                  |
| FR-11 | With reduced motion enabled the camera snaps instead of smoothing; zoom and dead zone still apply.                                                                                |
| FR-12 | The debug bridge exposes camera mode and zoom plus the restart and leave actions, and README documents `?camera=fixed`.                                                           |

## Non-Functional Requirements

| ID    | Requirement                                                                                                                    |
| ----- | ------------------------------------------------------------------------------------------------------------------------------ |
| NFR-1 | No frame-rate regression at four players and forty enemies against the recorded 240 fps headed baseline.                        |
| NFR-2 | A client on protocol v4 is rejected at join with a clear version mismatch, never a silent desync.                               |
| NFR-3 | The camera never reveals the void outside the arena and never clips the HUD or the downed/ended overlays.                       |
| NFR-4 | No new art assets or downloads; existing sprites, shapes, and effect textures only.                                             |
| NFR-5 | Restart is atomic for the room: no client observes a half-reset run or a stale night counter.                                   |

## Acceptance Criteria

| ID    | Criterion                                                                                                          | Maps to |
| ----- | ------------------------------------------------------------------------------------------------------------------ | ------- |
| AC-1  | In a four-player run the local character is at least ~1.7x its current on-screen size and stays inside the view.    | FR-1, FR-3 |
| AC-2  | `?camera=fixed` reproduces the shipped view and changes no gameplay values (covered by unit assertions).            | FR-2 |
| AC-3  | A fired shot is visibly traceable across the frame; fire cadence, damage, and reload are unchanged by tests.        | FR-4, FR-10 |
| AC-4  | Reduced motion snaps the camera and still clamps it to the arena.                                                   | FR-11 |
| AC-5  | VFX, revive ring, and wisp glow are within the new proportional budget; unit tests pin the scale factors.           | FR-5 |
| AC-6  | Two clients restart from the defeat overlay and both land on night 1, full HP, same roster, same room code.         | FR-6, FR-7, NFR-5 |
| AC-7  | A downed and a spectating player can each trigger restart.                                                          | FR-7 |
| AC-8  | Back to lobby removes the player from the roster and leaves the tab on the lobby screen with no room code.          | FR-8 |
| AC-9  | The defeat overlay shows Restart and Back to lobby and keeps the nights/kills/revives summary.                       | FR-9 |
| AC-10 | A protocol v4 client is refused at join with a version mismatch error.                                              | NFR-2 |
| AC-11 | Container E2E: wipe, restart, play night 1; and leave to lobby; both green.                                         | FR-1 to FR-9 |
| AC-12 | README and GDD D04/§5.4 describe the follow camera, the fixed fallback, and the end-of-run actions.                 | FR-12 |
| AC-13 | Frame rate at four players and forty enemies is at or above the 240 fps baseline.                                   | NFR-1 |

## Edge Cases

- **Camera at arena edges:** clamping wins over follow; the player may sit off
  centre near a wall rather than revealing the void.
- **Four players far apart:** the camera follows only the local player; there is
  no split screen and no group framing.
- **Restart while a player is downed or spectating:** the reset clears downed,
  bleedout, and spectate state for everyone.
- **Restart during dawn or an offer:** the pending card offer is discarded with
  the run.
- **Leave mid-run:** the room continues with the remaining players; if the
  leaver was the last player the room is cleaned up as today.
- **Leave before the run starts:** the lobby roster updates and the room code
  stays valid for the others.
- **Old client:** rejected at join with the mismatch message; no partial state.
- **`?camera=fixed` plus dev tools:** dev verbs keep working and the fixed view
  matches the pre-track build closely enough for E2E screenshots.

## Dependencies

- `20261203-down-revive` - merged; protocol is at v4 and the revive loop is the
  newest wire surface.
- `20261204-first-sibling-playtest` - merged; its findings define F1-F3 and the
  keep-constraint on aim and reload.
- No external dependency; the work is local and testable.

## Open Questions & Assumptions

- Follow camera over a smaller world, per the decision recorded in
  `conductor/roadmap.md`; the design space and distance constants stay put.
- Assumed default zoom about 1.75 with a dead zone near 48 px and smoothing near
  90 ms; the spec fixes the ranges, the plan picks final values.
- Assumed any player may restart, without a vote, because the alternative adds a
  lobby mechanic this track does not need.
- Assumed leaving is client-initiated and irreversible for that player; there is
  still no reconnect (RM-6).

## References

- `docs/playtest/session-1/findings.md` - F1, F2, F3, F4.
- `conductor/roadmap.md` - RM-12, RM-13, and the session-1 solution notes.
- `docs/GDD.md` D04 and §5.4 - the view description that this track supersedes.
- `client/src/game/constants.ts`, `client/src/render/playfield.ts`,
  `client/src/render/vfx.ts` - the current scales.
- `shared/src/protocol.ts`, `server/src/sim/world.ts` - v4 wire surface and the
  dev-only `restartRun`.
- `conductor/archive/20261203-down-revive/` - precedent for a protocol bump,
  client presentation, and two-client E2E.
