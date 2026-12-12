# Phase 4 — Reliability Proof: verification evidence (LOCAL layers; CI addendum PENDING)

- **Track:** `20261211-e2e-probe-clock-control` — E2E probe clock control: deterministic sim time for probes
- **Phase:** 4 — Reliability Proof (P4.T2 local layers in this pass; P4.T1 docker CI collection is primary work recorded as an addendum below)
- **Date:** 2026-12-11
- **Branch:** `t3/e0a65f04`
- **Base:** `ca2ccfbb29f57d771cc6c51e3292071008fe2ca8` (track base, RM-32 merge)
- **Phase base / head at start of this pass:** `e77cec1022e927414a90a14530330500bb27dbf6` (Phase 3 checkpoint `c9c2bfc` + plan state commit) — head before this evidence-only commit
- **Result (local layers): verified** — full local E2E suite and `bun run verify` green at the phase-base head; AC-6/diff audit clean.
- **Result (phase overall): AC-4 PENDING-CI.** This local pass does **not** claim AC-4 (3 consecutive successful docker CI jobs) proven. Per the binding split of duties, the docker CI jobs run on the track PR on GitHub Actions and are collected by the primary as an addendum (see the PENDING CI section below). Local docker smoke was run green in Phases 2–3 and was deliberately not re-run here.

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| e2e (full local) | `bun run test:e2e` | 0 | **28/28 passed (14.7m)**, 1 worker. All eleven spec files green: arenas 3/3 (chapel 2.6m, pond 1.6m, campsite 38.9s), art 2/2, audio 2/2, boss 7/7, dev-console 1/1, host 2/2, reconnect 1/1, restart 3/3, revive 2/2, smoke 3/3, stoke 2/2 |
| static+unit+build | `bun run verify` | 0 | typecheck clean (286 files), lint clean, format check clean (313 files), unit **1611/1611 passed** (104 files, 16.35s), client build (949 modules) and server bundle (138 modules) green |
| audit | `git status --porcelain` (before and after both runs) | 0 | clean at start and after the runs (build/test artifacts ignored) |
| audit | `git diff --name-only ca2ccfbb29f57d771cc6c51e3292071008fe2ca8..HEAD` | 0 | changed-file list audited in §Diff audit below |
| audit | `git log --oneline --max-count=20 ca2ccfbb29f57d771cc6c51e3292071008fe2ca8..HEAD` | 0 | 8 commits: track init `8d04391`, phase-1 evidence `66e3094`, phase checkpoints `6bc2c6b`/`29eac38` (state), `c4c634c` (Phase 2 code), `77018e1` (state), `c9c2bfc` (Phase 3 code), `e77cec1` (state) |

No code was changed in this phase (evidence only). No docker smoke was run locally in this pass, per the brief.

## Primary verification (orchestrator, independent of the phase subagent)

- `phase_guard.py --track 20261211-e2e-probe-clock-control --phase 4 --reported-commits 47f70aa` → `ok:true`, evidence-only diff (only `verification/phase-4.md`), `can_squash:true`, no blockers.
- Primary `bun run verify` at `47f70aa` → exit 0: typecheck clean (286 files), lint clean, format clean (313 files), unit 1611/1611 (104 files), client build + server bundle green. The full local `bun run test:e2e` 28/28 (14.7m) was run by the phase subagent at phase-base head `e77cec1`; the only change since is this evidence-only commit, so the suite result carries to the phase checkpoint.

## Conductor review (independent reviewer subagent, 2026-12-11)

- Verdict: **PASS WITH FINDINGS — no blocking/major (Critical/High) findings.** Guardrail audit clean: code diff confined to 11 `tests/e2e/**` files, only pre-existing dev verbs used, no skip/only/quarantine, no timeout inflation, pause confirmed via server dev state, keyboard segments only inside unpaused bursts, LIVE probes (`smoke` Esc, boss 20 Hz, `reconnect`) untouched, assertions preserved (bleedout threshold strengthened). The Phase-3 revive already-ended deviation was assessed as correctness-preserving (same surfaces/values/budgets in both branches).
- Four Low findings, all fixed by the primary in the review-fix commit on top of `b6b7324` (before PR creation, so the AC-4 docker proof covers the fixed code):
  - F1 `boss.spec.ts`: Gaunt kill loop fire re-pin now uses shared `stokeFireFull` instead of the per-spec `dev()` shim.
  - F2 `arenas.spec.ts`: stale "0.5 halves sim-time burn" comments corrected to timescale 1 (matching the burst options).
  - F3 `revive.spec.ts`: already-ended routing now matches only victory (2) / defeat (3), not dawn (1).
  - F4 `verification/phase-2.md` row #7: corrected to pause-confirmed-after-canvas (pause-at-create is impossible for the preset flow).
