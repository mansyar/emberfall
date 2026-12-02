# Phase 4 — Container — Verification

- **Track:** `20261202-m0-foundation`
- **Branch:** `feat/20261202-m0-foundation` (phase base `63b1c60`)
- **Code head:** `eb63faf` (`fix(docker): copy the build outputs from the build stage`)
- **Date:** 2026-12-02
- **Bun:** 1.4.5
- **Docker:** 28.3.0 installed and running on the host
- **Result:** **verified** — the primary built the image, ran the container smoke, and
  confirmed the non-root runtime. The sandbox denies `docker` for phase subagents, so
  the primary ran the container commands.

## Goal

`docker build` produces an image that runs and serves the client, WebSocket, and
`/health` on port 3000.

## Commits

| Task | Commit | Message |
|---|---|---|
| P4.T1 | `6f19259` | `feat(server): serve the built client and add the multi-stage image` |
| P4.T2 | `db808b8` | `chore(docker): keep the build context to sources and manifests` |
| P4.T3 | `c5fb584` | `test(docker): smoke the built image through health and client` |
| P4.T1 fix | `1e422ea` | `fix(server): treat an unreadable static path as missing` |
| P4.T2 fix | `eb63faf` | `fix(docker): copy the build outputs from the build stage` |

## Commands

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `bun run verify` | 0 | Typecheck 30 files, oxlint clean, 43 files formatted, 102 tests in 6 files, client + server build |
| 2 | `docker build -t emberfall:test .` | 0 | First run failed at the runtime stage; rebuilt after `eb63faf` (see below) |
| 3 | `bun run smoke:container` | 0 | `container-smoke: ok — /health 200 and the client served on host port 32768` |
| 4 | `docker image inspect emberfall:test --format '{{.Config.User}}'` | 0 | `user=bun` |
| 5 | `docker run --rm oven/bun:1.4.5 id bun` | 0 | `uid=1000(bun) gid=1000(bun) groups=1000(bun)` |
| 6 | `docker run --rm emberfall:test id` | 0 | `uid=1000(bun) gid=1000(bun) groups=1000(bun)` |
| 7 | `docker images emberfall:test --format '{{.Size}}'` | 0 | `size=233MB` |

Exact `bun run verify` tail at code head `1e422ea`:

```
✓ No type errors in 30 files across 1 project [262.24ms]
$ oxlint
$ bun fmt --no-script --check
All 43 files are formatted.
$ vitest run
 Test Files  6 passed (6)
      Tests  102 passed (102)
$ bun run build:client && bun run build:server
client/dist/assets/index-DXp-zmTV.js  305.36 kB │ gzip: 95.31 kB
server/dist/index.js 12.1 KB
```

Local `bun run build` outputs:

- `client/dist/index.html` plus hashed `assets/*` (Vite, 765 modules).
- `server/dist/index.js`, 12.1 KB, bundled by `bun build --target bun`; the only
  imports left are Bun built-ins `fs`, `path`, and `url`, so the runtime stage
  needs no `node_modules`.

## Primary verification

The phase subagent's sandbox denied `docker`, so the primary reviewed the Dockerfile and
ran the container checks directly.

- The first `docker build` failed at the runtime stage: `COPY server/dist` read the
  **build context**, where `.dockerignore` excludes `**/dist`, so `/server/dist` and
  `/client/dist` were not found. `eb63faf` changed both to
  `COPY --from=build /app/...`.
- Rebuild: exit 0, image `sha256:e459268f...`; the build stage produced the Vite client
  and the 12.1 KB bundled server.
- `bun run smoke:container`: exit 0, `container-smoke: ok — /health 200 and the client
  served on host port 32768`.
- `Config.User=bun`; `docker run --rm emberfall:test id` → `uid=1000(bun)`;
  `oven/bun:1.4.5` also has `uid=1000(bun)`; image size 233 MB.

## Static path tests

`tests/unit/static.test.ts` adds **9 pure cases** (no server boot):

