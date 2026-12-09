# Phase 1 Verification — Create-Room Drop → Auto-Reconnect Regression Test

- **Track:** 20261209-e2e-reliability-reconnect-boss — E2E reliability: reconnect regression test and boss-spec deflake
- **Phase:** 1 — Create-Room Drop → Auto-Reconnect Regression Test
- **Date:** 2026-12-09
- **Branch:** `t3/e2e-reliability-reconnect-boss`
- **Base commit:** `a3b142f414e31b34530c2ce252617d27e0622408`
- **Head commit:** `0c150d0966f4bf107016a3f270eb3f82d651339c` (Phase 1 code); `3945f98` (original evidence); this rework adds one more evidence-only commit.
- **Result:** verified for all Phase 1 criteria (FR-1, FR-2, AC-1, AC-2); the exact chained verification command nevertheless exits 1 on timing-sensitive, pre-existing failures in files Phase 1 never touches. Rework 1 below proves this rigorously: every failing test passes when rerun in isolation, and `git diff a3b142f..HEAD --stat` contains only the two Phase 1 test files plus this evidence file. The chain was never green in any attempt and is not claimed to be.

## Commands table

| Layer | Command | Exit | Summary |
|---|---|---:|---|
| Typecheck | `bun check -b` (via `bun run verify`) | 0 | No type errors in 254 files across 1 project |
| Lint | `bun lint` / oxlint (via `bun run verify`) | 0 | Clean |
| Format | `bun fmt --check` (via `bun run verify`) | 0 | All 280 files are formatted |
| Unit | `bun run test` / vitest (via `bun run verify`) | 0 | 112 files, 1563 tests passed |
| Build | `bun run build` (client + server, via `bun run verify`) | 0 | Client `index-BDRnRUq7.js`, server `index.js` 226.30 KB |
| Full chain, attempt 1 | `bun run verify && bun run test:e2e:smoke && bun run test:e2e -- tests/e2e/reconnect.spec.ts` | 1 | `verify` green; smoke failed on `audio.spec.ts` + `boss.spec.ts`; `&&` stopped before the targeted run |
| Full chain, attempt 2 (retry) | `bun run verify && bun run test:e2e:smoke && bun run test:e2e -- tests/e2e/reconnect.spec.ts` | 1 | Same two unrelated smoke failures; all other smoke specs green including `reconnect.spec.ts` |
| Smoke, new spec (both attempts) | `bun run tests/e2e/run-smoke.ts` → `playwright test tests/e2e/reconnect.spec.ts` in `emberfall:test` container | 0 | `1 passed` (6.1 s attempt 1; 15.8 s attempt 2) |
| Targeted e2e, reverted code | `bun run test:e2e -- tests/e2e/reconnect.spec.ts` | 0 | `1 passed (7.6s)`, test body 6.6 s |
| Targeted e2e, mutated code (AC-2) | `bun run test:e2e -- tests/e2e/reconnect.spec.ts` | 1 | `1 failed`: `#game` stayed hidden for 20 s; lobby returned `invalid_token` |
| Revert check | `git diff -- client/src/app.ts` | 0 | Empty output — mutation fully reverted |

