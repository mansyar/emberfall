# Phase 4 — Client composition root

- Track: `20261208-core-seams` (Refactor: server seams, shared constants, thin client entry)
- Phase: 4 — Client composition root
- Date: 2026-12-08
- Branch: `refactor/20261208-core-seams`
- Base commit: `855b269`
- Head commit: `8c92ef1` (phase checkpoint; squashed from `3233c78`, `d8762b2`, `8c79d23`)
- Result: verified

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| Static types | `bun check -b` | 0 | No type errors in 225 files |
| Lint | `bun lint` | 0 | oxlint clean |
| Format | `bun fmt --check` | 0 | All 251 files formatted |
| Build | `bun run build` | 0 | Vite client build + Bun server bundle succeeded |
| Unit | `bun run test` | 0 | 95 files, 1504 tests passed (includes 4 new `client-app` tests) |
| Focused unit | `bun run test tests/unit/client-app.test.ts` | 0 | 1 file, 4 tests passed |
| Smoke | `bun run smoke` | 0 | `/health` 200 on an ephemeral port |
| E2E smoke | `bun run test:e2e:smoke` | 0 | 13 Playwright specs passed (art, audio, boss, dev console, restart, revive, smoke, stoke) |
| Full verification | `bun check -b && bun lint && bun fmt --check && bun run build && bun run test && bun run smoke && bun run test:e2e:smoke` | 0 | All stages passed in sequence |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-5 | `main.ts` is a bootstrap; app wiring is an import-safe factory | `client/src/main.ts` is 17 lines and only resolves `document.querySelector`, calls `createApp`, re-exports `audio`, and installs `pagehide` teardown. `client/src/app.ts` has no module-scope DOM access, socket, or timer; `createApp` accepts lookup, host, connection/game/audio/view factories, and debug injection. | verified |
| AC-4 | `main.ts` at or below 120 lines | Final line count of `client/src/main.ts`: **17**. | verified |
| AC-4 | App factory imports in a node test with no DOM | `tests/unit/client-app.test.ts` first test imports `createApp` and asserts the factory is callable; the whole suite runs in the node-only vitest environment (no jsdom). A `typeof HTMLElement !== 'undefined'` guard keeps the welcome-path blur safe in node. | verified |
| AC-4 | Fake connection drives join, welcome, and a snapshot | `tests/unit/client-app.test.ts`: `join` → `connect` → `onOpen` → `sendJoin`, `onWelcome` → `gameFactory` with `p1` and 2 timers at the existing intervals, then `onSnapshot` for victory and dawn phases routing to the right overlays. All 4 tests pass. | verified |
| Contract | Timers and lifecycle triggers preserved | 20 Hz state send and ping start on welcome; `stop()`/`handleClose`/`dispose()` clear both timers; `start()` after `stop()` re-arms them. E2E smoke covers reconnect, restart, dev console, and end-screen paths unchanged. | verified |

## Evidence paths

- `client/src/app.ts` — composition root (`createApp`, `AppOptions`, `AppHandle`)
- `client/src/main.ts` — thin browser bootstrap (17 lines)
- `tests/unit/client-app.test.ts` — node-only wiring tests with fake connection, host, elements, views, audio, and game
- `tests/unit/client-ui-art.test.ts`, `tests/unit/review-round1.test.ts` — source-coupled assertions retargeted from `main.ts` to `app.ts`
- Commits (pre-squash): `3233c78` (refactor + retargeted regressions), `d8762b2` (new wiring test), `8c79d23` (evidence)

## Deviations

- `tests/unit/client-ui-art.test.ts`, `tests/unit/review-round1.test.ts` (outside Touches): four source-text regression assertions read `client/src/main.ts`, but the behavior they guard moved into `client/src/app.ts`. Retargeted the file paths only; no assertion or product behavior changed. Required for `bun run test` to pass.

## Notes

- `export const audio` remains in `main.ts`; it is now the narrow `AudioView` surface (`Pick<AudioEngine, ...>`) rather than the full `AudioEngine`. No in-repo module imports it. If the settings track needs the full engine type, it should import from `app.ts` or widen `AppHandle.audio`.
- `app.start()` in the bootstrap is intentionally inert until welcome; `handleWelcome` calls `start()` to preserve the original timer trigger.
- `dispose()` on `pagehide` replaces the old inline teardown and also closes the connection and audio engine.
- No new runtime dependency; no UI strings, DOM ids, CSS classes, or element order changed.

## Primary verification

Re-run by the primary agent on the pre-squash phase head `8c79d23` (now `8c92ef1`) (working tree clean; the
only out-of-`Touches` files are the two reported test-source retargets).

| Layer | Command | Exit | Result |
| --- | --- | --- | --- |
| Types | `bun check -b` | 0 | No type errors in 225 files |
| Lint | `bun lint` | 0 | oxlint clean |
| Format | `bun fmt --check` | 0 | All 251 files formatted |
| Build | `bun run build` | 0 | Vite client + Bun server bundle OK |
| Unit | `bun run test` | 0 | 95 files / 1504 tests |
| Smoke | `bun run smoke` | 0 | `/health` 200 on an ephemeral port |
| E2E | `bun run test:e2e:smoke` | 0 | 13 tests, all suites green |

Guard review:

- Tree clean; `can_squash: true`; no state or secret violations.
- `client/src/main.ts` is 17 lines (target <120) and only resolves DOM, calls
  `createApp`, re-exports `audio`, starts, and installs `pagehide` teardown.
- `client/src/app.ts` (1049 lines) adds no module-scope DOM, socket, or timer access; the
  node-only unit environment imports it and drives join, welcome, and a snapshot with a
  fake connection, which is AC-4's requirement.
- Both out-of-`Touches` deviations are source-text assertion retargets from
  `client/src/main.ts` to `client/src/app.ts` (8 and 6 lines). The asserted snippets are
  unchanged, so no behaviour guard was weakened.
