# Dev Console — Implementation Plan

> **Branch:** `chore/20261203-dev-console`
> **Base:** `main` @ `9f5f961`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Server Gate, Transport, and Inspection

- **Goal:** `DEV_TOOLS=1` enables an allowlisted JSON dev channel with inspection commands; unset leaves the server unchanged.
- **Depends on:** none
- **Covers:** FR-1, FR-2, FR-3, FR-4, FR-11, FR-13, NFR-1, NFR-2, NFR-3, NFR-5, AC-1, AC-2, AC-9
- **Touches:** `server/src/dev.ts`, `server/src/server.ts`, `tests/unit/dev-*.test.ts`, `tests/integration/dev-console.test.ts`, `tests/integration/helpers.ts`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **P1.T1: Add the DEV_TOOLS gate and JSON text-frame parser** — covers: FR-1, FR-2
  - [x] **P1.T1.1: Read `DEV_TOOLS` once at server creation and branch before the binary frame path**
  - [x] **P1.T1.2: Parse JSON text frames with a 4096-byte cap and structured errors**
- [x] **P1.T2: Build the allowlisted dispatcher, attribution, and bounded log** — covers: FR-3, FR-11, FR-13
  - [x] **P1.T2.1: Reject unjoined senders and unknown verbs**
  - [x] **P1.T2.2: Record the last 50 commands with player, timestamp, verb, and result**
- [x] **P1.T3: Implement inspection commands** — covers: FR-4
  - [x] **P1.T3.1: `help`, `state`, `players`, `enemies`**
  - [x] **P1.T3.2: `cards`, `loadout`, `log`**
- [x] **P1.T4: Test the gate, parser, and inspection surface** — covers: AC-1, AC-2, AC-9, NFR-1, NFR-2, NFR-3, NFR-5

**Result:** Gate + JSON dev transport, allowlisted inspection commands, 50-entry attributed log, and 4096-byte cap landed; gate-off behavior unchanged.
**Checkpoint:** `76ef588`
**Evidence:** [`verification/phase-1.md`](./verification/phase-1.md)

## Phase 2: Progression and Time Control

- **Goal:** commands can jump nights, force dawn, set the clock, pause, and change server time scale.
- **Depends on:** Phase 1
- **Covers:** FR-5, NFR-4, AC-3
- **Touches:** `server/src/dev.ts`, `server/src/sim/world.ts`, `server/src/server.ts`, `tests/unit/dev-progression.test.ts`, `tests/unit/dev-inspect.test.ts`, `tests/integration/dev-console.test.ts`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **P2.T1: Implement night, skip, phase, and clock commands** - covers: FR-5
  - [x] **P2.T1.1: `night <1-10>`, `skip`, and `phase <night|dawn>` use the real transition functions**
  - [x] **P2.T1.2: `clock <seconds>` sets the current phase timer within valid bounds**
- [x] **P2.T2: Implement pause and timescale** - covers: FR-5, NFR-4
  - [x] **P2.T2.1: `pause <on|off>` freezes world stepping while snapshots continue**
  - [x] **P2.T2.2: `timescale <0.25-4>` scales the server tick deterministically**
- [x] **P2.T3: Cover transitions, ended rooms, and pause/timescale interactions** - covers: AC-3

**Result:** `night`, `skip`, `phase`, `clock`, `pause`, and `timescale` are live
with strict argument validation; paused worlds keep broadcasting snapshots, and
a dev transition out of dawn now pushes the auto-picked loadouts. Verified with
549 unit/integration tests plus 77 integration tests.

**Checkpoint:** `dac8ecb`

**Evidence:** `conductor/archive/20261203-dev-console/verification/phase-2.md`

## Phase 3: Entity, Player, Loadout, and World Edits

- **Goal:** commands can create/remove/edit entities, edit players and loadouts, toggle collision, and reseed/restart.
- **Depends on:** Phase 2
- **Covers:** FR-6, FR-7, FR-8, FR-9, FR-10, AC-4, AC-5, AC-6, AC-7
- **Touches:** `server/src/dev.ts`, `server/src/server.ts`, `server/src/sim/world.ts`, `server/src/sim/loadout.ts`, `server/src/sim/embers.ts`, `tests/unit/dev-edits.test.ts`, `tests/unit/dev-inspect.test.ts`, `tests/integration/dev-console.test.ts`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **P3.T1: Implement spawn, clear, boss, and live `set` edits** — covers: FR-6, AC-4
  - [x] **P3.T1.1: `spawn <kind> <count>`, `spawnAt <kind> <x> <y>`, `clear`**
  - [x] **P3.T1.2: `boss` returns a clear unsupported error until M2; `set` edits player/enemy/fire numeric fields**