- Pre-PR gates (primary): `bun run test:integration` 187/187 passed; `bun run test:coverage` passed the 80% gate (88.48% statements overall; no new `shared/`/`server/` code in this track).

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-4 | 3 consecutive successful docker CI jobs on the track branch, run IDs recorded | PENDING CI section below (primary addendum on the track PR) | **pending-primary-CI** — not claimed locally |
| AC-5 | Local `bun run verify`, `bun run test:e2e:smoke`, and full `bun run test:e2e` green | `bun run verify` exit 0 (unit 1611/1611) and full `bun run test:e2e` exit 0 (28/28, 14.7m) in the commands table above; docker `test:e2e:smoke` was green in Phases 2–3 (28/28) and is the CI proof surface for the pending addendum | **Met (local layers)** |
| AC-6 | No `.skip`, `.only`, quarantine, or expected-fail annotations introduced (diff evidence) | §AC-6 audit below: RM-32 pattern plus quarantine/expected-fail word greps over `tests/e2e` at HEAD — no annotation matches | **Met** |
| FR-5 (via P4.T1) | Reliability proven with 3 consecutive successful docker CI jobs | Primary addendum (pending) | pending-primary-CI |
| FR-6 / NFR-2 (via P4.T2) | Full local suite green; no skip/quarantine annotations in diff | Commands table + §AC-6/§Diff audit | **Met (local layers)** |

## AC-6 / NFR-2 audit

Greps over `tests/e2e` at HEAD `e77cec1` (a superset of the track diff vs base, following the RM-32 Phase 4 precedent):

| Pattern | Scope | Result |
| --- | --- | --- |
| `\.skip\(\|\.only\(\|fixme\|test\.describe\.parallel` (RM-32 pattern) | `tests/e2e` | **no matches** |
| `\.skip\|\.only\|fixme\|describe\.parallel\|test\.fail\|expect\.fail\|quarantin` (case-insensitive) | `tests/e2e` | **no matches** |
| `quarantine\|expected-?fail\|xfail\|skip.*ci\|@skip` (case-insensitive) | `tests/e2e` | **no matches** |
| `quota\|skipped` (case-insensitive, supplementary word grep per RM-32) | `tests/e2e` | 1 prose comment only: `tests/e2e/revive.spec.ts:267` ("so the poll is skipped") — not an annotation |

No `.skip`/`.only`/`fixme`/`test.describe.parallel`/quarantine/expected-fail annotation exists in `tests/e2e` at HEAD, and therefore none was added in the track diff vs base `ca2ccfbb29f57d771cc6c51e3292071008fe2ca8`.

## Diff audit

`git diff --name-only ca2ccfbb29f57d771cc6c51e3292071008fe2ca8..HEAD` (39 files):

- **Code/test scope — `tests/e2e/**` only (11 files):** `arenas.spec.ts`, `art.spec.ts`, `audio.spec.ts`, `boss.spec.ts`, `dev-console.spec.ts`, `dev-fixtures.ts`, `host.spec.ts`, `restart.spec.ts`, `revive.spec.ts`, `smoke.spec.ts`, `stoke.spec.ts`.
- **This track's conductor artifacts (7 files):** `conductor/tracks/20261211-e2e-probe-clock-control/{index.md, metadata.json, plan.md, spec.md, verification/phase-1.md, verification/phase-2.md, verification/phase-3.md}` (+ this `phase-4.md` evidence-only commit).
- **Track-init scaffold/state (21 files):** `conductor/archive/20261211-e2e-probe-clock-control/**` (19 files: a conductor snapshot including the RM-32 track artifacts), `conductor/roadmap.md`, `conductor/tracks.md` — all introduced by the primary's track-initialisation commit `8d04391` (`chore(conductor): initialize track …`, 25 files incl. the track artifacts above), not by phase work. Recorded here because it is broader than the brief's expected list; it is conductor state from track creation, contains no product/code/config change, and precedes all phase commits.
- **Zero changes under:** `server/`, `client/`, `shared/`, `content/`, `.github/`, `package.json` — confirmed by inspection of the full name list. No product behavior or config change (AC-3/FR-4 hold by construction for the whole track diff).
- `git status --porcelain` was clean before and after the verification runs; `.conductor/goal.json`/runs artifacts are gitignored/untracked and do not appear in the diff.

## PENDING CI — primary addendum (P4.T1; AC-4 / FR-5)

> **Status: PENDING-PRIMARY-CI.** The docker CI jobs below run on the track PR on GitHub Actions. The primary appends the per-run docker-job table after PR creation and collects the runs strictly sequentially. This local pass claims nothing about AC-4.

Protocol (RM-32 precedent):

- Success bar: **3 consecutive successful docker CI jobs** on the track branch; record run IDs, head SHAs tested, docker job IDs, conclusions, durations, and run URLs.
- On a docker-job failure, restart the consecutive count **once**; a second failure stops the proof as **blocked**. No reruns beyond the single restart, no code changes between proof runs (evidence-only commits between runs are allowed).
- The final evidence commit that closes the proof ends with `[skip ci]` so it triggers no extra run (RM-32 precedent).

| Attempt | Run ID | Head SHA tested | Docker job | Conclusion | Duration | Run URL |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 48696908941 | `e1a87bcee94d547cc000a6e3f0746b298aaced4f` | 149686335250 (`docker`) | **success** | 22m36s (02:17:11Z–02:39:47Z) | https://github.com/mansyar/emberfall/actions/runs/48696908941 |

