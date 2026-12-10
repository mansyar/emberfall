# Dev Console — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Add a dev-only console that lets a tester jump directly to any night, boss,
enemy mix, card build, or health/fire state without replaying the full run. All
commands are executed by the real server simulation, so the state a tester sees
is the state the game would have reached through normal play.

## Problem / Motivation

Testing M2 bosses, weapons, and card builds currently requires surviving five to
ten nights. That makes every balance pass, boss iteration, and review playtest
pay a five-to-ten-minute progression tax, and it makes automated E2E coverage of
late-run states impractical. A server-authoritative dev console removes that
tax without creating a second simulation that can disagree with the real game.

## Goals & Success Metrics

- **Goal:** a tester can reach any supported late-run state in under ten
  seconds and observe it in every connected client.
- **Metric:** two connected clients both see a forced night change and a forced
  enemy spawn within two seconds.

## Scope

### In Scope

- A server gate (`DEV_TOOLS=1`) and a JSON text command channel on the existing
  WebSocket.
- A broad allowlisted command set for progression, time, entities, players,
  loadouts, fire, collision, seed, and restart.
- Server-side command history and attribution.
- A client overlay behind `?dev=1`, with history, recall, and autocomplete.
- A `window.__emberfallDebug.dev(command)` API for tests.
- Production-gate, integration, and two-client E2E proof.
- A README section documenting local use.

### Out of Scope

- Arbitrary JavaScript or server-side code evaluation.
- Commands in production rooms; normal players never see this surface.
- Persistence of command history across restarts.
- A visual entity editor, timeline scrubber, or replay system.
- New gameplay content, bosses, weapons, cards, or arenas.
- Changes to the binary protocol or `PROTOCOL_VERSION`.
- Remote access to a production deployment.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | When `DEV_TOOLS=1`, the server accepts dev commands; when unset, it registers no dev handler and rejects text frames exactly as it does today. | must |
| FR-2 | Dev commands and results travel as JSON text frames on the existing `/ws`, capped at 4096 bytes, without changing the binary protocol or `PROTOCOL_VERSION`. | must |
| FR-3 | Only a joined player in an active room may run commands; every command is attributed to that player and rejected when the sender is not joined. | must |
| FR-4 | `help`, `state`, `players`, `enemies`, `cards`, and `loadout` report server truth, including night, phase, timers, fire, entities, cards, and player state. | must |
| FR-5 | `night <1-10>`, `skip`, `phase <night\|dawn>`, `clock <seconds>`, `pause <on\|off>`, and `timescale <0.25-4>` drive the real clock and world state. | must |
| FR-6 | `spawn <kind> <count>`, `spawnAt <kind> <x> <y>`, `clear`, `boss <warden\|gaunt>`, and `set <player\|enemy\|fire> <id\|-> <field> <value>` create, remove, or edit live entities through the real simulation. `boss` fails cleanly until the boss exists. | must |
| FR-7 | `heal`, `down`, `revive`, `hp <n>`, `teleport <x> <y>`, and `invuln <on\|off>` edit the calling player, or a named/id target when supplied. | must |
| FR-8 | `card <id>`, `clearCards`, and `embers <n>` edit server-owned loadouts and carried embers for the calling or targeted player, respecting stack limits. | must |
| FR-9 | `collision <on\|off>` toggles obstacle resolution for reported player movement and records the state in `state`. | must |
| FR-10 | `seed <code>` and `restart [seed]` reseed and restart the run deterministically; the seed is visible in `state`. | must |
| FR-11 | The server keeps the last 50 accepted and rejected commands with player id, timestamp, verb, result, and error, exposed by `log`. | must |
| FR-12 | With `?dev=1`, backtick opens a DOM overlay with an input, output, history recall, and autocomplete; the same commands are available through `window.__emberfallDebug.dev(command)`. | must |
| FR-13 | The command surface is an allowlist. No `eval`, dynamic import, shell, filesystem, or arbitrary code path exists. | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | With `DEV_TOOLS` unset, production behavior, wire format, and tests are unchanged; text frames are still rejected. |
| NFR-2 | Command parsing and dispatch cannot crash the tick; malformed, oversized, unknown, out-of-range, and unjoined commands return a structured error. |
| NFR-3 | No binary protocol or `PROTOCOL_VERSION` change; normal clients remain v3-compatible. |
| NFR-4 | A local command acknowledges within 250 ms and its effect appears in snapshots within 2 s. |
| NFR-5 | Dev command history is bounded to 50 entries and 4096-byte frames; no unbounded memory growth. |
| NFR-6 | New `shared/` and `server/` code meets the 80% coverage gate; `client/` remains excluded. |
| NFR-7 | No persistence and no database writes; dev state dies with the process. |
| NFR-8 | The README documents enabling the console locally, the safety gate, and the command list. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | With `DEV_TOOLS` unset, a text frame is rejected and no dev handler is reachable; the normal suite is unchanged. | FR-1, NFR-1 |
| AC-2 | In dev mode, `help`/`state`/`players`/`enemies`/`cards`/`loadout` return current server truth. | FR-4 |
| AC-3 | `night`, `skip`, `phase`, `clock`, `pause`, and `timescale` change the shared clock and all clients observe it. | FR-5 |
| AC-4 | `spawn`, `spawnAt`, `clear`, `set`, and `boss` create/remove/edit entities or return a clear unsupported error. | FR-6 |
| AC-5 | Healing, downing, reviving, HP edits, teleport, and invulnerability update server state and snapshots. | FR-7 |
| AC-6 | Card grants, clears, and ember edits update loadout/stats and respect stack limits. | FR-8 |
| AC-7 | Collision toggle, seed, and restart behave deterministically and are reported in `state`. | FR-9, FR-10 |
| AC-8 | The overlay opens only with `?dev=1`, supports history/autocomplete, and `window.__emberfallDebug.dev()` runs the same commands. | FR-12 |
| AC-9 | Malformed, oversized, unknown, out-of-range, and unjoined commands return errors without stopping the tick. | FR-3, FR-11, NFR-2, NFR-5 |
| AC-10 | Two clients in a dev container both see a forced night skip and a forced spawn. | FR-5, FR-6, NFR-4 |
| AC-11 | `bun run verify`, integration, and the dev E2E pass, with production-gate regression coverage. | FR-13, NFR-3, NFR-6, NFR-8 |