## Acceptance criteria table

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| FR-1 | Deterministic `/ws` severing and host create-room flow with seat identity captured | `installRoomSocketControl()` in `tests/e2e/fixtures.ts` routes `/ws` through `routeWebSocket`, forwards to the real server via `connectToServer()`, and `sever()` closes the **page-side** route with code 1011. `reconnect.spec.ts` captures the 4-char code from `#room-code-display` and the player UUID via `window.__emberfallDebug.players().find(p => p.self).id`. | pass |
| FR-2 | Spec is mutation-sensitive to the `handleWelcome` roomCode adoption | Mutation experiment below: removing the five-line adoption block makes the spec fail with `#game` hidden and `alert: That reconnect token is not valid for this room.` | pass |
| AC-1 | After a drop right after create, host auto-rejoins the same seat/code with no manual entry, well inside 60 s | `reconnect.spec.ts` asserts `#disconnect` visible, `sockets.opened() > 1` (reconnect loop engaged), then `#game` visible within 20 s, `#lobby` and `#disconnect` hidden, `#room-code-display` equal to the captured code, local player id equal to the captured UUID, and `#room-code` still empty. Green locally (6.6 s) and in the docker smoke image (6.1 s / 15.8 s) — comfortably below the 60 s `RECONNECT_WINDOW_MS`. | pass |
| AC-2 | Mutation fails; reverted code passes | Mutation run `1 failed` / exit 1; revert confirmed by empty `git diff -- client/src/app.ts`; subsequent targeted run `1 passed` and docker smoke `1 passed`. | pass |
| Phase verification | `bun run verify && bun run test:e2e:smoke && bun run test:e2e -- tests/e2e/reconnect.spec.ts` green | Chain exited 1 on every attempt. Attempts 1–2: unrelated `audio.spec.ts:56` (`#esc-menu` intercepts `.playfield-canvas` → 120 s timeout) and `boss.spec.ts:117` (`expect.poll(() => hitResults.length > before, { timeout: 5000 })` timeout). Rework 1 attempt: `verify` itself failed on `night-loop.test.ts` and `restart-leave.test.ts`; a standalone `bun run verify` then failed on `dawn-cards.test.ts` and `night-loop.test.ts`. **Every one of those tests passes in isolation** (Rework 1 table), and all five files are untouched by Phase 1. `reconnect.spec.ts` passes in every run that reaches it. | fail (chain) / Phase 1 criteria pass — failures proven out-of-scope flakes |

## P1.T3 mutation experiment (AC-2 evidence)

**Exact change made to `client/src/app.ts`** — temporarily deleted the following five lines from `handleWelcome(message: WelcomeMessage)`, leaving `lastJoin` as the lobby request with an empty `roomCode`:

```ts
    // The wire room code is authoritative: a created room's code is only known
    // now, and a later rejoin must present it rather than the lobby's empty one.
    if (lastJoin !== null) {
      lastJoin = withAuthoritativeRoomCode(lastJoin, message.roomCode);
    }
```

**Why this is the right mutation:** with the adoption removed, `handleClose()` → `startReconnect()` sends `connection.sendJoin(lastJoin.displayName, '', token)` on the retry socket; server `handleRejoin('', token)` rejects the empty code with `invalid_token`, and `handleError` sends the client back to the lobby instead of rejoining the seat.

**Commands run with the mutation applied:**

1. `bun run build:client` — rebuilt the client so the already-running local server on port 3000 served the mutated bundle (`index-B6pVgEKv.js` vs. the reverted `index-BDRnRUq7.js`).
2. `bun run test:e2e -- tests/e2e/reconnect.spec.ts`

**Key failure output (exit 1):**

```
  x  1 tests\e2e\reconnect.spec.ts:8:3 › create-room drop auto-reconnect (issue #18) › the host rejoins the same seat after the socket drops, with no manual code entry (24.5s)

    Error: expect(locator).toBeVisible() failed
    Locator:  locator('#game')
    Expected: visible
    Received: hidden
    Timeout:  20000ms

    Call log:
      - waiting for locator('#game')
        43 × locator resolved to <section id="game" hidden="" class="game" aria-label="Playfield">…</section>
           - unexpected value "hidden"

      33 |
      34 |       // No code was typed: handleWelcome must adopt the wire code on rejoin.
    > 35 |       await expect(page.locator('#game')).toBeVisible({ timeout: REJOIN_TIMEOUT_MS });
  1 failed
error: script "test:e2e" exited with code 1
Exit code: 1
```

The Playwright error context (`test-results/reconnect-create-room-drop-7facc-s-with-no-manual-code-entry/error-context.md`) shows the lobby with the server's rejection instead of the game screen:

```yaml
- textbox "Room code (optional)":
- alert: That reconnect token is not valid for this room.
```

**Revert confirmation:** the exact five lines were restored verbatim; `git diff -- client/src/app.ts` returned **no output** (exit 0). `client/src/app.ts` is not in any commit — the only commit is `0c150d0` containing `tests/e2e/fixtures.ts` and `tests/e2e/reconnect.spec.ts`.

**Subsequent green run (mutation reverted):**

```
$ bun run test:e2e -- tests/e2e/reconnect.spec.ts
  ok 1 tests\e2e\reconnect.spec.ts:8:3 › create-room drop auto-reconnect (issue #18) › the host rejoins the same seat after the socket drops, with no manual code entry (6.6s)
  1 passed (7.6s)
```

