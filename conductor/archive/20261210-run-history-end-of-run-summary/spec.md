# Run history and the end-of-run summary

**Track ID:** `20261210-run-history-end-of-run-summary`
**Type:** feature
**Priority:** medium
**Source:** Roadmap RM-19; design imported from `docs/GDD.md` §20.5 (SQLite run history, D102/D103), §17.1 (end-of-run summary), §17.7 (copyable seed), and `conductor/product.md` (v1 scope, Core Use Case 6)
**Depends on:** none — builds on RM-17 (difficulty presets in protocol), RM-21 (arena values in protocol), and the existing per-player kills/revives counters, all on `main`

## Background

Persisted run history is a v1 promise (`conductor/product.md` "In v1"; Core Use Case 6: a player "compares run history in the lobby"). The GDD already specifies the design: a server-owned SQLite store (D102), client-token identity with a mutable display name (D103), per-run and per-player stat rows written once at run end, a Records view (best night, most revives, fastest victory, total runs), and a "Clear my stats" deletion path.

None of it is built. Verified by grep on `main` @ `f0a9f18`: no `bun:sqlite`, no `CREATE TABLE`, and no client UUID identity exist in code — the schema lives only in docs. The end-of-run summary today shows nights/kills/revives (+ preset) with a copyable seed on victory only; there are no personal-best callouts, no defeat-summary seed copy, and no way to browse past runs. The server tracks per-player kills and revives given, but not damage dealt or downs, which the §20.5 `run_players` schema requires.

RM-17 and RM-21 shipping first matters: the schema's `difficulty` and `arena` fields now have real, stable values to persist from day one instead of placeholders.

## Goals

- Server-authoritative SQLite persistence of every completed run (victory or defeat) with per-player stats, exactly once per run.
- Client identity per D103 (UUID in localStorage + display name) so records attribute to a player across sessions, including remote joiners.
- Add the missing per-player `damage` and `downs` counters to the sim so the schema is complete and reusable as evidence by RM-7 (balance).
- Records retrieval over the existing WebSocket protocol: own history (date-descending, capped) plus derived personal bests.
- Lobby Records panel and completed end-of-run summary (§17.1): personal-best callouts, difficulty/arena labels, embers, and a copyable seed on both endings (§17.7).
- "Clear my stats" that deletes only the caller's footprint and leaves other players' records intact.

## Non-Goals

- Cross-device/cloud sync, accounts, or global leaderboards; identity stays local per D103.
- Editing or deleting individual runs; deletion is the all-or-nothing "Clear my stats" path.
- Retention caps or pruning of stored rows in v1 (the query cap bounds payload, not storage).
- Any gameplay effect from records (D06: records are cosmetic and never feed scoring or unlocks).
- Ping wheel (RM-18), PWA (RM-20), and balance retuning (RM-7) — untouched; this track only lands the counters RM-7 can reuse.

## Assumptions

- Decisions from the 2026-12-10 spec interview (all recommended options accepted): import the GDD design as the spec base; records transport is WebSocket request/response on the existing protocol; records surface in both the lobby panel and summary callouts; only completed endings (victory/defeat) are recorded; both damage and downs counters are added now.
- GDD §20.5 schema is authoritative: `players(token, name, created_at)`, `runs(id, ended_at, player_count, difficulty, arena, outcome, nights_reached, duration_s, seed, version)`, `run_players(run_id, token, name, kills, revives, damage, downs)`.
- Display name source is the lobby player name; `run_players.name` is a snapshot at write time, `players.name` tracks the latest name (name changes never rewrite history).
- Damage attribution means damage from a player's weapons and abilities, including ticks of player-applied damage-over-time credited to the applier. Stoke/world ambient damage is not attributed to any player.
- "Most revives" personal best means the highest revives-given count in a single run (consistent with per-run rows); fastest victory is the minimum `duration_s` among victory rows.
- The game runs under the local trust model (GDD §8, §20.5 binder): any client can claim any token, and records are cosmetic (D06), so token spoofing is an accepted, documented non-threat.
- localStorage is available where the client runs (served over http on localhost/LAN); if it is cleared, a new token is minted and old records are orphaned — accepted, and "Clear my stats" remains the deletion path for live tokens.

