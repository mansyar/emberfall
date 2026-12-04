# Phase R2 — Review fixes F9, F10

- Track: `20261204-session-2-readiness`
- Branch: `feat/20261204-session-2-readiness`
- Phase base: `906a6e7`
- Date: 2026-12-04

No `shared/`, `server/` or `content/` change, so E2E, the integration suite, Docker
and the perf probe were not run (brief). Only `bun run verify` ran.

## F9 — the timeline reset keeps the fresh frame

`client/src/game/interpolation.ts`: `SnapshotTimeline.reset(nowMs)` still drops the
prefix that arrived before the boundary, but when no frame is newer than it
(`firstKept === -1`) it now splices all but the last frame instead of clearing the
buffer. The last frame is the newest by the `push` tick ordering, i.e. the
post-restart snapshot that arrived moments before `runRestarted`.

The production order is: server pushes the restart snapshot → `runRestarted` →
`Game.resetRun()` → `timeline.reset(performance.now())`. The snapshot's
`receivedAtMs` is strictly less than that boundary, so before this change the old
`firstKept === -1` branch cleared the buffer — including the frame the reset exists
to keep — and `sample()` returned `[]` until the next snapshot (≤ 50 ms), freezing
remote avatars for one to three rendered frames.

`Game.resetRun()` (`client/src/game/game.ts`) is unchanged: `reset(performance.now())`
is correct with the new semantics, so no adjustment was needed there.

Unchanged as required: `pushSnapshot`, `INTERPOLATION_DELAY_MS` (100 ms), and the
`MAX_EXTRAPOLATION_MS` clamp.

## F10 — the restart debounce has an error exit

`client/src/main.ts`, `handleError` joined branch: before `hud.setStatus(message.message)`
it now clears `restartInFlight` and calls `setEndActionsBusy(false)`. A refused restart
(`invalid_phase`) therefore re-enables the defeat card's Restart and Back-to-lobby
buttons instead of leaving them disabled for the rest of the run. The dev-tools branch
above is untouched and still runs first, so
`Dev tools are disabled on this server …` behaviour is identical; the non-joined
branch (rejected join) also keeps its existing path.

### Why `main.ts` has no new unit test

`client/src/main.ts` cannot be imported by a unit test: it touches browser globals at
module load (`document.querySelector` via `requireElement` in the five module-level
`const` declarations at lines 39–43, then `new Hud(...)`, `new LobbyForm(...)`,
`new DawnOverlay(...)`, `new VictoryOverlay(...)`, and `GameConnection`). Testing the
flag transition would mean restructuring `main.ts` into a pure state helper plus a
DOM shell, which the brief forbids without need. The paths were instead verified by
reading:

- `client/src/main.ts:444-465` — `handleError` shared and joined branches.
- `client/src/main.ts:468-484` — `requestRestart` guard on `restartInFlight`, and
  `setEndActionsBusy` (all `endActionButtons` disabled).
- `client/src/main.ts:496-521` — `handleRunRestarted` clears the flag and re-enables.
- `client/src/main.ts:289-302` — `applyPhase` resets both on a fresh ended transition.
- `client/src/main.ts:341-348, 523-543` — `handleWelcome` / `showLobbyScreen` clear both.

Transitions after the change: `requestRestart` sets `restartInFlight = true` and busy;
a successful `runRestarted` clears both; an `error` while joined clears both; a fresh
end transition, `welcome`, and `showLobbyScreen` clear both. No path can now leave the
flag set with the buttons disabled.

## Tests

1. `keeps the newest frame when the reset boundary is after every arrival` (unit,
   `client-interpolation`): pushes frame 1 at 1000 ms, pushes frame 2 (new positions
   plus a Shade) at 1040 ms, then `reset(1045)` — the real order. Asserts
   `frameCount === 1`, `sample(1045)` returns the pushed player position (400), and
   `sampleEnemies(1045)` the pushed Shade position (60). Under the pre-fix code the
   buffer is cleared and both assertions fail.
2. `drops every pre-restart frame but keeps the newest as the anchor` (unit,
   `client-interpolation`): the former `drops every frame older than the reset` case,
   kept for substance (preserved requirement 3). Two frames at 1000/1100, `reset(1150)`;
   now asserts `frameCount === 1` with the 1100 ms positions, since the newest frame is
   retained by design. Its `frameCount === 0` / empty `sample` assertions were the old
   contract and had to change with the fix; nothing else in it moved.
3. `keeps frames from the reset onwards so pre-restart positions cannot bracket`
   (existing, unchanged, still green): 1000/1200 with `reset(1100)` keeps only the
   1200 ms frame, so a frame older than a newer kept frame is still dropped.

F10 has no unit test for the reason above.

## Commands

| Command | Result |
| --- | --- |
| `bun run verify` | exit 0 — no type errors in 150 files across 1 project; oxlint clean; 172 files formatted; **914 tests in 67 files** (was 913; +1 new R2 test); client 260.34 kB and server 168.79 kB builds |

Full output, abridged to the check lines:

```
$ bun check -b --no-script -b
✓ No type errors in 150 files across 1 project [232.42ms]
$ oxlint
$ bun fmt --no-script --check
All 172 files are formatted.
$ vitest run
Test Files  67 passed (67)
     Tests  914 passed (914)
$ bun run build:client && bun run build:server
✓ 905 modules transformed.
✓ built in 555ms
Bundled 120 modules in 39ms
  index.js  168.79 KB  (entry point)
```

## Files changed

- `client/src/game/interpolation.ts`
- `client/src/main.ts`
- `tests/unit/client-interpolation.test.ts`

`git diff --stat` for the task commit: 3 files, 29 insertions, 6 deletions.

## Deviations

None. All three files are in the brief's Touches.

## Primary verification

| Check | Command | Result |
| --- | --- | --- |
| Tree | `git status --porcelain` | only `?? .conductor/` plus this uncommitted evidence file |
| Range | `git log --oneline 906a6e7..HEAD` / `git diff --name-only` | one commit `118f800`, 3 files (+29/-6), all inside the phase Touches |
| Static, unit, build | `bun run verify` | exit 0 - no type errors in 150 files, oxlint clean, 172 files formatted, 914 tests in 67 files, client 260.34 kB and server 168.79 kB builds |
| F9 evidence | read `client/src/game/interpolation.ts` diff and `tests/unit/client-interpolation.test.ts` | `reset()` splices all but the last frame when `firstKept === -1`; the new test pushes 1000/1040 ms and resets at 1045, asserting `frameCount === 1` and the pushed positions; the older-than-kept-frame drop case is unchanged and green |
| F10 evidence | read `client/src/main.ts:444-465` | the joined branch clears `restartInFlight` and calls `setEndActionsBusy(false)` before `hud.setStatus`, so a refusal re-arms Restart and Back to lobby; dev-tools and non-joined branches untouched |
| Container E2E | `docker build -t emberfall:test .` then `bun run test:e2e:smoke` | exit 0 - 9 passed in 2.7 min on image `sha256:a6b4c9cff41d...` rebuilt from this phase's client code, so AC-11 is re-proven after the fix |

Accepted without rework: F10 has no unit test because `client/src/main.ts` touches browser
globals at module load; the state machine was verified by reading the five transitions
listed in this file. No deviations from the brief.
