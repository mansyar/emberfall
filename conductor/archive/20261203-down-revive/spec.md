# Down, Bleedout, and Revive - Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Turn death into the co-op verb. At 0 HP a player becomes a **wisp**: slow, dim,
harmless, and ignored by enemies. A server-tracked **20 s bleedout** ticks down
(half speed inside the firelight) and is visible to the whole team. An ally
holds `E` within 24 px to **revive** at 50% HP; the channel is 1.5 / 1.25 / 1.0 s
for 2 / 3 / 4 players, interrupts on damage, and decays rather than resetting.
Two or more downed players grant **Last Ember**. At zero bleedout the player
**spectates** until dawn. The track adds the wisp's **Help ping** and a
**revive count** in the summary, and bumps the wire protocol to **v4**.

## Problem / Motivation

Today `client/src/game/health.ts` documents downed as "permanent until dawn",
`canPlayerAct` blocks every input while downed, and the server has no bleedout or
revive state. `conductor/product.md` and GDD §4/§8 promise wisps and revives;
without them the shipped build is a solo-ish horde game missing its defining
co-op mechanic. The first sibling playtest would be unrepresentative.

## Goals & Success Metrics

- **Goal:** a 2-4 player night where a downed player is found, revived, and
  rejoins the fight.
- **Metric:** a two-client integration test proves down -> revive -> continue; a
  sibling playtest records at least one revive per run and players can find a
  wisp without voice guidance.

## Scope

### In Scope

- Wisp state, bleedout timer, ally revive, Last Ember, spectate-until-dawn,
  all-down wipe preserved
- Server-tracked bleedout shown to every client; server-validated revive
- Minimal `Q` Help ping for downed players
- Revive count in the end-of-run summary
- Protocol v4, codec, snapshot fields, dev-console `bleedout` command
- Unit, integration, and two-client E2E coverage; README/GDD sync

### Out of Scope

- Stoke / dawn flare (RM-2b)
- Full four-type ping wheel and alive-player pings (GDD §17.3 stays future)
- Reconnect, audio, bosses, new art assets, Tauri, meta-progression
- Balance changes beyond the numbers in this spec

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | At 0 HP the player becomes a wisp: moves at 40% speed, cannot fire/reload/dash, emits a 20 px light, drops carried embers once, and is ignored by enemies. | must |
| FR-2 | A downed player has a 20,000 ms bleedout that drains at 50% inside the firelight; remaining time is in every snapshot. | must |
| FR-3 | Holding `E` within 24 px (+8 px tolerance) channels a revive for 1.5/1.25/1.0 s at 2/3/4 players; damage interrupts, progress decays at 75%/s, and firing/dash are disabled while channeling. | must |
| FR-4 | The server grants a revive only when the requester is alive, the target is downed and not expired, both are in range, the phase is night, and the run is live; it sets HP to 50% of max and clears bleedout. | must |
| FR-5 | While 2+ players are down, survivors deal +25% damage and revive 50% faster (Last Ember). | must |
| FR-6 | At bleedout 0 the player spectates: input freezes, an overlay shows the dawn countdown, and dawn auto-revives at 50% (existing behavior). | must |
| FR-7 | All players down still ends the run immediately, even if the fire lives. | must |
| FR-8 | A downed player taps `Q` to broadcast a world-anchored Help ping, rate-limited to one per 2 s, visible for 3 s. | must |
| FR-9 | The end-of-run summary shows the local player's revive count. | should |
| FR-10 | Protocol v4 adds `revive`, `helpPing` (client), `revived`, `reviveBurst`, and `helpPingEvent` (server) messages plus `bleedoutMs` and `revives` per player; malformed payloads are rejected. | must |
| FR-11 | Wisp and rings render with existing art (tinted survivor + glow) and with shapes under `?art=off`; reduced motion is respected. | must |
| FR-12 | `dev bleedout <seconds>` sets a player's remaining bleedout (0 expires it) for QA and E2E. | should |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Snapshot cadence stays 20 Hz; growth is at most 3 bytes per player. |
| NFR-2 | Bleedout and revive outcomes are server-authoritative; a client cannot grant HP to another player. |
| NFR-3 | No new art assets; no server, content, or economy change beyond the specified fields. |
| NFR-4 | Tests use fake timers and deterministic fixtures; no real-time sleeps. |
| NFR-5 | State is never color-only: text + ring + icon; contrast meets the existing HUD rules. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | Unit: a downed avatar has 0 HP, 40% speed, blocked fire/reload/dash, and drops embers exactly once. | FR-1 |
| AC-2 | Unit/integration: 1,000 ms outside the light removes 1,000 ms; inside removes 500 ms; the snapshot value matches; 0 derives spectating. | FR-2 |
| AC-3 | Unit: channel durations are 1,500/1,250/1,000 ms; release decays the bar at 75%/s; damage cancels; completion emits exactly one intent. | FR-3 |
| AC-4 | Integration: valid revive grants 50% max HP; 33 px, downed requester, expired target, dawn, and ended run are rejected; a double revive grants once. | FR-4 |
| AC-5 | Unit: 2+ downed yields 1.25x damage and 1.5x revive speed; 1 downed yields neither. | FR-5 |
| AC-6 | Client: bleedout 0 freezes input and shows the overlay; the next dawn restores 50% HP and input. | FR-6 |
| AC-7 | Server: all players down at one tick still produces defeat (existing test stays green). | FR-7 |
| AC-8 | Integration: a downed ping reaches all clients once; a second within 2 s is rejected; the marker expires at 3 s. | FR-8 |
| AC-9 | Client unit: victory and defeat summaries render `Revives N` from the local count. | FR-9 |
| AC-10 | Codec unit: v4 round-trips every new message and both fields; bad values throw; the snapshot budget test shows <=3 bytes/player growth. | FR-10 |
| AC-11 | Client unit/render: art-on wisp is a tinted sprite + glow; art-off uses shapes; reduced motion suppresses pulses. | FR-11 |
| AC-12 | Dev unit: `bleedout 5` sets 5,000 ms and `bleedout 0` expires. | FR-12 |
| AC-13 | `bun run verify`, `bun run test:integration`, and the container E2E pass, including a two-client down-and-revive case. | FR-1-FR-12 |