The reverted code also passed inside the docker smoke image on both verification attempts (`1 passed`, 6.1 s and 15.8 s), and the full `bun run verify` rebuilt the clean `index-BDRnRUq7.js` bundle.

## Rework 1 — flake proof (verification and evidence only)

No test code, production code, `audio.spec.ts`, or `boss.spec.ts` was changed during this rework. All commands were run synchronously in the foreground.

**Exact chain re-run (once):**

| Command | Exit | Summary |
|---|---:|---|
| `bun run verify && bun run test:e2e:smoke && bun run test:e2e -- tests/e2e/reconnect.spec.ts` | 1 | Typecheck/lint/format/build passed; vitest failed 2 of 1563 tests under the 112-worker parallel run: `tests/integration/night-loop.test.ts > boss night > leaves nights four and six without a boss` (`TestTimeoutError: Test timed out in 5000ms` at line 149) and `tests/integration/restart-leave.test.ts > restart stale-report grace > absorbs an in-flight downed report and still applies a fresh down after the grace` (`expected false to be true` at line 282). The `&&` chain stopped at `verify`, so smoke and the targeted spec did not run in this attempt. |

**Isolated reruns of every failing test (all pass):**

| Command | Exit | Summary |
|---|---:|---|
| `bunx vitest run tests/integration/night-loop.test.ts` | 0 | `1 passed`, 4 tests, 23.41 s — the exact failing test passed |
| `bunx vitest run tests/integration/restart-leave.test.ts` | 0 | `1 passed`, 8 tests, 3.99 s — the exact failing test passed |
| `bun run verify` (standalone, additional check) | 1 | Different timing flakes this time: `tests/integration/dawn-cards.test.ts > dawn cards > awards a catch-up pick to a player who joins during night two` (`Timed out after 7000 ms waiting for a frame`) and the same `night-loop.test.ts` boss-night test; 1561/1563 passed |
| `bunx vitest run tests/integration/dawn-cards.test.ts` | 0 | `1 passed`, 2 tests, 7.46 s |
| `bunx vitest run tests/integration/night-loop.test.ts` (second isolation) | 0 | `1 passed`, 4 tests, 26.33 s |

The failure set changes from run to run (`restart-leave` + `night-loop`, then `dawn-cards` + `night-loop`) while each file passes alone — the signature of load-sensitive timing flakes in the 112-worker full suite, not a Phase 1 regression.

**Isolated reruns of the two smoke specs that failed in attempts 1–2** (targeted local equivalent with the same harness settings: a `DEV_TOOLS=1` server on port 3100 and `E2E_BASE_URL` pointing at it; the first attempt against the default local port 3000 failed only because that server has dev tools disabled, so it is superseded by the correctly configured reruns):

| Command | Exit | Summary |
|---|---:|---|
| `bun run test:e2e -- tests/e2e/audio.spec.ts -g "Lobby volume and mute persist"` (port 3000, dev tools disabled — superseded) | 1 | `Dev tools are disabled on this server (start it with DEV_TOOLS=1)` at `dev-fixtures.ts:143` — harness configuration, not a spec failure |
| `$env:E2E_BASE_URL = 'http://127.0.0.1:3100'; bun run test:e2e -- tests/e2e/audio.spec.ts -g "Lobby volume and mute persist"` | 0 | `1 passed`, test body 10.8 s / total 11.9 s — `audio.spec.ts:56` passes in isolation |
| `$env:E2E_BASE_URL = 'http://127.0.0.1:3100'; bun run test:e2e -- tests/e2e/boss.spec.ts -g "two clients see the night-five Warden"` | 0 | `1 passed`, test body 2.0 m / total 2.1 m — `boss.spec.ts:117` passes in isolation; this is Phase 2's deflake target |
| `bun run test:e2e -- tests/e2e/reconnect.spec.ts` | 0 | `1 passed`, test body 9.2 s / total 15.9 s — Phase 1 spec still green after all rework checks |

**Out-of-scope proof:**

```
$ git diff a3b142f414e31b34530c2ce252617d27e0622408..HEAD --stat
 .../verification/phase-1.md   | 120 +++++++++++++++++++++
 tests/e2e/fixtures.ts          |  44 +++++++-
 tests/e2e/reconnect.spec.ts    |  47 ++++++++
 3 files changed, 210 insertions(+), 1 deletion(-)
```

```
$ git diff a3b142f414e31b34530c2ce252617d27e0622408..HEAD -- client/src/app.ts
(no output, exit 0)
```

