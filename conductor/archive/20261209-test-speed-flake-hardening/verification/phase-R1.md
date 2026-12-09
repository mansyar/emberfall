# Phase R1 Verification — Review Fixes F1–F5

- Track: `20261209-test-speed-flake-hardening`
- Phase: R1 — Review Fixes (round 1, findings F1–F5 in `review.md`)
- Date: 2026-12-09
- Branch: `t3/test-speed-flake-hardening`
- Phase base: `d1ead0eacf53a99b91692c16611e98905cf33c1b`
- Result: **verified**

## Summary

All five findings were fixed with root-cause changes confined to `tests/e2e/run-smoke.ts`
and `vitest.config.ts`. F1 is demonstrated by a four-state working-tree probe, F2 by a
temporary colocated test that ran under the new `package` project plus unchanged file
counts, and F3 by three live Docker-failure runs. F4/F5 were fixed alongside and are
visible in the build-failure run output. No scope expansion; no product decision needed.

## Findings

### F1 — working-tree state in the smoke image identity

**Change:** `ImageIdentity` gains `treeHash`. `deriveTreeHash(diff, untracked)` is a new
pure, exported function: it hashes the `git diff HEAD` text (tracked staged+unstaged
changes) plus the normalized relative path and raw bytes of every untracked non-ignored
file, with length-prefixed fields and path sorting so identical states hash identically.
`currentTreeHash()` is exported and gathers that state with `git diff HEAD` and
`git ls-files --others --exclude-standard --full-name`, reading file contents as
`Buffer` (not utf8) relative to `git rev-parse --show-toplevel`. `.conductor/` is
gitignored, so probe artifacts do not enter the hash. `deriveImageIdentity()` stays pure
and exported, now takes `treeHash` and embeds it as a fourth tag component:
`emberfall:e2e-<worktree12>-<head7>-<dockerfile12>-<tree12>`. A clean tree yields the
constant empty-state tree hash. The JSDoc that claimed a code change alone changes the
tag was corrected to describe uncommitted edits and untracked files explicitly.
`runChecked` now passes an explicit 64 MiB `maxBuffer` (covering `git diff HEAD` and
`git ls-files`), and `buildImage` does the same for `docker build` output.

**Probe:** `.conductor/evidence/probe-r1-tree-identity.ts` imports the exported
`currentTreeHash` and `deriveImageIdentity`, saves the exact original bytes of the
tracked file `shared/src/rng.ts`, appends one byte, hashes, then restores the saved
bytes; it then adds an untracked file at the repo root, hashes, and removes it. It
asserts the dirty hashes differ from clean and that the final hash returns to clean.

| Command | Exit | Key output |
|---|---:|---|
| `bun run .conductor/evidence/probe-r1-tree-identity.ts` | 0 | empty-state hash equals clean hash; dirty hashes differ; `PASS: tree changes alter the tag; restoring the tree restores the clean hash` |

| State | Tree hash | Derived tag |
|---|---|---|
| clean tree (HEAD `d480f91`) | `3ebcced4d909` | `emberfall:e2e-44b15f3f9a77-d480f91-841629e517f4-3ebcced4d909` |
| pure empty-state `deriveTreeHash('', [])` | `3ebcced4d909` | — (asserted equal to the clean value) |
| tracked byte appended | `f87efb564c32` | `emberfall:e2e-44b15f3f9a77-d480f91-841629e517f4-f87efb564c32` |
| untracked root file added | `860089d57f96` | `emberfall:e2e-44b15f3f9a77-d480f91-841629e517f4-860089d57f96` |
| restored | `3ebcced4d909` | `emberfall:e2e-44b15f3f9a77-d480f91-841629e517f4-3ebcced4d909` |

The authoritative probe run was made with a clean tree at the verification HEAD, so the
clean value equals the constant empty-state hash and the clean tag matches the smoke tag
below. An earlier preliminary run before the code commits showed the same
change/restore behaviour from a dirty baseline. The probe leaves `git status --short`
clean; no `git checkout`/`reset` was used to restore the tracked file.