## Edge Cases

- Reviver takes damage or releases `E` mid-channel; progress decays, never jumps
  to full.
- Target's bleedout hits 0 on the same tick the revive completes; the server
  rejects because remaining is 0.
- Two allies revive the same target; first wins, second is rejected, revives
  count once.
- Dawn arrives mid-channel; the auto-revive wins and the intent is rejected.
- Revive at 32 px due to 20 Hz position jitter; tolerance accepts it.
- Ping spam; cooldown rejects extra pings.
- Downed player's tab is backgrounded; the server clock still expires them
  correctly.
- Disconnect while downed; roster removal clears the state, no ghost timer.
- Solo run; no revive prompts, but bleedout and all-down wipe behave normally.
- Fire dies while a revive is in progress; the run ends and the channel stops.
- Expired spectator at dawn; auto-revive restores them like any downed player.

## Dependencies

- **Tracks:** none - all prior tracks are merged at `cc3dd14`.
- **External:** none.

## Open Questions & Assumptions

- **Assumption:** spectate on a fixed one-screen camera is a local overlay +
  frozen input, not a camera mode.
- **Assumption:** revive progress is shown to the reviver; everyone else sees the
  bleedout ring and a revive burst on completion.
- **Assumption:** the summary counts revives performed by the local player,
  matching the local kill count.
- **Assumption:** channeling blocks fire and dash but allows movement; leaving
  32 px cancels.
- **Assumption:** the wisp's 20 px light is visual only; enemies already ignore
  downed players.
- **Assumption:** `Q` tap is the Help ping; the future wheel extends the same
  key.
- **Question:** the sibling playtest decides whether the 20 s clock and 50%
  revive HP feel right.

## References

- `docs/GDD.md` §4 (Core Loop), §5.1 (Controls), §8 (Down/Revive), §17.3 (Ping
  wheel)
- `conductor/product.md`
- `client/src/game/health.ts`, `client/src/game/control.ts`,
  `server/src/sim/world.ts`, `server/src/dev.ts`, `shared/src/protocol.ts`