## Edge Cases

- `DEV_TOOLS=1` but no `?dev=1`: the server may accept commands, but no overlay
  is shown.
- `?dev=1` against a server without `DEV_TOOLS`: the overlay reports that the
  server has dev tools disabled.
- A player leaves or disconnects between command receipt and effect.
- Commands during dawn, victory, defeat, or an empty room.
- `night 10` followed by `skip` must respect the existing victory path.
- Restart while players are connected must preserve their sockets and
  reinitialize their world state.
- A card at max stacks; an unknown card id; a targeted player who is not in the
  room.
- Spawn at an occupied tile, inside an obstacle, or at an out-of-bounds point.
- `timescale` while paused and `pause` while already paused.
- A command that would exceed the 4096-byte frame or 50-entry history cap.

## Dependencies

- **Tracks:** `20261202-m1b-night-loop` (merged) for night, dawn, loadout, and
  ember state.
- **External:** none.

## Open Questions & Assumptions

- **Assumption:** the dev console is a local/self-hosted tool. Production
  Coolify never sets `DEV_TOOLS`, and the track does not add remote auth.
- **Assumption:** "any player in a dev-enabled room" is acceptable because the
  server flag is the gate; every command is logged and attributed.
- **Assumption:** `boss` is wired to the command surface now but returns
  `unsupported` until M2 adds boss kinds. M2 will teach the command the new
  kinds rather than replace it.
- **Assumption:** live `set` edits cover numeric fields on players, enemies, and
  the fire; structural edits (new fields, new kinds) are code changes.
- **Question:** should a later version add a room-level `dev` flag so a single
  production server can host dev rooms? Not needed while dev servers are local.

## References

- `docs/GDD.md` §16 (authority), §20 (architecture)
- `conductor/workflow.md` (verification and coverage)
- `conductor/archive/20261202-m1b-night-loop/spec.md` (night loop state)
- `client/src/debug.ts` (existing `?debug=1` bridge)
