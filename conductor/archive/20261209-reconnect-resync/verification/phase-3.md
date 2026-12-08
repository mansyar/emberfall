# Phase 3 verification — Client reconnect UX

- **Track:** 20261209-reconnect-resync
- **Phase:** 3 (client reconnect UX)
- **Branch:** `t3/complete-reconnect-resync`
- **Phase base:** `6f8bbe4a1ef584df9c2e314861457829c4766f8f`
- **Checkpoint commit:** `c9fb0f3dd47411c4d352f24688fcbff12f919c07` — `feat(client): add reconnect token lifecycle and away UX`

## Commands and results

| Command | Exit code | Result |
| --- | --- | --- |
| `bun check -b && bun lint && bun fmt --check && bun run build` | 0 | Typecheck: no errors in 253 files; oxlint clean; 279 files formatted; Vite client build and Bun server bundle both succeeded. |
| `bun run test` | 0 | 112 test files, 1528 tests passed (includes the new `tests/unit/client-reconnect.test.ts`). |
| `bun run test:e2e:smoke` | 1 | Full containerized smoke run; see "E2E result" below. Not claimed as a pass. |

**Formatting retry:** the first run of the verification command exited 1 because
`client/src/net/reconnect-token.ts` needed formatting. Ran
`bun fmt client/src/net/reconnect-token.ts` (1 file formatted), then re-ran the
exact verification command above, which passed with exit 0. No lockfiles or
generated files were modified to make a check pass.

## Criterion mapping

| Criterion | Implementation | Test / verification |
| --- | --- | --- |
| FR-6, AC-8 — store token on issue | `client/src/net/reconnect-token.ts` (`storeReconnectToken`, sessionStorage key `emberfall.reconnect.v1`); `app.ts` `handleWelcome` stores `message.token`. No `localStorage`, no logging. | `tests/unit/client-reconnect.test.ts` storage round-trip / empty / blocked-storage cases; full unit suite green. |
| FR-6, AC-8 — clear on run end / forfeit / new run | `app.ts`: `requestJoin` clears before a fresh join, `applyPhase` clears on victory/defeat, `handleRunRestarted` clears, `finishReconnectToLobby` clears on rejection/expiry, `dispose` stops reconnect. | `tests/unit/client-reconnect.test.ts`; `tests/e2e/restart.spec.ts` 3/3 passed in the smoke run (covers restart / Back-to-lobby / roster shrink). |
| FR-6, AC-8 — auto-retry, text countdown, manual fallback | `client/src/ui/reconnect.ts` (`formatReconnectCountdown`, `RECONNECT_WINDOW_MS`); `app.ts` `startReconnect`/`reconnectTick`/`updateReconnectText` render `Reconnecting… (Ns) Retrying automatically.` in `#disconnect`, retry every 1 s via `connection.connect()`, and relabel `#reload-button` to `Rejoin now` for manual retry. `connection.ts` `sendJoin(displayName, roomCode, token?)` carries the token on rejoin. Countdown is display-only; the server decides acceptance/expiry. | `tests/unit/client-reconnect.test.ts` countdown formatting; build/lint/typecheck green. |
| FR-6, AC-8 — expiry / rejection → lobby | `app.ts` `handleError` routes `invalid_token` / `expired_token` (and a missing token with no last join) through `finishReconnectToLobby`: stop timer, clear token, close socket, show lobby with an error message. | Unit suite green; no stale-token carry-over path remains in `app.ts`. |
| FR-7, NFR-4, AC-9 — away marker | `client/src/ui/hud.ts`: pure `withAwaySeats(roster, known, authoritative)` merges remembered seats missing from snapshots and renders a literal `[Away]` text badge with class `hud-roster-item--away` (and `title`), so the signal is text/shape, not colour alone. `app.ts` passes `authoritative = true` on welcome, resetting known seats. | `tests/unit/client-reconnect.test.ts` merge / authoritative / no-duplicate cases; smoke `restart.spec.ts` asserts `.hud-roster-name` text/counts and passed 3/3. |
| FR-9 / FR-10 — no wire or gameplay changes | `shared/src/*`, server, HTML, CSS, boss/arena/card code untouched; only `JoinMessage.token` from Phase 2 is consumed. | `bun run build` green; git diff limited to the six files in the checkpoint commit. |

## E2E result (honest)

`bun run test:e2e:smoke` exited 1. Observed per-spec results before the harness
tore down:

- `tests/e2e/audio.spec.ts` — 1 passed (lobby volume/mute), 1 failed
  (`live match audio telemetry…`, 120 s test timeout while closing the browser
  context).
- `tests/e2e/boss.spec.ts` — 1 failed (night-five Warden, 240 s timeout;
  `hitResults` predicate never became true).
- `tests/e2e/dev-console.spec.ts` — 1 failed (`night 4` rejected with
  `invalid_phase: The run has ended`, i.e. run ended early under load).
- `tests/e2e/restart.spec.ts` — **3/3 passed** (restart in place, Back-to-lobby
  and roster shrink, camera follow) — this is the spec exercising the roster /
  lobby paths changed in this phase.
- `tests/e2e/art.spec.ts` and `tests/e2e/revive.spec.ts` — output was captured
  only up to `Running 2 tests`; no pass/fail line was observed before the
  process exited. Not claimed as passed.

The three failures are timing/resource flakes in specs untouched by Phase 3
(no reconnect/disconnect scenario in any of them), consistent with the flakes
recorded in `phase-1.md` / `phase-2.md` under concurrent load. No isolated
rerun was performed: the harness creates and destroys its own container in a
single invocation, and no permitted project command runs one spec in isolation
against a still-running server. Phase 4 will rerun the full e2e suite and can
confirm the flakes.

## Deviations (smallest changes needed)

- `client/src/app.ts` — outside the brief's `Touches` globs. It is the only
  composition root: reconnect state, countdown timer, retry wiring, token
  lifecycle calls and lobby fallback all have to be wired where `onOpen`,
  `onWelcome`, `handleError`, `handleClose` and `showLobbyScreen` already live.
  Adding a separate module would have required duplicating that state.
- `tests/unit/client-reconnect.test.ts` — outside `tests/e2e/*`. The pure
  helpers (`reconnect-token.ts`, `ui/reconnect.ts`, `withAwaySeats`) are not
  reachable from a browser e2e spec; `vitest` is the project's existing harness
  for client-side pure functions (cf. `tests/unit/client-revive-ui.test.ts`),
  and it runs in the required `bun run test` bar.

No Conductor state, `shared/src/*`, server, HTML, CSS or lockfile was edited.

## Signoff

- Completed-by: conductor-phase (ses ses_da8607a3affesmTxStu072rzwf, model opencode/muse-ember-1.1-free)
- Reviewed-by: conductor (ses ses_856c26ec8ffeL0ehjzvbVMMaI6)

## Primary re-verification (conductor)

- `phase_guard.py --phase 3`: `ok: true`, `can_squash: true`, no
  state/secret violations. Outside-Touches files accepted with rationale:
  `client/src/app.ts` is the sole composition root for connection/welcome/
  error/lobby wiring; `tests/unit/client-reconnect.test.ts` uses the
  project's existing vitest harness for pure client helpers.
- Primary rerun of `bun check -b && bun lint && bun fmt --check && bun run build`:
  exit 0 (253 files typechecked, lint clean, 279 files formatted, client +
  server builds succeeded).
- The `test:e2e:smoke` failures recorded above are in untouched specs and
  remain to be adjudicated by the Phase 4 integrated verification rerun.
