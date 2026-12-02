# Phase 1 — Workspace and Protocol Codec

| Field | Value |
| --- | --- |
| Track | 20261202-m0-foundation — M0 Foundation: Rooms, Sync, and Deploy |
| Phase | 1 — Workspace and Protocol Codec |
| Date | 2026-12-02 |
| Branch | `feat/20261202-m0-foundation` |
| Phase base | `a43fee7` |
| Head at verification | `523aae4` (evidence commit follows) |
| Bun | 1.4.5 (`bun install v1.4.5 (a7733435c)`) |
| Result | **verified** |

## Summary

The four-package Bun workspace, the minimal Vite client and Bun server, the versioned
binary codec, and its unit tests are implemented and committed. `bun run verify` exits 0:
typecheck, lint, format check, 26 unit tests, and both production builds pass. `bun run dev`
was exercised by the primary and served the client on 5173 and the server on 3000.

Bun 1.4.5 still has no built-in linter despite `conductor/tech-stack.md` claiming one.
The primary added `oxlint@1.96.0` as a devDependency and pointed the root `lint` script at
it, which is the only tooling substitution in this phase.

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| setup | `bun install` | 0 | 112 packages across 50 installs, no changes; Bun 1.4.5 |
| static | `bun check -b` | 0 | No type errors in 9 files across 1 project |
| static | `bun lint` | 0 | `oxlint` reports no findings |
| static | `bun fmt --check` | 0 | All 18 files are formatted |
| unit | `bun run test` | 0 | 1 file, 26 tests passed |
| build | `bun run build` | 0 | Vite client bundle (`client/dist`) + `bun build` server bundle (`server/dist`) |
| verify | `bun run verify` | 0 | Full chain green; output below |
| dev | `bun run dev` | 0 | Run by the primary: client 5173 HTTP 200, body contains "Emberfall"; server 3000 HTTP 200, body "Emberfall server is running."; process tree stopped |
| e2e | `bun run test:e2e` | not run | Playwright is installed in Phase 5; E2E is excluded from `verify` by design |

Exact `verify` output:

```text
$ bun check -b && bun lint && bun fmt --check && bun run test && bun run build
$ bun check -b --no-script -b
✓ No type errors in 9 files across 1 project [69.72ms]
$ oxlint
$ bun fmt --no-script --check
All 18 files are formatted.
$ vitest run

 RUN  v5.1.2 D:/Projects/emberfall


 Test Files  1 passed (1)
      Tests  26 passed (26)
   Start at  16:18:05
   Duration  374ms (import 42%, tests 24%, transform 23%, worker 11%)

$ bun run build:client && bun run build:server
$ vite build --config client/vite.config.ts
vite v8.4.1 building client environment for production...
✓ 4 modules transformed.
rendering chunks...
computing gzip size...
client/dist/index.html                0.32 kB │ gzip: 0.23 kB
client/dist/assets/index-BSv95lFF.js  0.85 kB │ gzip: 0.48 kB

✓ built in 67ms
$ bun build server/src/index.ts --outdir server/dist --target bun --minify
Bundled 1 module in 13ms

  index.js  343 bytes  (entry point)
```

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-1 | `bun install && bun run dev` starts client on 5173 and server on 3000 | `bun install` clean; primary ran `bun run dev` and observed client 5173 HTTP 200 with "Emberfall" in the body and server 3000 HTTP 200 with body "Emberfall server is running."; the process tree was stopped | verified |
| AC-3 | Codec round-trips every M0 message and rejects malformed input | `tests/unit/protocol.test.ts`: 7 round-trip cases, short/oversized/trailing/UTF-8/count/string-limit rejections, unknown tag, version mismatch, and a "never throws" case — 26 passing | verified |
| AC-4 | `bun run verify` exits 0 | `bun run verify` exit 0; full chain recorded above | verified |

## Evidence paths

- `package.json` — workspaces; root scripts `dev`, `build`, `check`, `lint` (`oxlint`), `fmt`, `test`, `test:e2e`, `test:e2e:smoke`, `verify`; `oxlint` devDependency
- `bunfig.toml` — `[fmt]` print width 100, single quotes
- `tsconfig.base.json`, `tsconfig.json` — strict config; `bun check -b` from the root
- `.prettierignore` — keeps pre-existing Conductor/docs prose out of `bun fmt --check`
- `shared/src/protocol.ts`, `shared/src/codec.ts`, `shared/src/index.ts`
- `tests/unit/protocol.test.ts`
- `client/index.html`, `client/src/main.ts`, `client/vite.config.ts`
- `server/src/index.ts`
- `content/src/index.ts`
- `scripts/dev.ts`
- `bun.lock`

## Deviations

| File | Reason |
| --- | --- |
| `package.json` (`lint`) | Bun 1.4.5 has no built-in linter, so the primary approved `oxlint@1.96.0` and `"lint": "oxlint"` replaces the impossible `bun lint`. |
| `tsconfig.json` | `bun check -b` requires a root project file; `Touches` listed only `tsconfig.base.json`. |
| `.prettierignore` | `bun fmt --check` flags eight pre-existing files under `conductor/`, `docs/`, and `.opencode/`. Those are owned by the primary and off-limits, so they are excluded from the format gate instead of reformatted. Source, tests, and config are still checked. |
| `package.json` (`check`, `fmt`) | Script bodies use `bun check -b --no-script` and `bun fmt --no-script`. Bun resolves a package script before a same-named built-in, so the literal `bun check -b` / `bun fmt` scripts re-enter themselves. `--no-script` keeps the single hop and runs the real checker/formatter. |
| `package.json` (root devDependencies) | `@emberfall/shared` is listed so Bun links the workspace package into `node_modules`; without a dependency edge Vitest could not resolve it. |
| `bun.lock` | Generated by `bun install`; committed so installs are reproducible. |
| `scripts/dev.ts` | Outside `Touches`; explicitly allowed by the brief. |

## Notes

- `bun run verify` is well under the 60 s budget; the whole chain completes in a few seconds.
- Test-first ordering: the codec tests landed in `a7bf7fb` before the implementation in
  `2ceba8a`, so that one intermediate commit is red by design.
- Coverage (NFR-6, 80% on new `shared/`/`server/` code) is not part of this phase's `verify`.
  `test:coverage` and the v8 provider still need to be added before the CI unit job can gate it;
  no gate was lowered.
- `client/dist/` and `server/dist/` are build output and gitignored.

## Primary verification

Verified independently by the primary agent on 2026-12-02 at head `f30c024`.

| Check | Command | Result |
| --- | --- | --- |
| Clean tree | `git status --porcelain` (ignoring `.conductor/`) | clean |
| Typecheck | `bun check -b` | 9 files, 0 errors |
| Lint | `bun lint` (oxlint 1.96.0) | clean |
| Format | `bun fmt --check` | 18 files formatted |
| Unit | `bun run test` | 26 passed |
| Build | `bun run build` | client + server bundled |
| Full gate | `bun run verify` | exit 0 |
| Dev servers (AC-1) | `bun run dev` | client 5173 → 200, contains "Emberfall"; server 3000 → 200, "Emberfall server is running." |

Diff `a43fee7..HEAD` matched the phase `Touches` plus the recorded deviations
(`.prettierignore`, `package.json`, `bun.lock`, `tsconfig.json`, `scripts/dev.ts`).
AC-1, AC-3, and AC-4 are satisfied.