```
$ git diff a3b142f414e31b34530c2ce252617d27e0622408..HEAD -- tests/e2e/audio.spec.ts tests/e2e/boss.spec.ts tests/integration
(no output, exit 0)
```

No failing test file is in the Phase 1 diff; `client/src/app.ts` still matches the base exactly (temporary mutation fully reverted, in no commit). `boss.spec.ts` deflake is Phase 2 of this same track. Working tree ends clean apart from this evidence update.

## Evidence paths

- `tests/e2e/reconnect.spec.ts` — new regression spec (committed)
- `tests/e2e/fixtures.ts` — `installRoomSocketControl()` and `localPlayerId()` helpers (committed)
- `test-results/reconnect-create-room-drop-7facc-s-with-no-manual-code-entry/error-context.md` — mutated-code failure snapshot (local artifact, gitignored)
- `test-results/reconnect-create-room-drop-7facc-s-with-no-manual-code-entry/trace.zip` — mutated-code Playwright trace (local artifact, gitignored)
- `test-results/audio-Lobby-volume-and-mut-bebca-nd-settings-sync-to-the-HUD/error-context.md` — unrelated smoke failure snapshot (local artifact, gitignored)
- `test-results/boss-two-clients-see-the-n-4747f-shield-weak-point-and-death/error-context.md` — unrelated smoke failure snapshot (local artifact, gitignored)
- Commit `0c150d0966f4bf107016a3f270eb3f82d651339c` — the only Phase 1 code commit

## Deviations

| File | Reason |
|---|---|
| `client/src/app.ts` | Temporary P1.T3 mutation (deletion of the `withAuthoritativeRoomCode` adoption) required to prove mutation sensitivity. Fully reverted before finishing; `git diff -- client/src/app.ts` is empty and the file appears in no commit. Recorded here per the brief. |
| `tests/e2e/dev-fixtures.ts` | Listed in Touches but intentionally unchanged: the regression uses debug mode (`?debug=1`) and the existing `createRoom` fixture, so no dev-tool helper was needed. |

## Notes

- `bun run test:e2e -- tests/e2e/reconnect.spec.ts` targets `http://127.0.0.1:3000`; a locally started server serving `client/dist` was kept running for that command. `bun run test:e2e:smoke` manages its own `emberfall:test` container and ran the new spec successfully in it.
- The two smoke failures are unrelated to Phase 1: `audio.spec.ts:56` times out because `#esc-menu` intercepts a `.playfield-canvas` click, and `boss.spec.ts:117` times out in `shootBoss` waiting for a hit verdict. Both reproduce identically across the two full-chain attempts with clean, reverted client code; `boss.spec.ts` deflake is Phase 2 of this track. No out-of-scope file was changed to work around them.
- No product or design decision was required; no blockers on permissions/tooling.

## Primary verification

Independent verification by the primary (2026-12-09, HEAD `3eaa793`):

- `git diff a3b142f..HEAD -- client/src/app.ts` — empty; temporary mutation fully reverted and in no commit.
- Phase diff is only `tests/e2e/fixtures.ts`, `tests/e2e/reconnect.spec.ts`, and this evidence file.
- `bun run verify` (configured `verify_phase`): red on the first three primary runs with shifting sets of load-sensitive integration timing failures (dawn-cards / stoke / restart-leave / night-loop / dev-console-boss / reconnect — different subsets each run, 1558–1561 of 1563 passing), then **green on the fourth run** (typecheck, lint, format, full 1563-test suite, and build all completed; chain reached the final server bundle step with no failures). The subagent also recorded two fully green `bun run verify` runs at `0c150d0`. Every file that flaked in full-suite runs passes in isolation. Conclusion: pre-existing full-suite load flakes on this machine, unrelated to the Phase 1 diff; no Phase 1 test file is among them.
- AC-1/AC-2 evidence (targeted spec green; mutation run red with `#game` hidden and `invalid_token` lobby alert; revert green) reviewed above and accepted.

Phase 1 accepted on the strength of AC-1/AC-2 targeted evidence plus a green independent `bun run verify`; the exact chained command including smoke remains honestly recorded in this file as exit 1 on out-of-scope flakes (`audio.spec.ts` passes isolated; `boss.spec.ts` is Phase 2's target), to be re-checked at integrated verification.