## Functional Requirements

- **FR-1 Run identity.** The server mints a UUID `run_id` when a run starts and carries it in the existing run-started and summary broadcasts. It is the `runs.id` primary key.
- **FR-2 Player identity (D103).** The client generates a UUID token (`crypto.randomUUID()`), stores `{token}` in localStorage, and sends token + display name with join. The server upserts `players(token, name, created_at)`; a later name change updates `players.name` only. (Amended 2026-12-10 at post-review sync: storage is token-only — the display name lives in the lobby form and is sent with every join — originally specified as `{token, name}`; see review finding F3.)
- **FR-3 Exactly-once completed-run write.** At a completed ending (victory: night 10 cleared; defeat: bell destroyed) the server writes one `runs` row and one `run_players` row per participant in a single transaction, keyed by `run_id` with insert-or-ignore semantics so duplicate run-end signals (restart re-clicks, host-migration replays, reconnect resends) cannot double-write. Aborted runs — host quit, all players gone, room closed mid-run — write nothing. A manually restarted run is a new `run_id` and its own row when it completes.
- **FR-4 Run row fields.** `player_count`, `difficulty` (RM-17 preset value), `arena` (RM-21 arena value), `outcome` (`victory`/`defeat`), `nights_reached`, `duration_s`, `seed` (must match the seed shown in the summary), `version = 1`, `ended_at`.
- **FR-5 Per-player counters.** `kills`, `revives` (given), `damage` (per Assumptions), and `downs` (entries into the downed state) are maintained per player in the sim. Damage/downs do not exist today and are added on the existing damage-application and down-entry paths.
- **FR-6 Records query.** A WebSocket request returns the caller's own rows only: history ordered by `ended_at` descending under a server-side cap constant, plus derived personal bests (best night, most revives in one run, fastest victory, total runs). An unknown token returns an empty result, not an error.
- **FR-7 Clear my stats.** A WebSocket request deletes the caller's `players` row and their `run_players` rows; a `runs` row is deleted only when its last `run_players` row is removed, so other players who shared the run keep their history. The server acknowledges so the client can empty the panel.
- **FR-8 Summary completion (§17.1).** Both endings show nights reached, kills, revives, difficulty + arena labels, seed with copy affordance (§17.7 extends the existing victory-only copy to defeat), and personal-best callouts when the just-finished run sets a record (new best night, first victory, fastest victory). Embers earned appear when the protocol carries the field; if absent, the implementer adds it to the summary broadcast (non-goal: changing ember economy).
- **FR-9 Lobby Records panel.** Reachable from the lobby without starting a run; shows the caller's personal bests and recent-run history (date, outcome, difficulty, arena, nights), an empty state before the first recorded run, and refreshes when opened and after a run ends.
- **FR-10 Storage configuration.** DB path comes from a `DATABASE_PATH` environment variable with a server-local default file; schema is created idempotently at boot (`CREATE TABLE IF NOT EXISTS`); no migration framework in v1 (`version` column exists for later). Data survives server restarts and has no gameplay effect (D06).

## UI Requirements

- Lobby Records panel lists bests first, then recent runs; readable at a glance by a mixed-skill group (product target users) — no jargon beyond existing difficulty/arena names.
- "Clear my stats" is a distinct, confirm-gated action in the panel; it never sits where a misclick while readying up can hit it.
- Summary callouts are additive and non-blocking: the existing summary content and actions (copy seed, restart, lobby) keep working exactly as today.
- Copy-seed feedback matches the existing victory-screen pattern (transient "Copied" confirmation).

## Acceptance Criteria

