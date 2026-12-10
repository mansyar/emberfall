# Integrated Verification — Test Speed and Flake Hardening

- Track: `20261209-test-speed-flake-hardening` (Test speed and flake hardening)
- Phase: 4 — Integrated Verification Under Load
- Date: 2026-12-09
- Branch: `t3/test-speed-flake-hardening`
- Base / head commit (code under test): `01a3ff02ac70ecc08a81e49c74790318cbbe3e7e` (phase base; no code changed in this phase — only evidence)
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | ---: | --- |
| gauntlet ×3 | `bun run verify` | 0 each | Static + 95 unit files / 1507 tests + client/server build; no integration files in the Vitest run |
| gauntlet ×3 | two concurrent `bun run test:integration` (PowerShell Start-Job pair, both awaited) | 0,0 each | 21 files / 153 tests per run; six concurrent-load integration runs, zero retries |
| loop | `bunx vitest run tests/integration/restart-leave.test.ts` ×10 with two concurrent `test:integration` load jobs | 0 ×10 | 8 tests per run, 10/10 green; both load integrations also 0 |
| phase verification | `bun run verify && bun run test:integration && bun run test:coverage` | 0 | All three layers green in the exact documented single-run sequence |
| coverage | `bun run test:coverage` (inside the chain above) | 0 | 116 files / 1660 tests; statements 88.18 %, branches 80.19 %, functions 91.45 %, lines 88.11 % (all ≥ 80) |
| tag probe | `bun run .conductor/evidence/probe-image-tag.ts` | 0 | Current HEAD tag `emberfall:e2e-44b15f3f9a77-01a3ff0-841629e517f4`; synthetic second worktree tag `emberfall:e2e-48ef44bc8d3d-01a3ff0-841629e517f4` (distinct) |
| clean state | `docker image inspect emberfall:e2e-44b15f3f9a77-01a3ff0-841629e517f4 --format "{{.Id}}"` | 1 | `No such image` — per-worktree tag absent before the smoke re-check |
| smoke | `bun run test:e2e:smoke` | 0 | Built `sha256:fc3f8773a84dd08a1d238e2fe11570d63f586bec5462811a6154dce0ee06303c` at current HEAD, then all 8 spec files / 22 tests green on the first attempt (no rerun needed) |

## P4.T1 — Parallel-load gauntlet (AC-1)

Three consecutive rounds, each: one `bun run verify` in the foreground, then **two** `bun run test:integration` runs launched concurrently in the same PowerShell command block and both awaited (`Start-Job` / `Wait-Job`; exit markers and output tails captured from each). Zero retries; no conditional FLAKE-2 fix was needed.

| Round | verify exit | verify wall | verify Vitest (unit) | integration A exit | A Vitest | integration B exit | B Vitest | pair wall |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 0 | 28.8 s | 24.67 s | 0 | 26.55 s | 0 | 26.49 s | 28.1 s |
| 2 | 0 | 13.0 s | 11.32 s | 0 | 21.34 s | 0 | 21.40 s | 22.1 s |
| 3 | 0 | 13.3 s | 11.63 s | 0 | 21.46 s | 0 | 21.29 s | 21.9 s |

Every integration run reported `Test Files 21 passed (21)`, `Tests 153 passed (153)`. The three verify runs reported 95 files / 1507 tests and clean static + build steps. No round failed, so the conditional FLAKE-2 clause (restart the count after a load-sized fix) never applied.

## P4.T2 — restart-leave 10× loop under load (AC-2)

Ten consecutive `bunx vitest run tests/integration/restart-leave.test.ts` invocations, with two `bun run test:integration` jobs running concurrently as gauntlet-style load for the duration of the loop (overlap covered runs 1–10; both load jobs exited 0).

| Run | Exit | Wall | Vitest duration | Tests |
| ---: | ---: | ---: | ---: | --- |
| 1 | 0 | 4.22 s | 3.71 s | 8 passed |
| 2 | 0 | 3.88 s | 3.44 s | 8 passed |
| 3 | 0 | 4.40 s | 3.82 s | 8 passed |
| 4 | 0 | 4.39 s | 3.86 s | 8 passed |
| 5 | 0 | 4.68 s | 4.02 s | 8 passed |
| 6 | 0 | 3.75 s | 3.27 s | 8 passed |
| 7 | 0 | 3.70 s | 3.28 s | 8 passed |
| 8 | 0 | 3.71 s | 3.28 s | 8 passed |
| 9 | 0 | 3.65 s | 3.23 s | 8 passed |
| 10 | 0 | 3.64 s | 3.25 s | 8 passed |

Loop wall time 18:34:19 → 18:34:59 (~40 s). Zero failures; the FLAKE-1 grace race did not recur.

## P4.T3 — Timings vs Phase 1 baseline and coverage gate (AC-3, AC-6)

