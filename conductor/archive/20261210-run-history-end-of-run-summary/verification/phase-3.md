# Phase 3 Verification — Records protocol (WebSocket fetch + clear)

- **Track:** 20261210-run-history-end-of-run-summary
- **Phase:** 3 — Records protocol (WebSocket fetch + clear)
- **Date:** 2026-12-10
- **Branch:** `feat/20261210-run-history-end-of-run-summary`
- **Base:** `cfa1845` (chore(conductor): Record phase 2 verified (SQLite writer))
- **Head:** `8a05882` + this evidence commit
- **Result:** verified

## Summary

Protocol v18 adds `recordsRequest`/`clearStats` (client → server, bearer D103
token) and `recordsResponse`/`recordsCleared` (server → client) as tags
31–34. The store gains `RECORDS_LIMIT` (20, aliasing the shared
`MAX_RECORDS_RUNS` wire cap), `getRecords(token)` (token-scoped join ordered
`ended_at DESC, rowid DESC` under `LIMIT`, bests derived in SQL:
`MAX(nights_reached)`, `MAX(revives)`, `MIN(duration_s)` over victories only,
`COUNT(*)`), and `clearPlayer(token)` (one transaction: delete caller's
`run_players`, then `players`, then any `runs` row left with zero
participants). Handlers scope strictly to the token in the message (join's
non-empty ≤128-char rule), work before any join, answer unknown/invalid
tokens and store-less servers with empty history (clear always acks), and a
bare query never creates a `players` row. `server/src/session.ts` needed only
an empty-string `databasePath` guard so a store-less boot is expressible via
env; no new session seams were required.

## Commits

| Commit | Subject |
|---|---|
| `0938944` | test(server): cover records protocol and store queries (FR-6, FR-7) |
| `562c9b2` | feat(server): serve token-scoped run records and clear-stats (FR-6, FR-7) |
| `6e189ab` | style: format run-store records probe tests |
| `8a05882` | fix(client): handle v18 records frames in message switch |

## Commands

| Layer | Command | Exit | Summary |
|---|---|---|---|
| Unit (red) | `bunx vitest run tests/unit/run-store.test.ts tests/unit/protocol-messages.test.ts` | 1 | 2 failed pre-implementation (`store.getRecords is not a function`; records round-trip threw in codec) — expected test-first red |
| Unit (targeted) | `bunx vitest run tests/unit/run-store.test.ts tests/unit/protocol-messages.test.ts tests/unit/presets.test.ts tests/unit/protocol-codec.test.ts tests/unit/snapshot-budget.test.ts tests/unit/reconnect-session.test.ts tests/unit/server-handlers.test.ts` | 0 | 7 files, 216 tests passed (incl. new records probe scenario + v18 round-trip) |
| Integration (targeted) | `bunx vitest run tests/integration/run-records.test.ts tests/integration/run-history.test.ts` | 0 | 2 files, 10 tests passed (one initial fixture ordering fix: DB dump `ORDER BY id`) |
| Integration (brief) | `bun run test:integration` | 0 | 25 files, 187 tests passed on first full run (known night-loop flake did not trigger) |
| Full verify | `bun run verify` | 0 | typecheck (281 files), lint, format check (308 files), unit tests, client+server build. Reached green after two fixes: a possibly-undefined comparison in the new integration test, and the client's exhaustive message switch (below) |
| E2E | `bun run test:e2e` (against `DEV_TOOLS=1` dev server, `DATABASE_PATH` pointed at a temp file) | 1 | 27 passed, 1 failed: `arenas.spec.ts` creator-picked pond timed out under full-suite load — the same known flake as Phase 2 |
| E2E (rerun) | `bunx playwright test tests/e2e/arenas.spec.ts --grep "creator-picked pond"` | 0 | 1 passed standalone (47.3s) — load flake confirmed, not a regression; v18 client switch change is ignore-only |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| AC-8 | Records response contains only the caller's rows, newest first, capped server-side; second player's rows never appear; unknown token → empty history + zeroed/null bests, no error | `run-records.test.ts`: alpha fetch returns exactly 20 rows (newest `run-alpha-23`, last `run-alpha-04`), descending `endedAt`, no beta-only/shared run on the capped page; beta fetch returns only his 2 rows; unknown token → `[]` + zeroed bests and DB probe confirms no `players` row was created; empty token likewise | verified |
| AC-9 | Bests: best night = max nights; most revives = max per-run revives; fastest victory = min duration over victories only (null when none); total runs = caller's row count | Seeded rows: alpha bests `{bestNight: 10, mostRevives: 5, fastestVictoryS: 300, totalRuns: 25}` against victories of 900/300/600s; beta (defeats only) → `fastestVictoryS: null`, `{bestNight: 7, mostRevives: 1, totalRuns: 2}`; probe test re-derives the same aggregates at store level incl. the `ended_at` tiebreak by `rowid DESC` | verified |
| AC-10 | After clearing, caller's fetch is empty; a partner who shared a run keeps full history and the shared `runs` row survives until its last `run_players` row is gone | Clear alpha → ack received, alpha fetch empty/zeroed, beta fetch still 2 runs; DB probe: `players=[beta]`, `runs=[run-beta-0001, run-shared-0001]`, only beta `run_players`; clear beta → ack, DB probe: all three tables empty. Client-only frames ignored until Phase 4 per deviation below | verified |