Run 1 green (all four CI jobs passed: docker, unit, static; deploy skipped as PR-only). Consecutive count: 1/3. Run 2 is triggered by the evidence-only commit recording this row.

| Attempt | Run ID | Head SHA tested | Docker job | Conclusion | Duration | Run URL |
| --- | --- | --- | --- | --- | --- | --- |
| 2 (attempt 1) | 48700003199 | `04f9765b82d3b7243835341c8c140e574de67a8e` | 149696905368 (`docker`) | **failure** | 67m41s (02:40:44Z–03:48:25Z) | https://github.com/mansyar/emberfall/actions/runs/48700003199 |
| 2 (attempt 2, single restart per P4.T1.2) | 48700003199 | `04f9765b82d3b7243835341c8c140e574de67a8e` | 149726780161 (`docker`) | **success** | 24m47s (03:51:05Z–04:15:52Z) | https://github.com/mansyar/emberfall/actions/runs/48700003199 |

Failure record (run 2, attempt 1) — preserved per protocol; the run's code is docs-only vs green run 1 (`e1a87bc`), and the same restart handshake passed in `restart.spec.ts` within the same run:

- `arenas.spec.ts` chapel: restart re-arm handshake failed — `#ended` never hid within 60s after the `#ended-restart` click; server dev state readback showed `ended:true, paused:true, phase:3`, both players `downed:true, hp:0` (restart never landed server-side in either attempt). Pond test hit the 410s test timeout in `expectBlockedByPondPine`; campsite picker test failed `expect(end.y).toBeGreaterThan(540)` (southward move short).
- `boss.spec.ts`: shield test `blocked.accepted` was `true` (expected `false`), and the retry hit `invalid_phase: The Warden cannot start that attack now` in the dev-console log.
- `revive.spec.ts`: `#downed` never hid within 15s at the revive-burst assert (both attempts).

Diagnosis: load-shaped, not a code delta. The `docker` job's `test:e2e:smoke` step took ~67m vs run 1's ~22m end-to-end, with timeout-shaped failures across three files and no deterministic reproduction locally (full suite green locally repeatedly). No timeout inflation was applied (forbidden in lieu of conversion). Per P4.T1.2 the failed job was restarted once (`gh run rerun --failed`, attempt 2, same head `04f9765`): **success**, 24m47s. Consecutive count: 2/3 (run 1 + run 2 attempt 2). Run 3 is triggered by the evidence-only commit recording these rows; its outcome is recorded the same way.

| Attempt | Run ID | Head SHA tested | Docker job | Conclusion | Duration | Run URL |
| --- | --- | --- | --- | --- | --- | --- |
| 3 | 48712245658 | `be8be42ab8692bd4ea2400521e56d31759a5c0f5` | 149738160909 (`docker`) | **success** | 23m06s (04:18:36Z–04:41:42Z) | https://github.com/mansyar/emberfall/actions/runs/48712245658 |

**AC-4 verdict: MET.** Three consecutive green docker CI jobs on the track PR: run 1 `48696908941` @ `e1a87bc`, run 2 `48700003199` @ `04f9765` (attempt 2, the single protocol restart after the recorded attempt-1 failure above), run 3 `48712245658` @ `be8be42`. Test-code head is `e1a87bc` throughout (runs 2–3 differ only by evidence commits). This final evidence commit is marked `[skip ci]` so the proof sequence terminates instead of self-triggering.

## Evidence paths

- This report: `conductor/tracks/20261211-e2e-probe-clock-control/verification/phase-4.md`
- Prior-phase evidence: `conductor/tracks/20261211-e2e-probe-clock-control/verification/phase-1.md` (clock audit), `phase-2.md` (probe conversion; local 28/28 + docker smoke 28/28), `phase-3.md` (controlled-time lifetime specs; repeated local runs + local container smoke)
- Contract: `conductor/tracks/20261211-e2e-probe-clock-control/spec.md`, `plan.md` (Phase 4)
- RM-32 protocol precedent (read-only): `conductor/tracks/20261210-e2e-flake-hardening/verification/phase-4.md`

## Deviations

- None in this phase. No code, test, or config file was touched; the only file written is this evidence file (within `Touches: conductor/tracks/20261211-e2e-probe-clock-control/verification/**`). The track-init scaffold files listed in §Diff audit predate this phase (primary commit `8d04391`) and are recorded for a complete diff audit, not as a phase deviation.

## Notes

- The full local suite time (14.7m) is in line with Phase 2's primary-verified local run (13.3m–13.5m); no material runtime regression signal locally (FR-6) — the CI docker jobs remain the arbiter under runner latency.
- AC-4 stays **pending-primary-CI**: the primary creates/pushes the track PR, collects 3 consecutive green docker jobs (single-restart protocol above), and appends the run-ID table to this file. This local pass must not be read as AC-4 proof.
- P4.T1 is handled by the primary on the PR; P4.T2 (full local suite + AC-6/diff audit) is complete in this pass.
