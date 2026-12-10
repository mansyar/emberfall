# Integrated verification — track `20261210-run-history-end-of-run-summary`

Fresh full run on the final tree (`c0833fd`). A fresh run (rather than reuse
of the Phase 6 layers) was required per conductor-implement §5.1: the manual
browser pass landed non-`conductor/` fixes after the Phase 6 automated layers
(`886adb7` defeat copy label, `e41d4e6` startup connect, `8d53698` pending-join
flush). The Docker layer is reused from Phase 6 (`79e1f73`): no
Docker-affecting file changed after it (later fixes are client-only).

| Layer | Command | Exit | Result |
|---|---|---|---|
| verify | `bun run verify` | 0 | typecheck + lint + fmt check + unit + build green |
| integration | `bun run test:integration` | 0 | 25 files, 187 tests passed |
| coverage | `bun run test:coverage` | 0 | statements 88.48%, branches 80.13%, functions 91.19%, lines 88.37% (gate 80) |
| smoke | `bun run smoke` | 0 | `/health` 200 |
| E2E | `bun run test:e2e` (DEV_TOOLS=1 server, temp `DATABASE_PATH`) | 0 | 28/28 passed (6.7m) |
| Docker | `docker build` + boot (Phase 6 evidence) | 0 | DB created at `/app/data/emberfall.sqlite` with `players`/`runs`/`run_players`; restart idempotent; bad `DATABASE_PATH` degrades to store-less with warning, `/health` 200 |

Notes:

- First E2E attempt was invalidated by the harness killing the dev server at
  a 60 s shell timeout mid-suite (6 passed, infrastructure artifact, not a
  product failure); the clean rerun above passed 28/28.
- `server/src/store.ts` is outside the Vitest coverage `include` list
  (Node workers cannot load `bun:sqlite`); it is covered by the Bun
  subprocess probe tests instead.
- Manual browser pass evidence (identity persistence, lobby Records panel,
  both summaries + callouts, clear-stats, DB footprint): `phase-6.md`.

## Post-review addendum (2026-12-10, after R1 fixes)

Review round 1 found F1/F2 (Medium) + F3 (Low); R1 fixed F1/F2, delta
re-review round 2 verdict PASS (`review.md`). Because R1 changed code after
the run above, the affected layers were re-run on the final tree:

| Layer | Command | Exit | Result |
|---|---|---|---|
| verify | `bun run verify` | 0 | green (R1 primary verification) |
| integration | `bun run test:integration` | 0 | 187/187 |
| coverage | `bun run test:coverage` | 0 | same totals as above; first post-R1 attempt had 1 transient test failure under coverage load, clean rerun exit 0 |
| smoke | `bun run smoke` | 0 | `/health` 200 |
| E2E | `bun run test:e2e` | 0 | 28/28 (6.4m) |

No result changed versus the table above.
