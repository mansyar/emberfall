# Plan: Reconnect — 60s window, token, and 50% HP respawn

**Track ID:** 20261209-reconnect-resync
**Spec:** spec.md in this directory
**Base:** origin/main @ b4ff41291bcd9995783c10073582027f7989ff5a
**Branch:** t3/complete-reconnect-resync

> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Server session, token, and away window

- **Goal:** Per-run opaque token (hash-only server-side) and server-owned away state on disconnect: entity out of play, 60s server-clock window, downed timers frozen, expiry forfeits seat.
- **Depends on:** none
- **Covers:** FR-1, FR-2, FR-8, NFR-1, NFR-3, AC-1, AC-2, AC-4, AC-6, AC-10
- **Touches:** `server/src/session.ts`, `server/src/sim/world.ts`, `server/src/sim/stoke.ts`, `server/src/server.ts`, `tests/unit/*`
- **Verification:** `bun run test`
- **Status:** verified

- [x] **P1.T1: Issue opaque per-run reconnect token on join; store hash only** — covers: FR-1, AC-1
- [x] **P1.T2: Server-owned disconnect path marks seat away: entity out of play, 60s window on server clock, downed timers frozen** — covers: FR-2, AC-2, AC-4
- [x] **P1.T3: Expiry forfeits seat, invalidates token, frees scaling slot; solo expiry ends run via existing flow** — covers: FR-8, AC-6, AC-10
- [x] **P1.T4: Unit tests for token lifecycle, away transitions, frozen timers, expiry** — covers: AC-1, AC-2, AC-4, AC-6, AC-10

## Phase 2: Rejoin validation and full-snapshot resync

- **Goal:** Token-validated rejoin (latest session wins), 50% HP near-fire respawn (downed returns downed), full-snapshot resync over the existing channel.
- **Depends on:** Phase 1
- **Covers:** FR-3, FR-4, FR-5, FR-9, FR-10, AC-3, AC-5, AC-6, AC-7, AC-11
- **Touches:** `shared/src/protocol.ts`, `shared/src/codec.ts`, `server/src/handlers.ts`, `server/src/session.ts`, `tests/integration/*`
- **Verification:** `bun run test && bun run test:integration`
- **Status:** verified

- [x] **P2.T1: Token-validated rejoin; latest session wins and stale socket is closed/cannot act; invalid or expired tokens rejected server-side** — covers: FR-3, AC-5, AC-6
- [x] **P2.T2: Respawn near fire at 50% max HP; downed-drop returns downed at 50% HP** — covers: FR-4, AC-3
- [x] **P2.T3: Full snapshot on rejoin via existing channel; protocol fields only if needed, version bump documented per FR-9** — covers: FR-5, FR-9, AC-7
- [x] **P2.T4: Integration tests: drop→rejoin happy path, duplicate rejoin, expiry rejection, boss-night rejoin with unchanged boss behaviour** — covers: AC-3, AC-5, AC-6, AC-7, AC-11

## Phase 3: Client reconnect UX

- **Goal:** sessionStorage token lifecycle, auto-retry with countdown and manual fallback, expiry-to-lobby path, and away marker for room-mates.
- **Depends on:** Phase 2
- **Covers:** FR-6, FR-7, NFR-4, AC-8, AC-9
- **Touches:** `client/src/net/*`, `client/src/game/*`, `client/src/ui/*`, `client/src/render/*`, `tests/e2e/*`
- **Verification:** `bun check -b && bun lint && bun fmt --check && bun run build`
- **Status:** verified

- [x] **P3.T1: sessionStorage token lifecycle: store on issue, clear on run end/forfeit/new run** — covers: FR-6, AC-8
- [x] **P3.T2: Auto-retry with text countdown plus manual fallback; expiry or rejection returns to lobby/new-run path** — covers: FR-6, AC-8
- [x] **P3.T3: Subtle away marker for room-mates (text/shape, not colour alone)** — covers: FR-7, NFR-4, AC-9
- [x] **P3.T4: Client-side tests where the harness supports them; build/lint clean** — covers: AC-8, AC-9

## Phase 4: Integrated verification

- **Goal:** Run integration + e2e smoke + smoke suites; record results; fix only failures inside this track's scope.
- **Depends on:** Phase 3
- **Covers:** AC-12, FR-10
- **Touches:** none
- **Verification:** `bun run test:integration && bun run test:e2e:smoke && bun run smoke`
- **Status:** verified

- [x] **P4.T1: Run integration, e2e smoke, and smoke suites and record results** — covers: AC-12
- [x] **P4.T2: Fix only in-scope failures (separate fix commits if needed)** — covers: AC-12, FR-10

## Notes

- Phase file sets are disjoint to keep commits clean; shared protocol
  changes land in Phase 2 and Phase 3 compiles against them.
- No boss/arena/card code is touched (FR-10, Out of Scope).
- Registry (`conductor/tracks.md`) and any `tracks.md` merge-order note
  resolve trivially against 20261209-the-gaunt-second-boss.