- [x] **P3.T2: Implement player commands** — covers: FR-7, AC-5
  - [x] **P3.T2.1: `heal`, `down`, `revive`, `hp`, `teleport`, `invuln`**
- [x] **P3.T3: Implement loadout and ember commands** — covers: FR-8, AC-6
  - [x] **P3.T3.1: `card`, `clearCards`, `embers`, respecting max stacks and carry cap**
- [x] **P3.T4: Implement collision, seed, and restart** — covers: FR-9, FR-10, AC-7
  - [x] **P3.T4.1: `collision <on|off>` gates reported-position resolution**
  - [x] **P3.T4.2: `seed <code>` and `restart [seed]` reinitialize deterministically**
- [x] **P3.T5: Test every edit, its bounds, and its snapshot effect** — covers: AC-4, AC-5, AC-6, AC-7

**Result:** Entity, player, loadout, and world edit verbs run through the real
simulation. `spawn`/`spawnAt` reuse night/roster scaling; `set` enforces field
allowlists; player edits resolve the caller, id, or unique name; `invuln`
ignores reported HP changes and broadcasts a dev event; `card`/`clearCards`
refresh loadouts; `collision` gates obstacle resolution; `seed` and `restart`
are deterministic; `restart` resets in place and preserves sockets.

**Checkpoint:** `e279d95`

**Evidence:** `conductor/archive/20261203-dev-console/verification/phase-3.md`

## Phase 4: Client Overlay and Window API

- **Goal:** a tester can run commands from a backtick overlay or `window.__emberfallDebug.dev()`.
- **Depends on:** Phase 3
- **Covers:** FR-12, NFR-4, AC-8
- **Touches:** `client/src/debug.ts`, `client/src/dev/**`, `client/src/net/connection.ts`, `client/src/main.ts`, `client/src/game/game.ts`, `client/index.html`, `client/src/styles/**`, `tests/unit/client-dev-*.test.ts`
- **Verification:** `bun run verify`
- **Status:** verified
- **Result:** `?dev=1` creates a backtick overlay after joining, with a 200-line transcript, 100-entry history, Tab completion from the verb/card/enemy tables, request correlation, and the same path through `window.__emberfallDebug.dev()`. Text frames are parsed tolerantly on the client; the server still gates them. `?debug=1` keeps its original six-member hook. Verified by 632 unit tests, 83 integration tests, and a real browser run that drove `state`, `help`, `night 4`, and `invuln on`.
- **Checkpoint:** `8314578`
- **Evidence:** `conductor/archive/20261203-dev-console/verification/phase-4.md`

- [x] **P4.T1: Add dev command send/receive to the connection and debug hooks** — covers: FR-12
  - [x] **P4.T1.1: Send JSON text frames only when `?dev=1` is active**
  - [x] **P4.T1.2: Route results and errors back to the overlay and API**
- [x] **P4.T2: Build the overlay** — covers: FR-12
  - [x] **P4.T2.1: Backtick toggle, input, output, disabled-server message**
  - [x] **P4.T2.2: Styles that do not affect the normal HUD**
- [x] **P4.T3: Add history, recall, autocomplete, and the window API** — covers: FR-12, AC-8
  - [x] **P4.T3.1: Up/down recall and prefix autocomplete from the verb table**
  - [x] **P4.T3.2: `window.__emberfallDebug.dev(command)` returns the same result**
- [x] **P4.T4: Unit-test the parser, history, autocomplete, and API bridge** — covers: AC-8

## Phase 5: E2E, Docs, and Coverage

- **Goal:** prove the console works for two clients, prove production stays gated, and document it.
- **Depends on:** Phase 4
- **Covers:** FR-13, NFR-3, NFR-6, NFR-8, AC-10, AC-11
- **Touches:** `shared/src/codec.ts`, `tests/e2e/**`, `tests/integration/dev-console.test.ts`, `tests/unit/protocol.test.ts`, `README.md`, `conductor/workflow.md`, `vitest.config.ts`, `package.json`, `scripts/dev.ts`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **P5.T1: Add the two-client dev E2E** - covers: AC-10
  - [x] **P5.T1.1: Force a night skip and a spawn; assert both tabs observe both**
  - [x] **P5.T1.2: Let scaled enemy HP above the player cap cross the wire**
- [x] **P5.T2: Add the production-gate regression** - covers: AC-1, AC-11
  - [x] **P5.T2.1: Without `DEV_TOOLS`, text frames are rejected and no dev effect occurs**
- [x] **P5.T3: Document and launch the console** - covers: NFR-8
  - [x] **P5.T3.1: README section with local enablement, safety notes, and commands; keep the workflow Dev Console section current**
  - [x] **P5.T3.2: `bun run dev:console` starts both dev servers with `DEV_TOOLS=1` and opens `/?dev=1`; README names it as the easy path**
