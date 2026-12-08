# Integrated Verification

- **Track:** 20261208-core-seams — Refactor: server seams, shared constants, thin client entry
- **Date:** 2026-12-08
- **Branch:** `refactor/20261208-core-seams`
- **Base:** `0c333e7` (`main`)
- **Head:** `4f1e219` (review fixes land in `0f4edb5`, evidence in `verification/phase-R1.md`)
- **Result:** verified

## Commit range

| Commit | Subject |
| --- | --- |
| `4996384` | `chore(conductor): initialize track '20261208-core-seams'` |
| `a66a3ba` | `chore(conductor): link roadmap item RM-24 to track 20261208-core-seams` |
| `b386a47` | `chore(conductor): Mark track ... as in progress` |
| `fd885fb` | `refactor(shared): declare contract constants and math helpers once` |
| `673ce16` | `conductor(plan): Mark phase 'Shared contract constants and math' as complete` |
| `046802f` | `refactor(server): funnel room broadcasts through one seam` |
| `07fa47f` | `conductor(plan): Mark phase 'Server broadcast seam' as complete` |
| `b4c8feb` | `refactor(server): extract session context and message handlers` |
| `855b269` | `conductor(plan): Mark phase 'Server handler extraction' as complete` |
| `8c92ef1` | `refactor(client): move the app wiring into an importable factory` |
| `4f1e219` | `conductor(plan): Mark phase 'Client composition root' as complete` |

## Freshness

`git diff --name-only 8c92ef1..HEAD -- . ":!conductor"` is empty, so the code tree
verified at the Phase 4 checkpoint is the tree under review. Layer results proven at
`8c92ef1` are therefore reused rather than re-run; the one configured layer Phase 4's
command did not include (integration) plus the coverage gate were re-run against the
current tree.

## Layers

| Layer | Command | Source | Exit | Result |
| --- | --- | --- | --- | --- |
| Types | `bun check -b` | reused (`8c92ef1`) | 0 | 225 files, no type errors |
| Lint | `bun lint` | reused (`8c92ef1`) | 0 | oxlint clean |
| Format | `bun fmt --check` | reused (`8c92ef1`) | 0 | 251 files formatted |
| Build | `bun run build` | reused (`8c92ef1`) | 0 | Vite client + Bun bundle; only the pre-existing Pixi `INEFFECTIVE_DYNAMIC_IMPORT` warning |
| Unit | `bun run test` | reused (`8c92ef1`) | 0 | 95 files / 1504 tests |
| Integration | `bun run test:integration` | fresh | 0 | 15 files / 133 tests |
| Coverage | `bun run test:coverage` | fresh | 0 | 89.32% statements / 81.75% branches / 90.86% functions / 89.27% lines (gate 80%) |
| Smoke | `bun run smoke` | reused (`8c92ef1`) | 0 | `/health` 200 on an ephemeral port |
| E2E | `bun run test:e2e:smoke` | reused (`8c92ef1`), re-run after review fixes | 0 | 14 tests: art 2, audio 2, boss 1, dev-console 1, restart 3, revive 2, smoke 1, stoke 2 |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-1 | Constants imported from shared and each former site assert identity; no stray numeric redeclaration | `tests/unit/shared-contract.test.ts` (15 tests, incl. source scan of the five former sites) | Met |
| AC-2 | `clamp`/`lerp` tested in range, below min, above max, inverted range | `tests/unit/shared-contract.test.ts`; inverted range documented and returns `min` | Met |
| AC-3 | `server.ts` ≤400 lines with no broadcast loop; helper tested with open, closed and throwing sockets | `server/src/server.ts` is 281 lines; `tests/unit/server-broadcast.test.ts` (8 tests, 100% module coverage) | Met |
| AC-4 | `main.ts` ≤120 lines; factory imports under node without a DOM; fake connection drives join → welcome → snapshot | `client/src/main.ts` is 17 lines; `tests/unit/client-app.test.ts` (4 tests) | Met |
| AC-5 | Full existing suite passes with expected text intact (revised NFR-1); types, lint and build clean | layers above; 1504 unit + 133 integration + 14 E2E tests green | Met |

## Wire and behaviour preservation

- No change to `shared/src/codec.ts`, `shared/src/protocol.ts`, or any message shape.
  `tests/unit/protocol.test.ts` and the integration suite pass unchanged.
- `shared/src/geometry.ts` imports `clamp` from `./math`; its private copy was deleted and
  no export was added there. The dash constants and `Vec2`/`Rect` are untouched, and no
  barrel export collides.
- Server maps have one owner (`createSessionContext`); the room lifecycle (join, leave,
  disconnect, idle sweep, restart) is unchanged and covered by
  `tests/integration/restart-leave.test.ts` and `tests/integration/rooms.test.ts`.
- Client DOM ids, CSS classes, UI strings, and timer intervals are unchanged; the E2E
  suite drives the real page and passes.

## Deviations accepted

| File | Phase | Why accepted |
| --- | --- | --- |
| `vitest.config.ts` | 2, 3 | NFR-2 requires new server modules in the coverage allowlist; +3 lines total |
| `tests/unit/client-ui-art.test.ts` | 4 | Source-text assertion retargeted from `main.ts` to `app.ts`; the checked snippets are unchanged |
| `tests/unit/review-round1.test.ts` | 4 | Same retarget for three guarded snippets; assertions unchanged |

## Doc sync assessment

No product, design, or guideline doc describes the internal module layout, so this track
needs no product-doc change. One pre-existing inaccuracy remains outside this track:
`README.md:251-252` says the CI E2E job runs only when `server/src/{rooms,server}.ts`
change, while `.github/workflows/ci.yml:76` actually triggers on any `shared/`, `client/`
or `server/` change. The workflow is the safer of the two, so nothing is broken; the
README sentence is simply narrower than reality. Noted, not changed (outside track scope).
