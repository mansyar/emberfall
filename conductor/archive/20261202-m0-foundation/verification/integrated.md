# Integrated Verification — 20261202-m0-foundation

**Branch:** feat/20261202-m0-foundation
**Head:** 5011757 (post review-fix; refreshed after Phase R1)
**Date:** 2026-12-02
**Strategy:** static, unit, integration, smoke, container, and browser E2E, plus the PR
CI run.

## Results

| Layer | Command | Result |
| --- | --- | --- |
| Static | `bun run check`, `bun run lint`, `bun run fmt -- --check` | 33 files, 0 errors; oxlint clean; 50 files formatted |
| Unit | `bun run test` | 105 tests in 6 files, pass |
| Coverage | `bun run test:coverage` | 96.57% statements, 93.39% branches, 95.45% functions, 96.53% lines (gate 80%) |
| Integration | `bun run test:integration` | 45 real-socket tests, pass |
| Smoke | `bun run smoke` | `/health` 200 on port 59424, 0 rooms, 0 players |
| Container | `docker build -t emberfall:test .`, `bun run smoke:container` | image builds; `/health` 200 and client served on host port 32773 |
| E2E | `bun run test:e2e:smoke` | 1 two-context test, 8.5 s, pass |
| Build | `bun run build` | 765 client modules, 12.36 KB server bundle |
| CI (main) | run 46829442053 | pass: static 10 s, unit 12 s, docker 1 m 21 s incl. GHCR publish, deploy 2 s (webhook skipped: secrets absent) |

## Requirement trace

| Requirement | Evidence |
| --- | --- |
| FR-1 workspace and root scripts | root `package.json`, `bun run verify`, clean clone at `c7059b8` |
| FR-2 versioned binary codec | `tests/unit/protocol.test.ts` |
| FR-3 room code and 4-player cap | `tests/integration/rooms.test.ts` |
| FR-4 create/join and roster | lobby, E2E two contexts, integration |
| FR-5 20 Hz state and snapshots | integration cadence test, server tick |
| FR-6 movement and interpolation | `tests/unit/client-movement.test.ts`, `client-interpolation.test.ts`, E2E |
| FR-7 `/health` | smoke, integration, container smoke |
| FR-8 Docker image and CI publish | Dockerfile, `smoke:container`, CI `docker` job, PR run 46824753078 |
| FR-9 main-only deploy | `.github/workflows/ci.yml` deploy job |
| FR-10 README | `README.md`, clean clone at `c7059b8` |

NFR-1 TypeScript strict: `bun check` 33 files. NFR-2 verify under 60 s: 3.3 s for tests,
build under 1 s. NFR-3 no database: no persistence code. NFR-4 versioned protocol:
`PROTOCOL_VERSION = 1` and codec tests. NFR-5 desktop 1280×720: fixed playfield and
integer scaling. NFR-6 coverage: 96.5% lines against the 80% gate.

## Acceptance criteria

AC-1 dev servers 200 (clean clone), AC-2 container E2E movement, AC-3 codec tests,
AC-4 `verify` 0, AC-5 `/health`, AC-6 PR docker job, AC-9 clean clone: all pass.
AC-7 is proven on `main` run 46829442053: `docker` 1 m 21 s including the `sha-<short>`
and `latest` GHCR publish. AC-8's skip path is proven: the `deploy` job runs, but its step
exits 0 with `Coolify secrets are not configured; skipping deploy.` because no repository
secrets exist. AC-8's call path (`curl` to the webhook) has not been exercised and only
runs once `COOLIFY_WEBHOOK` and `COOLIFY_TOKEN` are configured. The PR run proved PRs
publish and deploy nothing.

## Notes

- The E2E runs against the built image, not the Vite dev server.
- `.conductor/` is intentionally untracked.
- CI run 46824753078 (pre-fix): `static` 16 s, `unit` 15 s, `docker` 1 m 17 s, `deploy` skipped.
- CI run 46828039719 (post-fix): `static` 9 s, `unit` 9 s, `docker` 43 s, `deploy` skipped.
