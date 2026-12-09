# Review: Test speed and flake hardening

- **Track:** `20261209-test-speed-flake-hardening`
- **Type:** `chore`
- **Branch:** `t3/test-speed-flake-hardening`
- **Range:** `4bd82c4092b87aa39f429ee17d1fd040a46fd62a..035702b` (round 2; trivial fast-path fix `d107f03` after)
- **Date:** `2026-12-09`
- **Verdict:** `PASS WITH FINDINGS`

## Summary

Round 1: the hardening is sound at committed HEADs — worker bound genuinely 4 total (single shared pool across projects), project timeouts, restart-leave condition wait with assertions preserved, slim `verify`, per-worktree smoke tags, coverage gate intact. No Critical/High findings. Three Medium gaps are routed to review-fix Phase R1: dirty-tree smoke runs reuse stale images (F1), project includes would silently drop future package-level tests (F2), and the Docker-failure branches have never been executed live (F3). Two Low findings in the same file (F4, F5) fix alongside.

## Verification

Checks reused from integrated verification at `53e9a52` (zero non-conductor code changed since; only `conductor/tech-stack.md` + metadata in `83aa094`).

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| test (unit) | `bun run test:unit` (in `bun run verify`) | pass | `verification/integrated.md` — 1507 tests |
| test (integration) | `bun run test:integration` | pass | `verification/integrated.md` — 153 tests, 3× gauntlet green |
| coverage | `bun run test:coverage` | pass | 88.18/80.19/91.45/88.11 vs 80 gate |
| lint/fmt | `bun lint`, `bun fmt --check` (in verify) | pass | phase-4 primary verification |
| typecheck | `bun check -b` (in verify) | pass | 260 files, no errors |
| build | `bun run build` (in verify) | pass | phase-4 primary verification |
| smoke | `bun run test:e2e:smoke` | pass | clean-tag build at `01a3ff0`, 22 tests first attempt |
| docker-failure paths | smoke with Docker absent / daemon down | not run | finding F3 |

## Requirements

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P1.T2 | `vitest.config.ts:11-17,26`, phase-1 probe | covered |
| FR-2 | P1.T3 | `vitest.config.ts:27-44`, phase-1.md | covered |
| FR-3 | P1.T4 | `tests/integration/restart-leave.test.ts:281-297`, integrated.md 10× loop | covered |
| FR-4 | P2.T1, P2.T2 | `package.json`, phase-2.md | covered |
| FR-5 | P2.T3, P2.T5 | `conductor/workflow.md`, `ci.yml` audit | covered |
| FR-6 | P3.T1, P3.T2, P3.T4, R1.T1, R1.T3, R1.T4 | `tests/e2e/run-smoke.ts`, phase-3.md, phase-R1.md, integrated.md | covered (upgraded from partial in round 2 after F1/F3 fixes) |
| FR-7 | P2.T4 | `conductor/workflow.md` registry + protocol | covered |
| NFR-1 | P1.T4, P3.T1 | diff confined to 4 test-infra files; assertions unchanged | covered |
| NFR-2 | P1.T2, P3.T1, P3.T3 | gauntlet, ephemeral ports, per-worktree tags | covered |
| NFR-3 | P2.T5, P4.T3 | `vitest.config.ts:58-63`, coverage numbers | covered |
| AC-1 | P4.T1 | integrated.md gauntlet 3/3 | covered |
| AC-2 | P4.T2 | integrated.md 10/10 loop | covered |
| AC-3 | P2.T1, P2.T2, P4.T3 | phase-2.md, integrated.md timings | covered |
| AC-4 | P3.T4, P4.T4 | phase-3.md probe + clean-tag smoke | covered |
| AC-5 | P2.T3, P2.T4 | `conductor/workflow.md`, phase-2.md | covered |
| AC-6 | P4.T3 | integrated.md coverage | covered |

## Findings

### Critical

- none

### High

- none

### Medium

- **F1 — Smoke image tag ignores uncommitted working-tree changes**
  - **File:** `tests/e2e/run-smoke.ts:28-42,65-71,205-212`
  - **What:** Tag derives only from worktree path, HEAD and Dockerfile content; dirty-tree changes reuse a stale image via `imageExists`. Comment at lines 28-31 claims a code change produces a different tag — false for uncommitted changes.
  - **Why:** The normal edit-then-smoke loop tests old code (false greens/reds) — the failure mode FR-6 targets. Committed-HEAD evidence is correct, so literal AC-4 passes.
  - **Fix:** Include working-tree state in the identity (hash of `git diff HEAD` plus untracked non-ignored file contents, or equivalent), passed into `deriveImageIdentity`; correct the comment.
  - **Requirement:** FR-6
  - **Test gap:** Probe: modify a tracked file without committing → derived tag differs from clean HEAD; restore → matches again.

- **F2 — Project includes silently drop future package-level tests**
  - **File:** `vitest.config.ts:27-44`
  - **What:** Exhaustive unit/integration includes; any `*.test.ts` outside both trees is discovered by no project. Pre-change default include found them; `conductor/tech-stack.md` still documents colocated package-level tests as a unit location. None exist today (verified by glob: 116 = 95 + 21).
  - **Why:** Latent silent test loss for the next colocated test — worse than a failing test.
  - **Fix:** Add a catch-all third project (`**/*.test.ts` excluding e2e/unit/integration/node_modules/dist, unit timeouts), restoring pre-change discovery.
  - **Requirement:** FR-2/NFR-1
  - **Test gap:** Scratch package-level test file runs under the catch-all project (then removed).