- `resolveStaticPath`
  - nested `/assets/app-1a2b.js` resolves inside the client dir;
  - `/` resolves to the client dir;
  - `/../secret.txt` and `/assets/../../secret.txt` return `null`;
  - `/%2e%2e/secret.txt` returns `null`;
  - `C:/Windows/win.ini` returns `null`;
  - `/assets/app%00.js` returns `null`;
  - `/assets/%zz.js` returns `null`.
- `isImmutableAsset`
  - `/assets/index-9f86d0.js` is true;
  - `/index.html` is false.

## Dockerfile and context

- Multi-stage, both stages pinned to `oven/bun:1.4.5`.
- Build stage: copy root and workspace manifests, `bun install --frozen-lockfile`,
  then copy `client/ server/ shared/ content/` and `bun run build`.
- Runtime stage: `ENV NODE_ENV=production`, `ENV PORT=3000`, copy only
  `server/dist`, `client/dist`, and the root `package.json` from the build stage with
  `COPY --from=build --chown=bun:bun`, then `USER bun` (verified uid 1000 on the
  official image), `EXPOSE 3000`,
  `CMD ["bun", "server/dist/index.js"]`.
- `.dockerignore` excludes `.git`, `.github`, `.opencode`, `.conductor`,
  `conductor`, `docs`, `tests`, `node_modules`, `**/dist`, `playwright-report`,
  `test-results`, `data`, `.env*`, and Markdown. `bun.lock`, `bunfig.toml`, and
  every workspace `package.json` stay in the context.

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| FR-8 | Multi-stage Docker image builds client and server and serves both on 3000 | `Dockerfile` rebuilt after `eb63faf`; `smoke:container` served `/health` and the client from the image | pass |
| AC-5 | `/health` returns 200 from the running server and the container | Server half: `bun run verify` (health integration tests) and the existing `smoke`. Container half: `smoke:container` served `/health` 200 on host port 32768 | pass |
| AC-6 | PR CI builds and runs the container | Phase 5 work; not in this phase | Phase 5 |

## Deviations

| File | Reason |
|---|---|
| `server/src/static.ts` | Allowed by the brief: path resolver with traversal guards and immutable-asset detection. |
| `server/src/server.ts` | Allowed by the brief: `clientDir` option, GET/HEAD static handling, `/` → `index.html`, cache headers, plain-text root fallback when the build is absent, 405 for other methods. |
| `tests/unit/static.test.ts` | Allowed by the brief: 9 resolver cases. |
| `tests/integration/rooms.test.ts` | **Required extra**: the Phase 2 test asserted the plain-text root, which now serves the built client when `client/dist` exists. The assertion was narrowed to `status 200` and a body containing `Emberfall`, which holds with or without a build. |
| `package.json` | Allowed by the brief: only `"smoke:container"` was added. |
| `server/src/static.ts` module dir | `import.meta.dir` is Bun-only; Vitest runs under Node, so the constant falls back to `dirname(fileURLToPath(import.meta.url))`. The production value is unchanged: `client/dist` from both `server/src` and the bundled `server/dist/index.js`. |
| `server/src/server.ts` `isFile` helper | The file-existence probe stays local to the server so `static.ts` stays pure and unit-testable; `statSync` failures (ENOTDIR) map to 404. |

No changes to `client/`, `shared/`, the protocol, rooms, or CI. No GHCR, Coolify,
or Playwright work.

## Notes

- `bun run verify` passes on Bun 1.4.5: 30 typechecked files, 102 tests, 43
  formatted files, and both builds.
- `scripts/container-smoke.ts` fails clearly when `emberfall:test` is absent,
  runs it detached with `--publish 0:3000 --rm`, reads the host port from
  `docker port`, polls `/health` for 20 s, requires the client page at `/`, removes
  the container in `finally` and on failure (after printing `docker logs`), and
  prints the host port on success.
- A follow-up fix (`1e422ea`) moved the file-existence probe into `server.ts`
  and maps an unreadable path segment (ENOTDIR) to 404 instead of a 500.
- AC-6 (PR CI) is Phase 5; this phase only proves the image locally.