### F2 — catch-all Vitest project

**Change:** a third project named `package` was added to `vitest.config.ts` with
`include: ['**/*.test.ts']`, `exclude` for `node_modules`, `dist`, `tests/e2e`,
`tests/unit` and `tests/integration`, and the unit 5 s test/hook timeouts. This restores
pre-change discovery for colocated package-level tests without double-discovering the
existing trees.

| Command | Exit | Key output |
|---|---:|---|
| `bunx vitest run server/src/smoke-probe.test.ts` | 0 | `Test Files 1 passed (1)`, `Tests 1 passed (1)` |
| `bunx vitest run server/src/smoke-probe.test.ts --reporter=verbose` | 0 | `✓ \|package\| server/src/smoke-probe.test.ts > package project probe > is discovered outside the unit and integration trees` |
| `bun run test:unit` (probe removed) | 0 | `Test Files 95 passed (95)`, `Tests 1507 passed (1507)` |
| `bun run test` (probe removed) | 0 | `Test Files 116 passed (116)`, `Tests 1660 passed (1660)` |

The temporary `server/src/smoke-probe.test.ts` was deleted after the probe. Unit and
full-suite file counts still match the review baseline (95 + 21 = 116): no
double-discovery.

### F3 — live Docker-failure evidence

All three runs were executed synchronously in the foreground. Temp artifacts were
deleted afterwards.

1. **ENOENT — Docker CLI absent.** Temp bin dir `.conductor/evidence/fakebin/` held
   only a `git.cmd` shim (`@echo off` then a call to the real git at
   `C:\Program Files\Git\cmd\git.exe`). `PATH` was set to that dir alone and Bun was
   invoked by absolute path (`C:\Users\Ansyar\.bun\bin\bun.exe run tests/e2e/run-smoke.ts`);
   `PATH` was restored immediately after.
   - Exit: **1**
   - Output: `Docker is required for the local E2E smoke runner: Docker CLI not found. Install and start Docker, or set E2E_BASE_URL to an external runner URL.`
   - Confirms the `spawnSync` `error.code === 'ENOENT'` branch at `ensureDocker`.

2. **Daemon down.** `$env:DOCKER_HOST='tcp://127.0.0.1:9'` then
   `bun run tests/e2e/run-smoke.ts`; the variable was removed after the run. DOCKER_HOST
   was honoured — no `docker` PATH shim/substitution was needed.
   - Exit: **1**
   - Output: `Docker is required for the local E2E smoke runner; daemon unavailable: error during connect: Get "http://127.0.0.1:9/v1.51/info": dial tcp 127.0.0.1:9: connectex: No connection could be made because the target machine actively refused it.. Install and start Docker, or set E2E_BASE_URL to an external runner URL.`
   - Confirms the daemon-unavailable branch and that failure happens before any build or
     Playwright work.

3. **Build failure.** Scratch dir `.conductor/evidence/scratch-broken/` was `git init`ed,
   given one commit (so `git rev-parse HEAD` resolves), and a Dockerfile whose sole
   instruction is `INVALID_INSTRUCTION this-is-not-a-valid-dockerfile-instruction`.
   Bun was invoked by absolute path on this repo's `tests/e2e/run-smoke.ts` with that
   scratch dir as cwd.
   - Exit: **1**
   - Output: `E2E image: emberfall:e2e-6d31d4c305c6-c5486f8-841629e517f4-3ebcced4d909`,
     `building emberfall:e2e-6d31d4c305c6-c5486f8-841629e517f4-3ebcced4d909 ...`,
     `docker build failed for ... (exit 1):` followed once by
     `ERROR: failed to build: failed to solve: dockerfile parse error on line 1: unknown instruction: INVALID_INSTRUCTION`.
   - Confirms the `buildImage` failure branch; the stderr appears **once** (F4).
   - Scratch dir deleted afterwards.