- **F3 — Docker-failure branches never executed live**
  - **File:** `tests/e2e/run-smoke.ts:74-99,131-136`
  - **What:** `ensureDocker` ENOENT / non-zero `--version` / daemon-down branches and the `buildImage` failure branch have reasoning-only verification (phase-3.md); Bun `spawnSync` error shape at line 77 unverified live.
  - **Why:** FR-6/spec edge cases require clear actionable non-zero exits; asserted by reading, not demonstrated.
  - **Fix:** Evidence runs: PATH without docker (ENOENT), `DOCKER_HOST` at a dead endpoint (daemon down), broken Dockerfile in a scratch git repo cwd (build failure) — assert exit 1 + remedy text each.
  - **Requirement:** FR-6
  - **Test gap:** The three live runs above, recorded in `verification/phase-R1.md`.

### Low

- **F4 — `buildImage` ignores spawn errors, risks maxBuffer, double-prints stderr**
  - **File:** `tests/e2e/run-smoke.ts:111-136`
  - **What:** No `result.error` check (misleading "exit unknown"); output captured under default maxBuffer; stderr printed at lines 129-130 and embedded again at 133-134.
  - **Why:** Failure UX only; successful builds unaffected.
  - **Fix:** Mirror `runChecked`'s error check; avoid capture limits/double-print (inherit stdio or explicit maxBuffer + single report).
  - **Requirement:** FR-6
  - **Test gap:** none (failure-path UX; exercised by F3 build-failure run).

- **F5 — Absolute worktree path embedded in Docker label**
  - **File:** `tests/e2e/run-smoke.ts:121-122`
  - **What:** `org.emberfall.worktree` label embeds the absolute local path (incl. OS username); the tag already carries `worktreeHash`.
  - **Why:** Hygiene only; image is local-only today.
  - **Fix:** Store `identity.worktreeHash` in the label (or drop it).
  - **Requirement:** none
  - **Test gap:** none.

## Overrides

- none

## Plan compliance

All four phases verified with checkpoints and evidence; every task accounted for. Final code diff stays within the union of phase Touches (`helpers.ts`, `ci.yml`, `playwright.config.ts` audited, no change needed; Phase 4 conditional FLAKE-2 fix correctly not triggered — FLAKE-2 did not recur in nine full integration runs). No task marked complete without verification.

## Out of scope

- FLAKE-2 residual risk (one dawn-cards frame-wait failure observed in Phase 1 under baseline chaos; zero recurrences since, registry-documented). No action unless it recurs; the registry protocol governs.
- Playwright parallelism and RM-30 e2e spec work remain excluded per spec.

## Debt

- none deferred — F1–F5 all routed to Phase R1.

## Doc sync

`updated` — pre-review sync `83aa094`; post-review sync in this commit (tech-stack note now covers the catch-all `package` project and the working-tree hash in the smoke tag).

## Round 2

Delta re-review (`d1ead0e..dca9b45`, new reviewer session; primary's chain on `dca9b45` reused: verify + integration + smoke exit 0, fresh-tag build `emberfall:e2e-44b15f3f9a77-dca9b45-841629e517f4-3ebcced4d909`, 22/22):

- **F1 fixed** — tree hash covers `git diff HEAD` (staged+unstaged; binary edits change the diff's index-hash line) plus untracked bytes; clean constant `3ebcced4d909` verified by probe and by the primary tag.
- **F2 fixed** — catch-all `package` project; probe ran under it; unit/full counts unchanged (95/116).
- **F3 fixed** — three live runs exit 1 with remedy/actionable text (ENOENT shim, `DOCKER_HOST` dead endpoint, broken-Dockerfile build).
- **F4 fixed** — error-first, 64 MiB capture, single failure report (F3 build run shows one error block).
- **F5 fixed** — label carries `worktreeHash` only.
- **FR-6 upgraded partial → covered.** All other requirements unchanged.

New findings from the delta (both Low, FR-6):

- **N1 — `git ls-files` without `-z` C-quotes special filenames** (`tests/e2e/run-smoke.ts:105-109` at review time). Non-ASCII untracked filename → quoted pseudo-path → ENOENT crash with raw error. Fail-closed. Fix: `-z`, split on `\0`, untrimmed capture.
- **N2 — successful build stderr dropped** (`run-smoke.ts:187`). Only stdout written on success. Fix: also write stderr on the success path.

Verdict round 2: **PASS WITH FINDINGS** (0 Critical, 0 High, 0 Medium, 2 Low).

## Fix rounds

### Round 1 — Phase R1 (checkpoint `dca9b45`, evidence `verification/phase-R1.md`)

F1–F5 fixed via delegated Phase R1 (squashed `dca9b45`); primary independently re-ran `verify && test:integration && test:e2e:smoke` green on the checkpoint.

### Round 2 — trivial fast path (primary, commit `d107f03`)

N1 fixed (`-z` listing, untrimmed) with live probe evidence (`.conductor/evidence/probe-n1-nonascii.ts`: non-ASCII untracked file changed the hash without throwing; removal restored the prior hash). N2 fixed (success-path stderr written). Verification: `bun run verify` exit 0; `bun run test:e2e:smoke` exit 0 on `d107f03` (log `.conductor/evidence/primary-smoke-r2.log`). Integration suites not re-run — the touched file is only loaded by the smoke runner.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | PASS WITH FINDINGS | 0 | 0 | 3 | 2 | 0 |
| 2 | PASS WITH FINDINGS | 0 | 0 | 0 | 2 | 5 (F1–F5; N1–N2 via fast path `d107f03`) |
