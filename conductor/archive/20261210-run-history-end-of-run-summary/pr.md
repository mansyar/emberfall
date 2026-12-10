## Summary

Completed runs are now recorded server-side in SQLite (§20.5 schema) exactly once per server-minted `run_id`, keyed to a persistent browser identity token, and surfaced both in a lobby Records panel (personal bests + recent runs, confirm-gated clear) and as personal-best callouts on the victory/defeat summaries. Per-player damage-dealt and downs counters were added in the sim and are attributed/clamped correctly (own DoT ticks to the applier; stoke/world/hazard damage to nobody).

## Track

- **ID:** `20261210-run-history-end-of-run-summary`
- **Type:** `feature`
- **Spec:** [`conductor/archive/20261210-run-history-end-of-run-summary/spec.md`](conductor/archive/20261210-run-history-end-of-run-summary/spec.md)
- **Plan:** [`conductor/archive/20261210-run-history-end-of-run-summary/plan.md`](conductor/archive/20261210-run-history-end-of-run-summary/plan.md)
- **Review:** [`conductor/archive/20261210-run-history-end-of-run-summary/review.md`](conductor/archive/20261210-run-history-end-of-run-summary/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Sim counters | Damage + downs counters with correct attribution | verified | `3fa534f` | Dev force-down path intentionally uncounted (documented) |
| 2: SQLite writer | Exactly-once transactional run recording; run_id + identity on the wire (v17) | verified | `d00f9b8` | Boot race fixed (busy_timeout before WAL); `bun:sqlite` via lazy require |
| 3: Records protocol | Token-scoped capped history + derived bests; clear-stats (v18) | verified | `b7ef686` | Pre-join bearer-token messages; unknown token → empty, no player row |
| 4: Client identity + Records panel | localStorage identity, lobby panel, clear flow | verified | `ea4426a` | Startup-connect + pending-join flush fixes found in Phase 6 manual pass (`8d53698`) |
| 5: Summary completion | Labels/embers/callouts on both endings; defeat seed copy | verified | `344fdbc` | Defeat copy label persistence fixed in manual pass (`886adb7`) |
| 6: Full verification | All layers + Docker first-run + manual pass | verified | `e41d4e6` | Docker `/app/data` fix + store-less degradation (`79e1f73`) |
| R1: Review fixes | F1 schema-version, F2 first-session callout baseline | verified | `b2b9aa6` | Delta re-review PASS |

## Requirements

- [x] `FR-1` — Server-minted run_id in run-started/snapshot broadcasts (test: `tests/integration/run-history.test.ts`)
- [x] `FR-2` — Client identity token sent at join; players upsert; rename updates `players.name` only (test: `tests/integration/run-history.test.ts`, `tests/unit/client-identity.test.ts`) — storage amended to token-only (see Deviations)
- [x] `FR-3` — Exactly-once write on victory/defeat only, one transaction, before summary broadcast; aborts write nothing (test: `tests/integration/run-history.test.ts`)
- [x] `FR-4` — Run + run_players fields incl. seed and schema version 1 (test: `tests/integration/run-history.test.ts`, `tests/unit/run-store.test.ts`)
- [x] `FR-5` — Damage/downs counters, correct attribution and clamping (test: `tests/unit/sim-counters.test.ts`)
- [x] `FR-6` — Records query: own rows newest-first capped at 20 + derived bests; unknown token → empty (test: `tests/integration/run-records.test.ts`)
- [x] `FR-7` — Clear deletes only the caller's footprint; shared runs survive; acked (test: `tests/integration/run-records.test.ts`)
- [x] `FR-8` — Both summaries: nights/kills/revives, difficulty+arena labels, seed copy, personal-best callouts, embers (test: `tests/unit/client-summary-records.test.ts`, `tests/unit/client-app.test.ts`)
- [x] `FR-9` — Lobby Records panel: bests, recent runs, empty state, refresh triggers (test: `tests/unit/client-records.test.ts`)
- [x] `FR-10` — `DATABASE_PATH` env, idempotent schema at boot, no migration framework (test: `tests/unit/run-store.test.ts`; Docker first-run in Phase 6)
- [x] `AC-1`…`AC-12` — covered per phase evidence + `verification/integrated.md`

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| verify (typecheck+lint+fmt+unit+build) | `bun run verify` | pass | `conductor/archive/20261210-run-history-end-of-run-summary/verification/integrated.md` |
| integration | `bun run test:integration` | pass (187/187) | same |
| coverage (80% gate) | `bun run test:coverage` | pass (88.48% statements) | same |
| smoke | `bun run smoke` | pass | same |
| E2E | `bun run test:e2e` | pass (28/28) | same |
| Docker first-run | image boot, DB creation, restart idempotency, store-less degradation | pass | `conductor/archive/20261210-run-history-end-of-run-summary/verification/phase-6.md` |
| manual browser pass | lobby panel, persistence across reload, both summaries + callouts, clear flow | pass | `phase-6.md` |

## Media

- ![Records panel](.conductor/media/20261210-run-history-end-of-run-summary/records-panel.png) — Lobby Records panel with bests and recent runs (captured at `3126faf`, seeded demo identity).
- ![Defeat summary](.conductor/media/20261210-run-history-end-of-run-summary/defeat-summary.png) — Defeat summary with difficulty/arena labels, embers, seed copy, and the `New best night: 9` callout (captured at `3126faf`).

## Review

- **Verdict:** `PASS`
- **Rounds:** 2
- **Fixed:** 2 findings (F1 Medium, F2 Medium)
- **Accepted/deferred:** 0 open — F3 (Low) resolved by spec FR-2 amendment at post-review sync; see `review.md`

## Deviations and risks

- `runs.version` stores the schema version (`RUN_RECORD_SCHEMA_VERSION = 1`), not the wire protocol version — fixed in R1 per FR-4 (initially wrote `PROTOCOL_VERSION`).
- Client identity storage is token-only (`emberfall.identity.v1` → `{token}`); the display name comes from the lobby form at join. Spec FR-2 amended post-review to record this.
- Dev-console restart stays unrecorded by design; only player-facing restarts mint a new `run_id`.
- `server/src/store.ts` is exercised via a Bun subprocess probe (`tests/unit/run-store-probe.ts`) because Node/Vitest workers cannot load `bun:sqlite`; it is outside the Vitest coverage include list.
- An unusable `DATABASE_PATH` degrades to store-less serving with a loud warning instead of crashing (Docker first-run fix).
- Token spoofing is possible under the local trust model (accepted, documented in review).

## Follow-ups

- none

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```

Data rollback: stop the server and delete the SQLite file (`DATABASE_PATH`, default `data/emberfall.sqlite`) — the store is additive and the wire changes are trailing-field additive within v18, so no other data migration is needed.