- [x] **P5.T4: Coverage and final verification** - covers: NFR-6, AC-11
  - [x] **P5.T4.1: Add dev modules to coverage scope and pass the 80% gate**

**Result:** The dev console is proven across two real browsers in the built
container, the production gate is regression-tested, `bun run dev:console`
launches both dev servers with `DEV_TOOLS=1`, README and workflow document it,
and `server/src/dev.ts` clears the 80% coverage gate. The E2E surfaced and fixed
a latent M1b enemy-HP wire bound.

**Checkpoint:** `ac660be`

**Evidence:** `verification/phase-5.md`

> Commit note: the phase work was squashed into `ac660be`; commit names in the
> evidence that predate the squash (`351f98b`, `6dba634`, `0240bd6`, `a57aeb4`,
> `437c2f1`, `a0a23eb`, `a38b3a9`) map to that checkpoint.

## Phase R1: Review Fixes

- **Goal:** resolve the round-1 review findings without weakening the gate or the suite.
- **Depends on:** Phase 5
- **Covers:** FR-5, FR-11, FR-12, NFR-4, NFR-8, AC-3, AC-11
- **Touches:** `server/src/sim/world.ts`, `server/src/server.ts`, `client/src/dev/console.ts`, `client/src/main.ts`, `tests/unit/**`, `tests/integration/dev-console.test.ts`, `tests/unit/client-dev-console.test.ts`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **R1.T1: Fix the flaky pause snapshot assertion** - covers: F1, AC-3
  - [x] **R1.T1.1: Match a strictly later tick with the frozen remaining time**
- [x] **R1.T2: Prove the timescale effect** - covers: F2, AC-3
  - [x] **R1.T2.1: Unit-test that a scaled `dtMs` slows the night clock**
  - [x] **R1.T2.2: Integration-test measured drift at 1x versus 0.25x**
- [x] **R1.T3: Drive absolute sim deadlines from a scaled simulation clock** - covers: F3, FR-5
  - [x] **R1.T3.1: Replace wall-clock deadlines for attacks, contacts, fuses, globs, and fields**
  - [x] **R1.T3.2: Regression-test pause past a cooldown with no burst on resume**
- [x] **R1.T4: Report a gated-off server in the console** - covers: F4, FR-12
  - [x] **R1.T4.1: Fail pending dev requests with an explicit disabled message on the gate-off error**
  - [x] **R1.T4.2: Unit-test the disabled notice and the pending-request failure**
- [x] **R1.T5: Scope the dev log to its room** - covers: F6, FR-11
  - [x] **R1.T5.1: Per-room `DevLog` with cleanup and a two-room isolation test**
- [x] **R1.T6: Correct evidence SHAs and record this phase** - covers: F5
  - [x] **R1.T6.1: Add the squash mapping, refresh `verification/phase-R1.md`, and keep README accurate**

**Result:** All six review findings are fixed: the pause test is stable, timescale
is proven by unit and integration measurements, combat deadlines run on a scaled
simulation clock, the console reports a gate-off server instead of timing out,
and dev logs are per room. `bun run verify`, integration, and coverage are green.

**Checkpoint:** `abc46e0`

**Evidence:** `verification/phase-R1.md`

## Phase R2: Round-2 Review Fixes

- **Goal:** close the Low codec and traceability findings from the delta re-review.
- **Depends on:** Phase R1
- **Covers:** FR-2, FR-12, NFR-2
- **Touches:** `shared/src/codec.ts`, `client/src/dev/console.ts`, `client/src/main.ts`, `tests/unit/**`, `conductor/archive/20261203-dev-console/verification/phase-R1.md`
- **Verification:** `bun run verify && bun run test:integration`
- **Status:** verified

- [x] **R2.T1: Reject NaN enemy HP in the codec** - covers: F10, FR-2, NFR-2
  - [x] **R2.T1.1: Add a finite check to `readEnemyHp`**
  - [x] **R2.T1.2: Cover raw NaN enemy hp bytes in the protocol tests**
- [x] **R2.T2: Test the gate-off disabled notice wiring** - covers: F7, FR-12
  - [x] **R2.T2.1: Extract and unit-test the disabled-error predicate**
  - [x] **R2.T2.2: Keep `main.ts` calling `failPending` through the predicate**
- [x] **R2.T3: Restore evidence traceability** - covers: F8
  - [x] **R2.T3.1: Map the R1 pre-squash commits to `abc46e0` in `verification/phase-R1.md`**


**Result:** Closed F7, F8, and F10: enemy HP now rejects non-finite values when
decoded, the gate-off notice is driven by a tested exact-match predicate, and the
R1 evidence maps its squashed commits to `abc46e0`. F9 remains accepted debt.

**Checkpoint:** `0b03061`

**Evidence:** `verification/phase-R2.md`

