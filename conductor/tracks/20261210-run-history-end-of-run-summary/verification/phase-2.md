# Phase 2 verification — run-history store, identity intake, exactly-once recording

Track: `20261210-run-history-end-of-run-summary`
Phase: 2 (FR-1, FR-2 server, FR-3, FR-4, FR-10; AC-1..AC-6)
Branch: `feat/20261210-run-history-end-of-run-summary`
Base: `4f24457` (`chore(conductor): Record phase 1 verified (sim counters)`), Phase 1 checkpoint `3fa534f`
Code commits: `2054a13` (tests), `f9835ed` (implementation), `fcd33fb` (v17 fixture updates); this evidence file is committed separately on top.

## What shipped

- `server/src/store.ts` (new): `openRunStore(path)` creates parent dirs, sets `busy_timeout` first, switches to WAL with a bounded retry (many test servers boot against the default path at once), applies the §20.5-variant schema (`players`, `runs`, `run_players`) idempotently. `upsertPlayer` updates only `name` on conflict, preserving `created_at`. `recordRun` inserts the run row and participant rows in one transaction (`INSERT OR IGNORE` on `runs.id`; participants written only when the run row was inserted) and returns whether it inserted. `player_count` is derived from the participants array. `bun:sqlite` is loaded lazily via `createRequire` inside the module so `session.ts` stays importable under Node/Vitest.
- Identity intake: `JoinMessage.identityToken` (wire v17, trailing string) is accepted on create-room and join-by-code joins when it is a non-empty string of at most 128 chars; it is stored on the seat (`RoomPlayer.identityToken`, optional) and upserted immediately. Invalid values are silently ignored; a join is never rejected for identity. Rejoin keeps the seat's existing token (the join `token` field remains the separate reconnect token).
- Run identity: the server mints a UUID `run_id` per run when a store is configured (`SessionContext.mintRunId`, `crypto.randomUUID`), stores it on the world, and carries it on every snapshot (`SnapshotMessage.runId`, trailing string, omitted when empty) and on `runRestarted` after a restart (which mints the next run's id). `PROTOCOL_VERSION` 16 → 17.
- Exactly-once recording: the server tick calls `SessionContext.recordEndedRun` immediately after `stepWorld` and before the ending snapshot broadcast. It no-ops unless a store is open, the world has ended, and the run id is non-empty and not already recorded this session; the DB insert-or-ignore is the authority across restarts. Participants are roster seats carrying an identity token; counters come from Phase 1 (`kills`, `revives`, `damage` rounded to integer, `downs`). Aborted runs write no `runs`/`run_players` rows (players rows from joins remain).
- Wiring: `createServer` resolves `options.databasePath ?? process.env.DATABASE_PATH`; `server/src/index.ts` passes `Bun.env.DATABASE_PATH ?? 'data/emberfall.sqlite'`. No path ⇒ no store ⇒ all write paths no-op (existing tests unchanged).

## Verification evidence

Commands run synchronously in the worktree:

| Command | Result |
|---|---|
| `bunx vitest run tests/unit/run-store.test.ts tests/integration/run-history.test.ts` | 2 files, 4 tests passed (probe: upsert preserves `created_at`, exactly-once `recordRun`, derived `player_count`, persistence across reopen; integration: two-client victory writes 1 run + 2 players + 2 run_players, restart mints a new run id and a second victory writes a second run, aborted run writes no run rows) |
| `bun run test:integration` | 24 files, 179 tests passed, exit 0 |
| `bun run verify` | exit 0 — typecheck 280 files, oxlint clean, format check 307 files, unit 1571 tests (101 files), client+server build |
| `bun run test:e2e` (against `DEV_TOOLS=1` dev server on port 3000) | 27 passed; `arenas.spec.ts` pond test timed out under full-suite load (`#ended` overlay intercepting canvas clicks) and passed on standalone re-run (1.7m) — load flake, not a regression |

## Acceptance criteria

| AC | Evidence |
|---|---|
| AC-1 (schema created idempotently at boot) | `tests/unit/run-store.test.ts` probe (reopen persists data) |
| AC-2 (join carries identity; upsert keeps `created_at`) | probe upsert scenario + integration players rows |
| AC-3 (one `runs` row + participant set per completed run) | `tests/integration/run-history.test.ts` victory scenario |
| AC-4 (`run_id` on the wire; distinct per run) | integration snapshot/`runRestarted` runId assertions |
| AC-5 (exactly once across duplicate endings/restarts) | probe double-`recordRun` + integration restart/second-victory counts |
| AC-6 (aborted runs write no run rows) | integration aborted-run scenario |

## Deviations (smallest necessary, outside Touches)

- `server/src/sim/world.ts`, `server/src/sim/world-types.ts`: `runId` on `WorldState`/`WorldOptions`, optional third `restartRun` param. Required so the session can mint/carry the identity; dev-console restart (`server/src/dev.ts`, untouched) passes no run id and stays unrecorded by design.
- `tests/unit/run-store-probe.ts` (new): Bun subprocess probe, required because Vitest/Node cannot import `bun:sqlite` in-process.
- v17 wire fallout in pre-existing tests: `tests/integration/arenas.test.ts` (raw join frame gains trailing empty identity string), `tests/unit/protocol-fixtures.ts` (`runId` builder option; trailing string omitted for truncation-case frames), `tests/unit/protocol-codec.test.ts` (raw join builder), `tests/unit/protocol-messages.test.ts` (version pins 16→17, `runRestarted` frame sizes), `tests/unit/presets.test.ts` (version pin), `tests/unit/snapshot-budget.test.ts` (1275→1277 bytes for the empty runId string).

## Notes

- Tokenless seats are excluded from `run_players` and `player_count` in this phase; Phase 4 makes browsers always send an identity token.
- Dev-only paths (`dev.ts` force-down/restart) intentionally do not count or record.
- Known flakes under parallel load (pre-existing, reproduced both with and without this phase's load): `night-loop.test.ts` boss-night frame timeout and the E2E pond test; both pass standalone. The WAL boot race found during verification is fixed in `openRunStore` (busy timeout first, bounded WAL retry).
