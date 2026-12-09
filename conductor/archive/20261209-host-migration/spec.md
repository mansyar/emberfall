# Host migration (RM-23) — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

GDD D78 (§16.3) promises: "the room creator controls difficulty and start; if
the host leaves, the next player is promoted." Today no host identity exists
anywhere in the shared protocol or the server; RM-17 made the room creator pick
the difficulty preset at creation (locked for the run), which implements the
difficulty half of D78 implicitly but unnamed, and nothing transfers on leave.
This track names the host, tracks it authoritatively on the server, transfers
it deterministically when the host permanently leaves, and makes it visible in
the client roster.

## Problem / Motivation

Players cannot tell who hosts a room, and there is no succession rule if the
creator leaves mid-run. Any future host-gated surface (lobby start, arena
selection in RM-21) needs a stable, observable host identity first. Without
this track, D78 stays unimplemented and every later authority feature has to
invent its own notion of host.

## Goals & Success Metrics

- **Goal:** Exactly one server-tracked host per non-empty room (initially the
  creator), promoted deterministically on permanent leave, visible to all
  clients via the snapshot.
- **Metric:** AC-1–AC-6 pass (integration + e2e); no existing test regressions;
  zero sim/gameplay behavior change.

## Scope

### In Scope

- Server-side host identity: room creator is initial host; join order tracked.
- Promotion on host explicit leave or reconnect-window (60s) expiry, to the
  earliest-joined remaining seat-holder.
- Snapshot carries authoritative `isHost` per player; late joiners and
  reconnectors converge from snapshots.
- Client roster host badge and a host-changed toast naming the new host.
- Unit/integration/e2e coverage of promotion, window-keeps-host, expiry,
  no-reclaim, AFK/downed-keeps-host, and late-joiner correctness.

### Out of Scope

- Lobby / start gate (host presses Start) — deferred; arena selection with
  RM-21 is where pre-run choices land.
- Kick, host vote, mid-run preset/difficulty change.
- Peer-to-peer authority migration; the server remains sole authority.
- Persistence of host identity (in-memory room state only).
- Run It Back host inheritance semantics beyond "creator of the new room is
  its host" (falls out of creation).

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | The server records the room creator as the initial host; a non-empty room has exactly one host at all times. | must |
| FR-2 | When the host explicitly leaves or the 60s reconnect window expires while the host is absent, host promotes to the earliest-joined remaining seat-holder. | must |
| FR-3 | A disconnect inside the 60s window does not transfer host; rejoin restores the seat. A former host rejoining after promotion does not reclaim host. | must |
| FR-4 | An AFK or downed host retains host status. | must |
| FR-5 | Snapshots carry authoritative per-player `isHost`; a late joiner sees the correct current host from snapshots alone. | must |
| FR-6 | The client roster shows a host badge, and a host change produces a visible toast naming the new host. | must |
| FR-7 | When the last player leaves, the room becomes hostless and follows the existing empty-room expiry rule. | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | No simulation or gameplay behavior change; host is metadata and must not affect the tick, spawning, or authority of world state. |
| NFR-2 | Protocol change is additive within the repo's binary snapshot format (versioned as the format requires); same-version clients only. |
| NFR-3 | No persistence; host state is in-memory room state, lost on server restart like the rest of the room. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | Integration: host leaves a multi-player room → earliest-joined remaining player carries `isHost` in snapshots. | FR-1, FR-2 |
| AC-2 | Integration: host disconnects and rejoins inside 60s → same seat restored, still host. | FR-3 |
| AC-3 | Integration: host disconnects and the window expires → promotion fires; the former host rejoining afterwards is not host. | FR-2, FR-3 |
| AC-4 | Integration/unit: AFK host and downed host both retain host. | FR-4 |
| AC-5 | E2E: two clients — host leaves → survivor sees the badge move and a toast naming the new host; a late joiner sees the correct host. | FR-5, FR-6 |
| AC-6 | Unit/integration: room creation makes the creator host; the last player leaving leaves the room hostless under the existing expiry rule. | FR-1, FR-7 |

## Edge Cases

- Host disconnects while another player is also inside their reconnect window:
  promotion targets seat-holders whose window has not expired, earliest join
  order first.
- Promoted host disconnects inside the window: host stays (FR-3) until leave
  or expiry, then promotes again by the same rule.
- Solo host leaves: room empties (FR-7); no promotion target exists.
- Host is downed or AFK at promotion time for someone else: eligibility is
  seat-holding + join order only (FR-4), never game state.

## Dependencies

- **Tracks:** RM-6 reconnect (`20261209-reconnect-resync`) — complete, merge
  commit ancestor of `main` @ `49592a9`. Roadmap item RM-23.
- **External:** none.

## Open Questions & Assumptions

- **Assumption:** D78's "controls difficulty and start" authority is satisfied
  by creator-at-creation actions already shipped (preset pick at creation
  in RM-17, combat starts on room creation). A lobby start gate is deferred
  to the RM-21 arena-selection flow work.
- **Assumption:** Promotion eligibility = current seat-holders ordered by join
  sequence; game state (AFK, downed, spectating) does not affect eligibility.
- **Assumption:** The snapshot format change is additive and carries the
  format's existing versioning; no cross-version client support is required.

## References

- GDD §16.3 (D78 host, D63 60s rejoin, D30 auto-AFK, D72 solo pause).
- RM-17 archive (`20261209-settings-presets-solo-pause`): creator picks preset
  at creation, locked for the run.
- Roadmap RM-23.
