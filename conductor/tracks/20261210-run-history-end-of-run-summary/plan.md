# Run history and the end-of-run summary — Implementation Plan

> **Branch:** `feat/20261210-run-history-end-of-run-summary`
> **Base:** `main` @ `f0a9f1881c628878f2a642ec48fd5d7e3ac217c1`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Per-player damage and downs counters in the sim

- **Goal:** Every player state carries `damage`/`downs`; weapon/ability hits and own burn ticks credit the source player, ambient damage (stoke flare, arena hazards, fire) credits nobody, and each alive→downed transition counts once.
- **Depends on:** none
- **Covers:** FR-5, AC-7
- **Touches:** `server/src/sim/world-types.ts`, `server/src/sim/world-helpers.ts`, `server/src/sim/combat.ts`, `server/src/sim/burn.ts`, `server/src/sim/world.ts`, `tests/unit/sim-counters.test.ts`
- **Verification:** `bun run test:unit`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 3fa534f
- **Evidence:** conductor/tracks/20261210-run-history-end-of-run-summary/verification/phase-1.md

- [x] **P1.T1: Counter fields and damage attribution** — covers: FR-5
  - [x] **P1.T1.1: Add `damage` and `downs` to `PlayerCombatState`; initialize in `ensurePlayer`; old test literals stay valid (optional or defaulted via ensure)**
  - [x] **P1.T1.2: Credit applied (HP-removed, clamped) damage in `applyResolvedDamage` to the shooter; credit burn tick damage (enemy and boss) to `burn.applierId` in `stepBurn`; no credit for hazard/flare/fire damage**
- [x] **P1.T2: Downs counting** — covers: FR-5
  - [x] **P1.T2.1: Increment `downs` at the single alive→downed transition in `applyReport` (`!wasDowned && state.downed`) and in the dev `down` path if it bypasses `applyReport`**
- [x] **P1.T3: Sim tests** — covers: AC-7
  - [x] **P1.T3.1: Solo/co-op attribution totals, burn credit to applier (incl. boss), hazard/stoke exclusion, one down→revive cycle yields `downs=1` and reviver `revives=1`**

## Phase 2: Server persistence (SQLite writer)

- **Goal:** `bun:sqlite` store creates the §20.5 schema idempotently at boot; join carries D103 identity into `players` upserts; server mints `run_id` per run and carries it on the wire; a completed ending writes exactly one `runs` + `run_players` set in one transaction before the ending snapshot broadcasts; aborted runs write nothing.
- **Depends on:** Phase 1
- **Covers:** FR-1, FR-2 (server), FR-3, FR-4, FR-10, AC-1, AC-2, AC-3, AC-4, AC-5, AC-6
- **Touches:** `server/src/store.ts`, `server/src/rooms.ts`, `server/src/session.ts`, `server/src/handlers.ts`, `server/src/server.ts`, `server/src/index.ts`, `shared/src/protocol.ts`, `shared/src/codec.ts`, `tests/integration/run-history.test.ts`, `tests/unit/run-store.test.ts`
- **Verification:** `bun run test:integration`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** d00f9b8
- **Evidence:** conductor/tracks/20261210-run-history-end-of-run-summary/verification/phase-2.md

- [x] **P2.T1: Store module** — covers: FR-10, AC-1
  - [x] **P2.T1.1: Open DB at `DATABASE_PATH` (server-local default file), `CREATE TABLE IF NOT EXISTS` for `players`/`runs`/`run_players` per §20.5, prepared statements; `version = 1` rows**
- [x] **P2.T2: Identity intake and run identity** — covers: FR-1, FR-2, AC-6
  - [x] **P2.T2.1: Accept optional identity token + display name on join (protocol-additive, version bump); upsert `players(token, name, created_at)` on join — name updates `players.name` only, `created_at` preserved; attach token to the room seat**
  - [x] **P2.T2.2: Mint UUID `run_id` at world creation and on `restartRun`; carry it on `runRestarted` and the snapshot (protocol-additive)**
- [x] **P2.T3: Exactly-once completed-run write** — covers: FR-3, FR-4, AC-2, AC-3, AC-4, AC-5
  - [x] **P2.T3.1: On first entering victory/defeat phase, write `runs` + one `run_players` per roster participant (name snapshot, kills/revives/damage/downs) in one transaction with insert-or-ignore on `run_id`, completed before the ending snapshot broadcast; fields: preset, arena, outcome, nights reached, `duration_s` from sim time, seed = `world.seed` (must match summary), `ended_at`**
  - [x] **P2.T3.2: Aborts (host quit, room close, restart before ending) write nothing; a restarted run that completes writes its own row under its fresh `run_id`**
