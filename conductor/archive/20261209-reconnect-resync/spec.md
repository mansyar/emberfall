# Spec: Reconnect — 60s window, token, and 50% HP respawn

**Track ID:** 20261209-reconnect-resync
**Type:** feature
**Priority:** medium
**Status:** Draft
**Roadmap:** RM-6 (conductor/roadmap.md) — "Reconnect: 60 s window, token, and 50% HP respawn"; unblocks RM-23 Host migration.
**Branch:** feat/20261209-reconnect-resync

## Overview

Today a dropped connection ends a player's participation in the run: the
server-owned disconnect path removes the player and there is no way back in.
This track adds server-authoritative reconnect: each run seat gets an opaque
per-run token, a 60-second rejoin window on disconnect, a full-snapshot
resync on rejoin, and a 50% HP respawn near the fire. The run continues
without pause while a player is away; on expiry the seat is forfeited.

Decisions below were made in the spec interview (2026-12-08): 60s window +
token; entity removed from play while away; 50% HP respawn near the fire;
slot forfeited on expiry; latest session wins on duplicate rejoin; rejoin
allowed in any phase; uniform rules (no pause, no host special case);
`sessionStorage` client-side with hash-only server storage; downed timers
frozen while away; full snapshot then deltas; auto-retry client UX with
countdown; subtle away marker for room-mates; standard verification bar.

## Functional Requirements

### FR-1: Token issuance and storage

- On joining a run, the server issues an opaque, unguessable per-run
  reconnect token bound to that player's seat.
- The server stores only a hash of the token; the raw token is never logged
  or persisted server-side.
- The token is valid only for its run and only until the run ends or the
  seat is forfeited (FR-8). A new run requires a new token.

### FR-2: Disconnect → away state

- On socket close, the server-owned disconnect path
  (`server/src/session.ts`) marks the seat **away** instead of permanently
  removing the player: the player entity leaves play immediately (cannot be
  hit, blocks nothing, draws no enemy attention) and a **60-second** rejoin
  window starts on the server clock.
- While away, the player's downed/bleedout and revive timers are **frozen**
  (no permanent death while disconnected).
- The run continues unaffected in all phases (lobby, night, dawn, boss
  nights). No pause, no host special case — the host disconnecting is an
  ordinary away seat.

### FR-3: Rejoin validation

- A rejoin presenting a valid token inside the window reactivates the seat.
- **Latest session wins:** a second successful rejoin closes any previous
  socket for that seat; the stale socket cannot act.
- Unknown, mismatched, expired, or post-forfeit tokens are rejected; the
  client falls back to the lobby/new-run path (FR-6). REQ: validation is
  server-side only; the client never decides acceptance.

### FR-4: Respawn on rejoin

- Rejoining places the player at the existing valid spawn position near the
  fire/stoke vicinity, at **50% of max HP**.
- A player who dropped while downed returns **downed** at 50% HP; the
  existing revive/bleedout model applies unchanged from there.

### FR-5: Resync

- On rejoin the server sends a **full snapshot** over the existing sync
  channel; the client replaces its state wholesale, then normal deltas
  resume. No delta-replay buffer is kept.
- Post-resync client state must equal a fresh joiner's state for the same
  run (same snapshot contract; snapshot size target < 2 KB unchanged).

### FR-6: Client token storage and UX

- The client stores the token in `sessionStorage` (survives refresh, dies
  with the tab) and clears it on run end, forfeit, and new-run join.
- On drop, the client shows "Reconnecting… (Ns)" with a text countdown and
  auto-retries until the window expires; a manual rejoin button is the
  fallback. The countdown is text, not color alone.
- On expiry or rejection the client returns to the lobby/new-run path
  without crashing or leaking the stale token into a new run.

### FR-7: Room visibility

- Other players see a subtle **away marker** for the absent seat. No
  countdown is shown to the room; no other UI or gameplay change.

### FR-8: Expiry and forfeit

- At window expiry the seat is permanently forfeited: token invalidated,
  seat freed, and player-count scaling updated under the existing removal
  rules (`removePlayer` path semantics).
- Solo runs: expiry ends the run through the existing run-end flow.
- A forfeited player rejoining later is a new run/lobby join, never a
  resurrection of the old seat.

### FR-9: Protocol

- Reuse existing messages where possible. New fields (e.g. away flag,
  window-remaining hint) only if genuinely required; any wire change bumps
  the protocol version with history documented in `shared/src/protocol.ts`
  (v9 precedent) and codec snapshot-size guards kept green.

### FR-10: Boss-night interplay

- Rejoin is permitted during boss nights (including night 7); this track
  changes **no** boss mechanics, telegraphs, or targeting rules. The away
  entity is simply absent from play (FR-2). This track is independent of
  20261209-the-gaunt-second-boss and must merge in either order.

## Non-Functional Requirements

### NFR-1: Server authority

Token validation, window timing, and forfeit are decided server-side on the
server clock. Clients cannot extend their own window.

### NFR-2: Budgets unchanged

60 fps client / 20 Hz server targets and the < 2 KB snapshot target are
unchanged; reconnect work happens off the hot path (join/drop/rejoin only).

### NFR-3: No new persistence

No accounts, no database, no cross-run or cross-restart tokens. Session
scope only (`sessionStorage` + in-memory server hash).

### NFR-4: Accessibility

Countdown and away states are communicated in text/shape, never color
alone, consistent with the project's telegraph rules.

## Acceptance Criteria

- AC-1: Joining a run issues a token; server code stores only its hash
  (unit-verifiable; no raw token in server state or logs).
- AC-2: Socket drop moves the seat to away and removes the entity from play
  immediately; run continues in every phase.
- AC-3: Rejoin with a valid token inside 60 s reactivates the seat at 50%
  max HP near the fire; a downed drop returns downed at 50%.
- AC-4: Downed timers are frozen while away (no bleedout death offline).
- AC-5: Duplicate rejoin leaves exactly one live socket (latest wins); the
  stale socket receives no further state and can issue no actions.
- AC-6: Rejoin after expiry or with a bad token is rejected; the seat is
  forfeited at expiry and the slot/scaling freed.
- AC-7: Post-rejoin client state equals fresh-join state (full snapshot).
- AC-8: Client auto-retries with a visible countdown, offers manual rejoin,
  and lands on the lobby path after expiry without errors.
- AC-9: Room-mates see the away marker and nothing else changes for them.
- AC-10: Solo disconnect + expiry ends the run via the existing flow.
- AC-11: Rejoin during a boss night works with boss behaviour unchanged.
- AC-12: Existing suites stay green at each phase's verification bar;
  integrated verification (integration + e2e smoke + smoke) passes before
  review.

## Out of Scope

- RM-23 Host migration (depends on this track; separate track).
- Drop-in joining for players who never held a seat; spectator mode.
- Delta replay / catch-up buffers; persistent accounts or cross-restart
  tokens.
- Any boss, enemy, card, or arena changes (RM-5/RM-21 territory).

## Assumptions / Open Tuning

- Exact spawn anchor = the existing near-fire spawn used by fresh joins
  (implementation detail, Phase 2).
- Away-marker presentation follows existing HUD/marker conventions
  (Phase 3 detail).
- The 60 s / 50% values are roadmap-fixed; future tuning belongs to RM-7.

## Dependencies

- None. Unblocks RM-23. Independent of 20261209-the-gaunt-second-boss
  (FR-10); brief merge-order flexibility in `tracks.md`/registry only.
