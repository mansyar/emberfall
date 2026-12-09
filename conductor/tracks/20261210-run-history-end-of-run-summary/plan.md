# Run history and the end-of-run summary — Implementation Plan

Source: [spec.md](./spec.md) · Roadmap: RM-19 · Workflow: tests-after per phase; phase = checkpoint commit (`conductor/implementation-notes.md` pattern)

## Phase 1: Per-player damage and downs counters in the sim

- [ ] Task 1.1: Add `damage` and `downs` to per-player sim state; attribute weapon/ability damage (including own DoT ticks) to the source player at the damage-application sites; stoke/world ambient damage unattributed
- [ ] Task 1.2: Increment `downs` at the single downed-entry path so every revivable down counts exactly once
- [ ] Task 1.3: Sim tests — attribution totals in solo and co-op, DoT credit to applier, stoke exclusion, downs/revives counting across a down-revive cycle

## Phase 2: Server persistence (SQLite writer)

- [ ] Task 2.1: Store module — open DB at `DATABASE_PATH` (server-local default), create §20.5 schema idempotently at boot, prepared statements for players/runs/run_players
- [ ] Task 2.2: Identity intake — accept token + display name at join, upsert `players` row (name updates propagate, `created_at` preserved); server mints `run_id` at run start and carries it in run-started/summary broadcasts
- [ ] Task 2.3: Exactly-once run-end write — on victory/defeat only, one transaction writes `runs` + `run_players` keyed by `run_id` (UNIQUE, insert-or-ignore); transaction completes before the summary broadcast; aborted runs write nothing
- [ ] Task 2.4: Server tests — idempotent boot with surviving rows, victory/defeat field correctness (preset, arena, seed, nights, duration), duplicate run-end no-op, abort writes nothing, rename preserves `run_players` snapshots

## Phase 3: Records protocol (WebSocket fetch + clear)

- [ ] Task 3.1: Protocol messages in `shared/src/protocol.ts` — records request/response (history date-desc under a server cap constant + derived bests: best night, most revives, fastest victory, total runs) and clear-stats request/ack; unknown token returns empty, not error
- [ ] Task 3.2: Server handlers + tests — token scoping (caller sees own rows only), cap enforcement, bests derivation against seeded rows, clear deletes caller's footprint with shared-run survival (AC-9/AC-10)

## Phase 4: Client identity and lobby Records panel

- [ ] Task 4.1: Identity module mirroring the settings store pattern — `emberfall.identity.v1` in localStorage (`crypto.randomUUID()`, tolerant parse/regenerate), token+name sent at join and kept current on name change
- [ ] Task 4.2: Lobby Records panel — personal bests + recent-run history (date, outcome, difficulty, arena, nights), empty state, refresh on open; reachable without starting a run
- [ ] Task 4.3: "Clear my stats" in the panel — confirm-gated, sends the WS clear request, empties the panel on server ack

## Phase 5: Summary screen completion

- [ ] Task 5.1: Personal-best callouts on both endings (new best night, first victory, fastest victory) driven by the records fetch, additive to existing summary content/actions
- [ ] Task 5.2: Copy-seed affordance on the defeat summary (extend the victory path per §17.7); difficulty + arena labels and embers shown per §17.1 (add embers to the summary broadcast only if the protocol lacks it)
- [ ] Task 5.3: Client tests — callout conditions, defeat-summary seed copy wiring, empty-records states

## Phase 6: Verification

- [ ] Task 6.1: Run the workflow.md verify layers — client tests, sim tests, build; Docker first-run smoke (boots, creates DB at the configured path, serves a run)
- [ ] Task 6.2: Manual browser pass — solo win and loss both persist, rejoin in a new session shows history in the lobby panel, clear-stats empties only the caller's records
