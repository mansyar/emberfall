# Phase 5 — E2E and CI/CD — Verification

- **Track:** `20261202-m0-foundation`
- **Branch:** `feat/20261202-m0-foundation` (phase base `da3c269`)
- **Code head:** `ba17fca` (`test(ci): add the container two-client E2E and the CI pipeline`)
- **Date:** 2026-12-02
- **Bun:** 1.4.5
- **Docker:** 28.3.0
- **Result:** **verified locally** — the two-client Playwright smoke passes against the built
  image, coverage is 96.86% on the gated modules, and the CI workflow parses. The GitHub
  Actions run is proven on the first push (recorded in the integrated verification).

## Goal

The 2-client Playwright smoke passes against the container; PR CI builds and runs it;
`main` pushes GHCR tags and triggers Coolify only when secrets exist.

## Commits

| Task | Commit | Message |
|---|---|---|
| P5.T1–P5.T2 | `ba17fca` | `test(ci): add the container two-client E2E and the CI pipeline` |
| P5.T3–P5.T5 | `ba17fca` | Same commit: coverage gate, workflow, `.env.example` |
| Evidence | phase-5 commit | This file |

## Commands

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `bun run verify` | 0 | 33 files typechecked, oxlint clean, 49 files formatted, 102 tests, client + 12.1 KB server build |
| 2 | `bun run test:coverage` | 0 | 96.86% lines, 96.89% statements, 94.11% branches, 95.45% functions |
| 3 | `docker build -t emberfall:test .` | 0 | Rebuilt after the dependency change; runtime stage copies via `--from=build` |
| 4 | `bun run test:e2e:smoke` | 0 | `1 passed (8.5s)` against the container |
| 5 | `bun run check` / `bun run lint` / `bun run fmt -- --check` | 0 | The exact CI static commands |
| 6 | `python -c "import yaml; yaml.safe_load(...)"` | 0 | `yaml ok` |

## Container E2E

`tests/e2e/run-smoke.ts` starts `emberfall:test` on an ephemeral host port, waits for
`/health`, runs Playwright, and removes the container. When `E2E_BASE_URL` is set it
skips Docker and tests that server, which is how CI uses the container it already
started.

`tests/e2e/smoke.spec.ts` opens two isolated contexts, creates room `Aria`, joins with
`Bram`, asserts both rosters and the same code, then moves `Aria` right and compares
`Bram`'s canvas before and after. The playfield is static apart from avatars, so a
changed frame proves the movement reached the other view. Uncaught page errors fail the
test.

Local run: `ok 1 ... two players share a room and see each other move (7.2s)`.

## Coverage gate

`vitest.config.ts` enables the v8 provider with an 80% threshold on every metric for
`shared/src/**`, `server/src/rooms.ts`, and `server/src/static.ts`. Measured:
96.86% lines / 96.89% statements across 102 tests.

`server/src/server.ts` and `index.ts` are excluded from the in-process percentage
because they are the Bun-only HTTP/WebSocket shell: the integration suite spawns them as
a real process, and the container E2E exercises them end to end.

## CI pipeline (`.github/workflows/ci.yml`)

| Job | Runs | Proves |
|---|---|---|
| `static` | install → `check` → `lint` → `fmt --check` | typecheck, lint, format |
| `unit` | install → `test:coverage` | tests and the 80% gate |
| `docker` | build → run → `/health` → optional E2E → GHCR on `main` | AC-6; AC-7 on `main` |
| `deploy` | `main` only, after all jobs | AC-8 webhook guard |

Details:

- `static` and `unit` are parallel; `concurrency` cancels superseded runs; Bun and
  Playwright caches are restored by lockfile/version.
- `docker` builds the image on every PR and `main` run. It starts the container on
  `:3000`, polls `/health` for 30 s, and stops it in `always()`.
- Wire changes are detected from `shared/`, `client/src/net/`, or
  `server/src/{rooms,server}.ts`; only then does the job install Playwright browsers and
  run `bun run test:e2e:smoke` against the running container. Other PRs stay fast.
- Only a `push` to `main` logs in to GHCR and pushes
  `ghcr.io/mansyar/emberfall:sha-<7>` and `:latest`; PRs never push.
- `deploy` runs only on `main`, needs all three jobs, and skips with a log line when
  `COOLIFY_WEBHOOK` or `COOLIFY_TOKEN` is empty; otherwise it POSTs the webhook with a
  bearer token.
- `.env.example` documents `PORT`, both Coolify secrets, and `E2E_BASE_URL`.

## PR CI

Draft PR #1: <https://github.com/mansyar/emberfall/pull/1>.
Run 46824753078: `static` 16 s, `unit` 15 s (102 tests and coverage), `docker` 1 m 17 s
(image build, `/health`, two-client E2E), `deploy` skipped on the PR. The PR published no
image and triggered no deploy.

## Acceptance criteria

| ID | Status | Evidence |
|---|---|---|
| AC-2 | pass | Two contexts through the container see each other move; E2E `1 passed` |
| AC-6 | configured, run pending | `docker` job builds, runs, and probes `/health` on every PR |
| AC-7 | configured, run pending | GHCR push is gated to `push` on `main`; PR has no login |
| AC-8 | configured, run pending | `deploy` is `main`-only and exits 0 without secrets |

The GitHub-side proof (run URL and job conclusions) is recorded in
`verification/integrated.md` after the first PR run.

## Deviations

| File | Reason |
|---|---|
| `vitest.config.ts` | Coverage includes the pure modules only; the Bun server shell is covered by the spawned integration suite and the container E2E. |
| `tests/e2e/smoke.spec.ts` | Movement is asserted by a canvas screenshot diff, because the client exposes no test-only state and the production build is what ships. |
| `package.json` | Added `test:coverage` and pointed `test:e2e:smoke` at the container wrapper; `test:e2e` remains plain Playwright for an existing server. |
| `@types/bun` | Bumped 1.4.4 → 1.4.5 to match the runtime pin. |

No application behavior, protocol, or gameplay code changed. No GHCR or Coolify secrets
exist in the repo.