## Evidence paths

- `tests/integration/run-records.test.ts` — AC-8/AC-9/AC-10 over the wire, pre-join and post-join, plus the no-store server case
- `tests/unit/run-store.test.ts` + `tests/unit/run-store-probe.ts` (`records` mode) — store-level `getRecords`/`clearPlayer` derivation and shared-run survival
- `tests/unit/protocol-messages.test.ts` — v18 codec round-trips (tags 31–34, bests with and without a victory)

## Deviations

| File | Reason |
|---|---|
| `tests/unit/run-store.test.ts`, `tests/unit/run-store-probe.ts` | Outside Touches. Brief anticipated extending the probe: added a `records` mode covering `getRecords`/`clearPlayer` (derivation, tiebreak ordering, unknown token, shared-run survival) at store level |
| `tests/unit/protocol-messages.test.ts` | Outside Touches. Version pins 17→18; the revive-tag assertion at the top of the file checks frame byte 5 (the *tag*, 17 for revive) and was restored after the sweep mistook it for the version; the unknown-tag probe moved 31→35 (31 is now `recordsRequest`); added the v18 records round-trip test |
| `tests/unit/presets.test.ts` | Outside Touches. Version pin 17→18 (smallest change for `PROTOCOL_VERSION = 18`) |
| `tests/integration/run-history.test.ts` | Outside Touches. Version pin 17→18 from Phase 2's suite |
| `client/src/net/connection.ts` | Outside Touches. The client's exhaustive `ProtocolMessage` switch stopped typechecking with two new client-only and two new server messages. Smallest fix mirrors the existing `pause` precedent: the four records cases are accepted and ignored until Phase 4 wires the lobby handlers |
| `tests/integration/run-records.test.ts` (boot method) | Brief sketched an in-process `createServer({ databasePath })`; Vitest's Node workers cannot load `bun:sqlite`, so the suite boots the existing `victory-entry.ts` fixture as a spawned Bun process with `DATABASE_PATH` in env (the Phase 2 pattern), seeds via a temp Bun script using `openRunStore`, and reads rows back via a temp Bun query script. Same server path (`createServer` → session → store), exercised for real |

## Notes

- `session.ts` (in Touches) changed only to treat an empty `databasePath` as
  no store (`''` previously resolved to a `bun:sqlite` anonymous temp
  database); this makes the store-less no-op behavior expressible through
  env and is covered by the no-store integration test. No `SessionContext`
  additions were needed — `ctx.store`/`ctx.send` from Phase 2 sufficed.
- `RECORDS_LIMIT` is exported from `server/src/store.ts` per the brief and
  aliases the shared `MAX_RECORDS_RUNS` constant, so the SQL cap and the
  codec's decode bound can never drift apart.
- Token validation reuses the join-intake rule (non-empty, ≤128 chars). The
  wire codec caps strings at 64 bytes, so longer tokens cannot arrive over
  the socket; the handler check is defense in depth. Invalid tokens get the
  same empty/ack responses as unknown ones — never an error frame.
- `handleClientMessage` has no `not_joined` gate (that check lives only in
  the dev-text path), so the records cases simply perform no seat checks;
  this is what makes the pre-join lobby fetch work.
- The E2E dev server was booted with `DATABASE_PATH` pointed at a temp file
  (deleted afterwards), so no `data/` database was written by this phase's
  E2E run. The known `night-loop.test.ts` boss-night flake did not trigger;
  the known pond E2E flake did and passed standalone.