- [x] **P2.T4: Server tests** — covers: AC-1–AC-6
  - [x] **P2.T4.1: Idempotent boot with surviving rows; victory/defeat field correctness; duplicate run-end signals no-op; abort writes nothing; rename preserves `run_players.name` snapshots while `players.name` updates**

## Phase 3: Records protocol (WebSocket fetch + clear)

- **Goal:** Token-scoped records request returns capped date-descending history plus derived bests (unknown token → empty, no error, no player row created); clear-stats deletes only the caller's footprint with shared-run survival, acked to the client.
- **Depends on:** Phase 2
- **Covers:** FR-6, FR-7, AC-8, AC-9, AC-10
- **Touches:** `shared/src/protocol.ts`, `shared/src/codec.ts`, `server/src/store.ts`, `server/src/handlers.ts`, `server/src/session.ts`, `tests/integration/run-records.test.ts`
- **Verification:** `bun run test:integration`
- **Status:** verified
- **Checkpoint:** b7ef686
- **Evidence:** `conductor/tracks/20261210-run-history-end-of-run-summary/verification/phase-3.md`
- **Result:** Records protocol v18 (tags 31-34): token-scoped fetch (20-cap, date-desc + rowid tiebreak), SQL bests with null fastestVictoryS, clear with shared-run survival, always acked; unknown/invalid/no-store → empty; works pre-join. Deviations: probe/pin files, connection.ts ignore-cases until Phase 4. Integration 187/187 (primary-confirmed); known night-loop/pond load flakes pass standalone.

- [x] **P3.T1: Protocol messages** — covers: FR-6, FR-7
  - [x] **P3.T1.1: Add records request/response and clear-stats request/ack message types + codec; response carries history rows (ended_at, outcome, difficulty, arena, nights_reached, duration_s, seed, own kills/revives/damage/downs) under a named server cap constant, plus bests {bestNight, mostRevives, fastestVictoryS|null, totalRuns}**
- [x] **P3.T2: Server handlers and tests** — covers: AC-8, AC-9, AC-10
  - [x] **P3.T2.1: Scope every query to the caller's token (identity from the join, never a client-supplied arbitrary token); enforce cap; derive bests in SQL**
  - [x] **P3.T2.2: Clear deletes caller's `players` + `run_players` rows and any `runs` row left with zero `run_players`; tests cover scoping, cap, bests vs seeded rows, unknown token, and shared-run survival**

## Phase 4: Client identity and lobby Records panel

- **Goal:** Client mints/stores its D103 identity, sends token+name at join, and the lobby gains a Records panel (bests + recent runs, empty state, refresh on open) with a confirm-gated "Clear my stats".
- **Depends on:** Phase 3
- **Covers:** FR-2 (client), FR-7 (UI), FR-9, AC-10 (UI), AC-11 (panel)
- **Touches:** `client/src/settings/identity.ts`, `client/src/ui/records.ts`, `client/src/ui/lobby.ts`, `client/src/app.ts`, `client/src/net/connection.ts`, `client/index.html`, `tests/unit/client-identity.test.ts`, `tests/unit/client-records.test.ts`
- **Verification:** `bun run test:unit`
- **Status:** verified
- **Checkpoint:** ea4426a
- **Evidence:** `conductor/tracks/20261210-run-history-end-of-run-summary/verification/phase-4.md`
- **Result:** D103 identity (localStorage `emberfall.identity.v1`, tolerant heal, never throws) sent on every join incl. rejoin; lobby Records panel (bests first, newest-first runs, empty state, fetch on open/socket-open/lobby-return) with inline confirm-gated clear acked by `recordsCleared`. Deviations: lobby.css, app-types.ts, client-app.test.ts pin. Unit 1588/1588 (primary-confirmed); E2E 28/28.

- [x] **P4.T1: Identity module** — covers: FR-2
  - [x] **P4.T1.1: Mirror `settings.ts`: versioned localStorage key `emberfall.identity.v1`, `crypto.randomUUID()` mint, tolerant parse/regenerate on missing/corrupt; token+name sent at join and kept current on name change**
- [x] **P4.T2: Lobby Records panel** — covers: FR-9
  - [x] **P4.T2.1: Panel reachable from the lobby without starting a run; bests first, then recent runs (date, outcome, difficulty, arena, nights); empty state before first recorded run; fetch on open and after a run ends**
- [x] **P4.T3: Clear my stats** — covers: FR-7 (UI), AC-10
  - [x] **P4.T3.1: Confirm-gated distinct action (never beside ready-up misclick paths); sends WS clear request; empties panel on server ack**

## Phase 5: Summary screen completion

