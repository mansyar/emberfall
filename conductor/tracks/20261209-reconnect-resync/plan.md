# Plan: Reconnect — 60s window, token, and 50% HP respawn

**Track ID:** 20261209-reconnect-resync
**Spec:** spec.md in this directory
**Base:** origin/main @ b4ff41291bcd9995783c10073582027f7989ff5a
**Branch:** feat/20261209-reconnect-resync

## Phases

### Phase 1: Server session, token, and away window

- Issue opaque per-run reconnect token on join; store hash only (FR-1).
- Server-owned disconnect path (`server/src/session.ts`) marks seat away:
  entity out of play, 60s window on server clock, downed timers frozen
  (FR-2). Expiry forfeits seat and frees scaling slot (FR-8, solo ends run).
- Unit tests for token lifecycle, away transitions, frozen timers, expiry.

**Touches:** `server/src/session.ts`, `server/src/sim/world.ts`,
`server/src/sim/stoke.ts`, `server/src/server.ts` (wiring only),
`tests/unit/*`.
**Verify:** `bun run test`.

### Phase 2: Rejoin validation and full-snapshot resync

- Token-validated rejoin (FR-3): latest session wins, stale socket closed;
  invalid/expired rejected server-side.
- Respawn near fire at 50% max HP; downed-drop returns downed (FR-4).
- Full snapshot on rejoin via existing channel (FR-5); protocol fields only
  if needed, version bump documented per FR-9.
- Integration tests: drop→rejoin happy path, duplicate rejoin, expiry
  rejection, boss-night rejoin with unchanged boss behaviour (FR-10).

**Touches:** `shared/src/protocol.ts`, `shared/src/codec.ts`,
`server/src/handlers.ts`, `server/src/session.ts` (join/leave wiring),
`tests/integration/*`.
**Verify:** `bun run test && bun run test:integration`.

### Phase 3: Client reconnect UX

- `sessionStorage` token lifecycle (FR-6): store on issue, clear on run
  end/forfeit/new run.
- Auto-retry with text countdown + manual fallback; expiry → lobby path
  (FR-6). Away marker for room-mates (FR-7).
- Client-side tests where the harness supports them; build/lint clean.

**Touches:** `client/src/net/*`, `client/src/game/*`, `client/src/ui/*`,
`client/src/render/*` (away marker only), `tests/e2e/*` (as applicable).
**Verify:** `bun check -b && bun lint && bun fmt --check && bun run build`.

### Phase 4: Integrated verification

- Run integration + e2e smoke + smoke suites; record results; fix only
  failures inside this track's scope (separate fix commits if needed).

**Touches:** none planned (verification only).
**Verify:** `bun run test:integration && bun run test:e2e:smoke && bun run smoke`.

## Notes

- Phase file sets are disjoint to keep commits clean; shared protocol
  changes land in Phase 2 and Phase 3 compiles against them.
- No boss/arena/card code is touched (FR-10, Out of Scope).
- Registry (`conductor/tracks.md`) and any `tracks.md` merge-order note
  resolve trivially against 20261209-the-gaunt-second-boss.