- **AC-1 Boot idempotency.** Fresh start creates the DB file and all three tables; restarting the server against the same file errors nowhere and previously written rows remain intact.
- **AC-2 Victory write.** A run ending in victory persists exactly one `runs` row with `outcome=victory`, `nights_reached=10`, the run's preset/arena/seed, and `duration_s > 0`, plus one `run_players` row per participant with their display-name snapshot.
- **AC-3 Defeat write.** A run ending by bell destruction persists `outcome=defeat` with `nights_reached` equal to the night the bell fell.
- **AC-4 Exactly-once.** Repeating run-end signals (double restart clicks, host-migration replay, reconnect resend of the ending) still yields exactly one row per `run_id`.
- **AC-5 Abort writes nothing.** Host quits (or the room closes) mid-run: no `runs` row for that `run_id`.
- **AC-6 Identity and rename.** Same token rejoins with a changed name: `players.name` updates, earlier `run_players.name` snapshots are unchanged, and history still resolves to the same token. A new token has an independent, empty history.
- **AC-7 Counter correctness.** In a controlled scenario, `damage` equals player-applied weapon/ability damage (own DoT ticks credited to the applier; stoke aura damage excluded), one down-and-revived cycle yields `downs=1`, and `revives` credits the reviving player.
- **AC-8 Records scoping.** The records response contains only the caller's token rows, newest first, capped server-side; a second player's rows never appear; an unknown token returns empty history and zeroed/null bests without error.
- **AC-9 Bests derivation.** Against seeded rows: best night = max `nights_reached`; most revives = max per-run `revives`; fastest victory = min `duration_s` over victories only (absent when no victories); total runs = row count for the token.
- **AC-10 Clear my stats.** After clearing, the caller's fetch returns empty; another player who shared a run keeps their full history, and the shared `runs` row survives until its last `run_players` row is gone.
- **AC-11 UI behavior.** After a completed run and a fresh join in a new session (same localStorage), the lobby panel shows that run and updated bests; the summary fires a personal-best callout on a first victory / new best night; the defeat summary's copy-seed works.
- **AC-12 No regressions.** Client tests, sim tests, and the production build pass; the Docker image boots on first run and creates the DB at the configured path (smoke-verified).

## Edge Cases

- **localStorage cleared or unavailable:** a new token is minted next session; prior rows are orphaned but harmless (local-only store, cosmetic data per D06).
- **Same token in two tabs:** concurrent fetch/clear/write races are serialized by SQLite transactions; last-clear-wins is acceptable under the local trust model.
- **Crash between ending and write:** the write transaction is ordered before the summary broadcast (implementation note), so a crash yields either a fully written record or none — never a partial `runs` row with orphaned `run_players`.
- **Restart after ending:** the abandoned attempt writes nothing beyond its completed ending; the new run gets a fresh `run_id`, `duration_s`, and row only if it completes.
- **Very long history:** storage is unbounded in v1 (small local rows); the records query cap bounds payload and the panel renders only what it requested.
- **Overkill damage:** attribution credits damage actually applied (HP removed), consistent with how the sim applies hits; exact clamp point is an implementation detail.
- **Empty/never-joined token records request:** handled by FR-6's empty result; no player row is created by a bare query.

## Dependencies

- None blocking. Builds on RM-17 (preset values already in `run_started`/lobby state), RM-21 (arena values), the RM-17 settings localStorage store pattern (`emberfall.settings.v1`), the existing summary broadcast and victory copy-seed UI, and the server's per-player kills/revives counters.
- Downstream: RM-7 (balance) reuses the new damage/downs counters and the headless run data; no roadmap item depends on RM-19.

## Implementation Notes (non-binding)

- `bun:sqlite` is the store (GDD §20.5); open once at server boot, create schema idempotently, and wrap the run-end write in one transaction.
- Attribute damage at the existing combat damage-application sites with the source player threaded through; increment `downs` at the single downed-entry path in the revive system.
- Client identity module mirrors `client/src/settings/settings.ts` (versioned localStorage key, tolerant parse); records panel controller mirrors the `audio-controls.ts` pattern already in the client.
- New protocol messages live in `shared/src/protocol.ts` with server handlers beside the existing lobby/summary plumbing; records fetch fires on lobby-panel open and summary mount.