- **Goal:** Both endings show personal-best callouts when the just-finished run sets a record, difficulty/arena labels, and a copyable seed (defeat included per §17.7); existing summary content/actions keep working unchanged.
- **Depends on:** Phase 4
- **Covers:** FR-8, AC-11
- **Touches:** `client/src/ui/victory.ts`, `client/src/ui/hud.ts`, `client/src/app.ts`, `tests/unit/client-summary-records.test.ts`
- **Verification:** `bun run test:unit`
- **Status:** verified
- **Checkpoint:** 48d50c4
- **Evidence:** `conductor/tracks/20261210-run-history-end-of-run-summary/verification/phase-5.md`
- **Result:** Pre-run bests captured at welcome/restart; immediate callouts refined by the summary-mount fetch (runId-matched server duration); formatSummary extended once (arena label, embers, callouts), byte-identical when absent; defeat seed copy mirrors victory. Deviations: records.ts helper, index.html defeat markup, client-app.test.ts pin. Unit 1603/1603 (primary-confirmed); E2E 28/28.

- [x] **P5.T1: Personal-best callouts** — covers: FR-8, AC-11
  - [x] **P5.T1.1: Fetch records at summary mount; compare the just-finished run (from snapshot + records) and call out new best night / first victory / fastest victory; additive and non-blocking**
- [x] **P5.T2: Defeat seed copy and labels** — covers: FR-8
  - [x] **P5.T2.1: Copy-seed affordance on the defeat summary reusing the victory copy pattern incl. "Copied" feedback; difficulty + arena labels on both endings; embers shown from the snapshot player field when present**
- [x] **P5.T3: Client tests** — covers: AC-11
  - [x] **P5.T3.1: Callout conditions (first victory, new best night, fastest victory, no-record quiet), defeat copy wiring, empty-records states**

## Phase 6: Verification

- **Goal:** Full workflow verification layers pass; Docker first-run smoke proves DB creation at the configured path; manual browser pass proves persist/rejoin-panel/clear end to end.
- **Depends on:** Phase 5
- **Covers:** AC-12, AC-2, AC-11 (manual)
- **Touches:** `conductor/tracks/20261210-run-history-end-of-run-summary/verification/`
- **Verification:** `bun run verify`
- **Status:** verified
- **Checkpoint:** 41d4e6
- **Evidence:** conductor/tracks/20261210-run-history-end-of-run-summary/verification/phase-6.md
- **Result:** verify/integration/coverage/smoke green; Docker first-run DB creation + store-less degradation verified; manual browser pass end-to-end (2 defects found + fixed: 886adb7, 41d4e6/8d53698)

- [x] **P6.T1: Automated layers** — covers: AC-12
  - [x] **P6.T1.1: `bun run verify`, `bun run test:integration`, `bun run test:coverage` (80% gate on new shared/server code), `bun run smoke`; Docker first-run: boots, creates DB at `DATABASE_PATH`, serves a run**
- [x] **P6.T2: Manual browser pass** — covers: AC-2, AC-11
  - [x] **P6.T2.1: Solo win and loss both persist; rejoin in a new session (same localStorage) shows history + bests in the lobby panel; clear-stats empties only the caller's records**

## Phase R1: Review Fixes

- **Goal:** Resolve review findings F1 (persisted runs.version must be schema version 1, not PROTOCOL_VERSION) and F2 (adopt/derive the pre-run records baseline so first-session callouts render).
- **Depends on:** Phase 6
- **Covers:** F1, F2
- **Touches:** `server/src/store.ts`, `server/src/session.ts`, `tests/integration/run-history.test.ts`, `tests/unit/run-store.test.ts`, `tests/unit/run-store-probe.ts`, `client/src/app.ts`, `client/src/ui/records.ts`, `tests/unit/client-app.test.ts`, `tests/unit/client-summary-records.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified
- **Checkpoint:** \2b9aa6\n- **Evidence:** \conductor/tracks/20261210-run-history-end-of-run-summary/verification/phase-R1.md\n- **Result:** F1 schema version 1 written + expectations updated; F2 baseline adopt/derive implemented with app-level regressions. Primary re-verified: \un run verify\ exit 0, targeted run-history/run-store/client-app/client-summary-records 37/37.

- [x] **R1.T1: Resolve F1 — write schema version 1 to runs.version** — covers: F1
  - [ ] **R1.T1.1: Add `RUN_RECORD_SCHEMA_VERSION = 1` in `server/src/store.ts`, use it in `session.ts` record insert, update integration + probe version expectations to 1**
- [x] **R1.T2: Resolve F2 — first-session callout baseline** — covers: F2
  - [ ] **R1.T2.1: In `onRecordsResponse`, adopt `message.bests` as `runStartBests` when it is null and the response does not contain `currentRunId`; derive prior bests excluding the current run when it does. Add app-level regression test (welcome with no prior response -> victory -> `First victory!`)**

<!--
The primary appends after acceptance:
**Result:** verified
**Checkpoint:** <short-sha>
**Evidence:** conductor/tracks/<track-id>/verification/phase-<n>.md
-->
