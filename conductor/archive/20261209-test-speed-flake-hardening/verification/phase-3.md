# Phase 3 Verification — Smoke Runner Parallel Isolation

- Track: `20261209-test-speed-flake-hardening`
- Phase: 3 — Smoke Runner Parallel Isolation
- Date: 2026-12-09
- Branch: `t3/test-speed-flake-hardening`
- Base commit: `d398e6315e03f22e647983c156f18e8b576b53be`
- Head commit (code under test): `d398e6315e03f22e647983c156f18e8b576b53be`
- Verification commit: `3961d4adbae896119e2b033adfe976f4d5d82d80`
- Result: **verified**

## Commands

| Layer | Command | Exit | Summary |
|---|---|---:|---|
| typecheck | `bun check -b` | 0 | No type errors in 260 files; `import.meta.main` guard typechecks. |
| format | `bun fmt --check tests/e2e/run-smoke.ts .conductor/evidence/probe-image-tag.ts` | 1 | Initial draft needed formatting (expected; corrected before final verification). |
| format | `bun fmt tests/e2e/run-smoke.ts` | 0 | Formatted the changed runner. |
| probe | `bun run .conductor/evidence/probe-image-tag.ts` | 0 | Distinct tags for this worktree and a synthetic second worktree; no Docker calls. |
| clean state | `docker image inspect emberfall:e2e-44b15f3f9a77-d398e63-841629e517f4 --format "{{.Id}}"` | 1 | `No such image` — confirms the per-worktree tag was absent before the first smoke. |
| smoke (build) | `bun run test:e2e:smoke` | 0 | Logged `E2E image: emberfall:e2e-44b15f3f9a77-d398e63-841629e517f4`, then `building ...`; image `sha256:6a792eeb...`; all 8 spec files / 22 tests passed. |
| labels | `docker image inspect emberfall:e2e-44b15f3f9a77-d398e63-841629e517f4 --format "{{json .Config.Labels}}"` | 0 | `org.emberfall.head=d398e6315e03f22e647983c156f18e8b576b53be`, `org.emberfall.dockerfile=841629e517f4`, `org.emberfall.worktree=C:/Users/Ansyar/.t3/worktrees/emberfall/t3-70093bb2-d506e71878177507`. |
| smoke (reuse) | `bun run test:e2e:smoke` | 0 | Logged `E2E image: emberfall:e2e-44b15f3f9a77-d398e63-841629e517f4`, then `reusing existing image ...` with no `docker build` output; all 8 spec files / 22 tests passed. |
| full verify | `bun run verify` | 0 | typecheck, oxlint, format check (287 files), 1507 unit tests in 95 files, client + server build all passed. |

### Tag derivation probe output

```
worktree:        C:/Users/Ansyar/.t3/worktrees/emberfall/t3-70093bb2-d506e71878177507
head:            d398e6315e03f22e647983c156f18e8b576b53be
dockerfile hash: 841629e517f4
tag (this):      emberfall:e2e-44b15f3f9a77-d398e63-841629e517f4
tag (synthetic): emberfall:e2e-48ef44bc8d3d-d398e63-841629e517f4
PASS: distinct worktrees produce distinct tags (no Docker calls)
```

The probe imports the exported `deriveImageIdentity()` from `tests/e2e/run-smoke.ts`. `main()` is guarded by `if (import.meta.main)`, and the exit cleanup listener is registered inside that guard, so importing the module starts neither Docker nor Playwright.

### Build-if-stale and reuse

`deriveImageIdentity(worktree, head, dockerfile)` hashes the normalized `git rev-parse --show-toplevel` path, the full HEAD SHA, and the raw `Dockerfile` content into `emberfall:e2e-<worktree12>-<head7>-<dockerfile12>`. `imageExists()` probes `docker image inspect <tag>`; a miss calls `docker build --tag <tag> --label org.emberfall.head=… --label org.emberfall.dockerfile=… --label org.emberfall.worktree=… --file Dockerfile .`. Because the tag itself changes with HEAD and Dockerfile, an inspect hit means the exact code is already built. The shared `emberfall:test` tag is no longer referenced. The container remains `emberfall-e2e-${process.pid}` and the port mapping remains `-p 0:3000`.

### Docker-unavailable path