| Measurement | Phase 1 baseline (red) | Phase 2 inner loop | This phase (green, under load) |
| --- | --- | --- | --- |
| `bun run verify` wall | 113.9 s (116 workers, 10 failed / 106 passed files, 13 failed / 1647 passed tests) | ≈ 58 s | 13.0–28.8 s (3 gauntlet rounds + chain) |
| verify Vitest duration | 98.82 s (unit + integration) | 53.92 s (unit only) | 11.32–24.67 s (unit only, 95 files / 1507 tests) |
| `bun run test:integration` | 36.7 s wall / 33.86 s Vitest; 1 failed file (restart-leave grace race) | not re-run in Phase 2 | 21.02 s Vitest (chain); 21.29–26.55 s Vitest under 2× load; 21 files / 153 tests green |
| coverage percentages | 88.18 / 80.19 / 91.45 / 88.11 | unchanged | 88.18 / 80.19 / 91.45 / 88.11 (statements / branches / functions / lines) |

Coverage gate is 80 % on new `shared/` and `server/` code; all four figures remain above it and are unchanged from the Phase 1 baseline. The exact phase verification chain `bun run verify && bun run test:integration && bun run test:coverage` exited 0 with each layer run exactly once.

## P4.T4 — Clean-tag smoke re-check (AC-4)

At HEAD `01a3ff0` (moved since Phase 3's `d2acf2f` checkpoint), the derived per-worktree tag was `emberfall:e2e-44b15f3f9a77-01a3ff0-841629e517f4`. `docker image inspect` returned `No such image` (exit 1), confirming clean state. `bun run test:e2e:smoke` logged the tag, built the image (`sha256:fc3f8773…`), and passed **all 8 spec files / 22 tests on the first attempt** — no rerun protocol needed. The tag-derivation probe again showed a distinct tag for a synthetic second worktree. Phase 3 provides the original clean-build proof; this is the final-HEAD re-check.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-1 | 3 consecutive green verify + integration under 2 concurrent integration runs, zero retries | P4.T1 gauntlet table (3 rounds × 3 green runs) | pass |
| AC-2 | restart-leave passes 10 consecutive runs under load | P4.T2 table (10/10, plus two green load integrations) | pass |
| AC-3 | verify runs unit only; documented sequence runs integration once; before/after timings recorded | P4.T1 verify rows (95 unit files, no integration); P4.T3 comparison table; Phase 2 evidence | pass |
| AC-4 | Clean-state smoke builds its own tag and passes; two worktrees produce different tags | P4.T4 (inspect miss → build → 22 tests green); probe tags; Phase 3 evidence | pass |
| AC-5 | workflow.md registry/protocol and commands match package.json | Phase 2 evidence (`phase-2.md` P2.T3/P2.T4, workflow.md §§ Known-Flake Registry, Targeted-Rerun Protocol, Verification Strategy); no changes this phase | pass (by reference) |
| AC-6 | 80 % coverage gate intact and green | P4.T3 coverage row (88.18 / 80.19 / 91.45 / 88.11); phase verification chain exit 0 | pass |

## Flake registry final status

- **FLAKE-1** (restart-leave grace race): **Resolved (Phase 1)** — 10/10 consecutive greens under load in P4.T2 confirm the condition-wait fix.
- **FLAKE-2** (dawn-cards 7000 ms frame waits): **Known transient (Phase 4 watch), did not recur** — none of the nine full integration-suite runs in this phase (6 gauntlet + 2 load + 1 in the verification chain) failed on those waits. Per the conditional clause, no fix landed and the `conductor/workflow.md` registry row was left unchanged.

## Evidence paths

- `conductor/tracks/20261209-test-speed-flake-hardening/verification/integrated.md` (this report)
- `conductor/tracks/20261209-test-speed-flake-hardening/verification/phase-4.md`
- `conductor/tracks/20261209-test-speed-flake-hardening/verification/phase-1.md` (baseline and FLAKE-1 root cause)
- `conductor/tracks/20261209-test-speed-flake-hardening/verification/phase-2.md` (script/workflow restructure, FLAKE-2 registry, AC-5)
- `conductor/tracks/20261209-test-speed-flake-hardening/verification/phase-3.md` (smoke image isolation and distinct-tag proof)
- `.conductor/evidence/probe-image-tag.ts` (tag derivation probe)

## Deviations

None. The conditional `dawn-cards.test.ts` / `helpers.ts` fix did not apply (FLAKE-2 never recurred), so `conductor/workflow.md` was not edited and no file outside the evidence paths was touched.

## Notes

- All commands were run synchronously in the foreground and awaited; the only concurrency is the pair of integration jobs explicitly required by P4.T1/P4.T2, launched and awaited within a single shell invocation.
- Timings are wall-clock deltas from the shell plus the durations Vitest prints; Phase 2's ≈ 58 s figure was a warm-cache inner-loop measurement, so the 13.0–28.8 s range here is consistent (warm caches, 4-worker bound).
- The smoke run needed no rerun; the workflow targeted-rerun protocol was not invoked in this phase.