### F4/F5 — `buildImage` errors, single report, label hygiene

**Change:** `buildImage` checks `result.error` first and throws its message (mirroring
`runChecked`), captures build output with an explicit 64 MiB `maxBuffer`, writes stdout
only on success, and reports failure output once inside the thrown error — eliminating
the duplicate stderr print. The `org.emberfall.worktree` build label now carries
`identity.worktreeHash` instead of the absolute local path.

**Evidence:** the F3 build-failure run exited 1 with exactly one docker-error block;
no separate raw stderr dump preceded it. The successful smoke run below verifies the
unchanged success path.

## Final verification

Exact command, run once from a clean tree at HEAD `d480f914b2d9598394c573b971b12f18ddcd75df`:

`bun run verify && bun run test:integration && bun run test:e2e:smoke`

Overall exit: **0**. All three stages passed in sequence.

| Stage | Command | Exit | Key output |
|---|---|---:|---|
| static | `bun check -b` (in `verify`) | 0 | `✓ No type errors in 260 files across 1 project` |
| lint | `bun lint` (in `verify`) | 0 | `oxlint` clean |
| format | `bun fmt --check` (in `verify`) | 0 | `All 287 files are formatted.` |
| unit | `bun run test:unit` (in `verify`) | 0 | `Test Files 95 passed (95)`, `Tests 1507 passed (1507)` |
| build | `bun run build` (in `verify`) | 0 | Vite client build (942 modules) and `bun build` server bundle (134 modules) |
| integration | `bun run test:integration` | 0 | `Test Files 21 passed (21)`, `Tests 153 passed (153)` |
| smoke | `bun run test:e2e:smoke` | 0 | Built the image, all 8 spec files / 22 tests passed |

Smoke image tag used (exact): **`emberfall:e2e-44b15f3f9a77-d480f91-841629e517f4-3ebcced4d909`**.
The runner logged `E2E image: ...` then `building ...` (no cached image for the new
four-component tag). Spec files, all passing: `art`, `audio`, `boss`, `dev-console`,
`restart`, `revive`, `smoke`, `stoke`. The container was cleaned up by the runner's exit
handler. No coverage gate change; no new `shared/`/`server/` runtime code.

## Evidence paths

- `.conductor/evidence/probe-r1-tree-identity.ts` — F1 four-state identity probe.
- This report — per-finding changes, probes, exit codes and key outputs.
- Temporary artifacts (`.conductor/evidence/fakebin/`,
  `.conductor/evidence/scratch-broken/`, `server/src/smoke-probe.test.ts`,
  `probe-r1-untracked.tmp`) were removed after use.

## Deviations

- none

## Notes

- The scratch F3 repo needed one commit for `git rev-parse HEAD`; this was setup for the
  evidence run, not a code change.
- DOCKER_HOST worked directly, so the documented `docker` PATH-shim fallback was not
  used.

## Primary verification

- Guard: `phase_guard.py --phase R1 --reported-commits c68d001,1a5c159,d480f91,98a8268` → `ok: true`, clean tree, squashable, no state/secret violations, changes confined to Touches + this evidence file.
- Primary read the full diff (`run-smoke.ts`, `vitest.config.ts`): F1 length-prefixed pure hash over `git diff HEAD` + untracked bytes; F2 catch-all excludes prevent double-discovery; F4 error-first + single report; F5 hash label. No issues found.
- Squashed to `dca9b45` (`fix(test): Harden smoke image identity and package-level test discovery`), tree identical to the subagent's verified state.
- Primary independently re-ran `bun run verify && bun run test:integration && bun run test:e2e:smoke` on `dca9b45`: exit 0 — 1507 unit, 153 integration, smoke built fresh tag `emberfall:e2e-44b15f3f9a77-dca9b45-841629e517f4-3ebcced4d909` (clean-tree hash `3ebcced4d909` matches the probe constant) and all 22 tests passed across 8 spec files.