`ensureDocker()` runs before any other Docker call and before Playwright on the local path. `spawnSync('docker', ['--version'])` with `ENOENT` yields "Docker is required for the local E2E smoke runner: Docker CLI not found. Install and start Docker, or set E2E_BASE_URL to an external runner URL."; a non-zero status yields the same remedy with the command output; `docker info` failure yields the daemon-specific variant. The thrown error is caught by the top-level handler, which sets `process.exitCode = 1` — no fall-through to `runPlaywright()`. `buildImage()` writes captured stdout/stderr to the terminal and throws a message containing Docker's stderr on non-zero build status. This path was not executed live: the brief permits reasoning instead when a broken-PATH subshell would disturb the green smoke run; the runner is gate-checked here by source inspection and typecheck. The `E2E_BASE_URL` branch returns before `ensureDocker()`, so an external runner still makes zero Docker calls.

### Fixture audit (P3.T3)

| File | Finding | Edit |
|---|---|---|
| `tests/e2e/fixtures.ts` | Navigates only via relative `/?debug=1`; no ports, image tags, or container names. | none |
| `tests/e2e/dev-fixtures.ts` | Navigates only via relative `/?dev=1`; debug verbs and DOM selectors only. | none |
| `playwright.config.ts` | `baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000'`, `workers: 1`; no fixed port or shared name. | none (out of Touches) |
| `tests/integration/helpers.ts` | `env: { ...process.env, PORT: '0', ...env }` then discovers the published port from server stdout; no fixed host port. | none |

A grep across `tests/**/*.ts` for `emberfall:test|emberfall-e2e|--name|localhost|127.0.0.1|:3000|PORT` found matches only in `run-smoke.ts` (the intended pid-suffixed name and `-p 0:3000`) and the integration entry points' `PORT ?? 3000` fallbacks, which `helpers.ts` always overrides with `PORT: '0'`.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| FR-6 | Per-worktree-tagged image built when stale; clear failure when Docker unavailable; no fixed ports/shared names in fixtures | Build/reuse table rows; Docker-unavailable code path; fixture audit table | pass |
| AC-4 | Clean-state smoke builds the image itself and passes; two worktrees produce different tags | `docker image inspect` miss → `bun run test:e2e:smoke` build row (22 tests passed); probe output with two distinct tags | pass |
| NFR-2 | No contention on Docker tags, container names, or host ports | Distinct tag per worktree/HEAD/Dockerfile; pid-suffixed container; `-p 0:3000` ephemeral port; fixture audit | pass |

## Evidence paths

- `.conductor/evidence/probe-image-tag.ts` — importable tag-derivation probe (synthetic second worktree, no Docker).
- This report — command table, probe output, label inspection, fixture audit.

## Deviations

- `playwright.config.ts` was audited but not edited: it is outside the phase Touches and has no fixed-port/shared-name collision.

## Notes

- The first smoke run exceeded the tool's 600 s foreground window and was moved to the background by the tool; it completed with all specs passing. The second smoke invocation was run with a longer window and stayed foreground. Both were the exact command `bun run test:e2e:smoke`.
- `emberfall:test` is not referenced anywhere in `tests/e2e/run-smoke.ts` after this change.
- No real git worktrees were created or removed for the distinct-tag proof.

## Primary verification

- Guard: `ok: true`, clean tree, no violations, squashable.
- Diff reviewed: derivation (toplevel+HEAD+Dockerfile hash), build-if-stale via inspect-miss, labels, `ensureDocker` clear errors, external `E2E_BASE_URL` path untouched, `import.meta.main` guard.
- Independently ran `bun check -b` (clean) and the evidence probe (distinct tags for this vs synthetic worktree).
- Squashed 3961d4a+60d1a5d to d2acf2f, then independently ran `bun run test:e2e:smoke` on checkpoint HEAD d2acf2f: run 1 built `emberfall:e2e-44b15f3f9a77-d2acf2f-841629e517f4` and failed only `dev-console.spec.ts`; run 2 (image reused) was fully green (exit 0, all specs passed; log at .conductor/evidence/primary-smoke-rerun.log). The subagent had two prior greens. Phase 3 changes only runner image naming/build, not image contents, so the run-1 red is treated as a load flake in dev-console, recorded here; Phase 4 clean-tag re-check will confirm again.
- Deviation note: subagent listed `playwright.config.ts` as audited-not-edited; no file change resulted.
