# Refactor: server seams, shared constants, thin client entry - Implementation Plan

> **Branch:** `refactor/20261208-core-seams`
> **Base:** `main` @ `0c333e7aa0151424cff92bb0d72f9f7df16f5f4f`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Shared contract constants and math

- **Goal:** The four contract constants and `clamp`/`lerp` are declared once in
  `@emberfall/shared`, every former declaration site re-exports them, and the
  client copies consume the shared helpers.
- **Depends on:** none
- **Covers:** FR-1, FR-2, AC-1, AC-2
- **Touches:** `shared/src/constants.ts`, `shared/src/math.ts`, `shared/src/index.ts`, `shared/src/geometry.ts`, `client/src/game/constants.ts`, `client/src/game/movement.ts`, `client/src/game/interpolation.ts`, `client/src/render/particles.ts`, `client/src/render/world.ts`, `client/src/dev/frames.ts`, `server/src/rooms.ts`, `server/src/sim/world-helpers.ts`, `server/src/dev.ts`, `tests/unit/shared-contract.test.ts`
- **Verification:** `bun check -b && bun lint && bun fmt --check && bun run build && bun run test && bun run test:integration && bun run smoke`
- **Status:** verified

- [x] **P1.T1: Add the shared constants and math modules** - covers: FR-1, FR-2
  - [x] **P1.T1.1: Create `shared/src/constants.ts`** with the four contract
        constants and one comment naming the package that depends on each.
  - [x] **P1.T1.2: Create `shared/src/math.ts`** with `clamp`, `lerp`, and a
        documented inverted-range behavior; export both from `shared/src/index.ts`.
- [x] **P1.T2: Repoint consumers and keep re-export shims** - covers: FR-1, FR-2
  - [x] **P1.T2.1: Client** - `client/src/game/constants.ts` and
        `client/src/dev/frames.ts` re-export from shared instead of declaring.
  - [x] **P1.T2.2: Server** - `server/src/rooms.ts`, `server/src/sim/world-helpers.ts`,
        and `server/src/dev.ts` do the same.
  - [x] **P1.T2.3: Math** - replace the local `clamp`/`lerp` copies in
        `shared/src/geometry.ts`, `client/src/game/movement.ts`,
        `client/src/game/interpolation.ts`, `client/src/render/particles.ts`, and
        `client/src/render/world.ts` with imports from the shared module.
- [x] **P1.T3: Contract tests** - covers: AC-1, AC-2
  - [x] **P1.T3.1: Add `tests/unit/shared-contract.test.ts`** asserting value
        identity across shared and both former declaration sites, and the
        `clamp`/`lerp` edge cases.

**Result:** verified
**Checkpoint:** fd885fb
**Evidence:** conductor/tracks/20261208-core-seams/verification/phase-1.md

## Phase 2: Server broadcast seam

- **Goal:** A single helper performs the encode-and-send loop for a room, all
  seven broadcast paths use it, and `server/src/server.ts` no longer contains a
  hand-rolled send loop.
- **Depends on:** Phase 1
- **Covers:** FR-4, AC-3
- **Touches:** `server/src/broadcast.ts`, `server/src/server.ts`, `server/src/rooms.ts`, `tests/unit/server-broadcast.test.ts`, `vitest.config.ts`
- **Verification:** `bun check -b && bun lint && bun fmt --check && bun run build && bun run test && bun run test:integration && bun run smoke && bun run test:e2e:smoke`
- **Status:** verified

- [x] **P2.T1: Create the broadcast module** - covers: FR-4
  - [x] **P2.T1.1: Define the socket contract** the helper needs (send plus a
        liveness check) so tests can pass fakes without a Bun server.
  - [x] **P2.T1.2: Implement the encode-once, send-to-all helper** preserving the
        current per-socket try/catch so one bad socket never aborts the rest.
- [x] **P2.T2: Route every broadcast through the helper** - covers: FR-4
  - [x] **P2.T2.1: Replace the seven loops** (`broadcastSnapshot`,
        `broadcastBellPulse`, `broadcastFlare`, `broadcastBossAttack`,
        `broadcastChainArc`, `broadcastContacts`, `broadcastDevEvent`) with calls
        to the helper, keeping the existing log labels.
  - [x] **P2.T2.2: Confirm no remaining `socket.send` loop** exists in
        `server/src/server.ts`.
- [x] **P2.T3: Cover the new module** - covers: AC-3
  - [x] **P2.T3.1: Add `tests/unit/server-broadcast.test.ts`** for an open socket
        set, an empty room, a closed socket, and a throwing socket.
  - [x] **P2.T3.2: Add `server/src/broadcast.ts`** to the Vitest coverage include
        list and confirm the 80% gate holds.

**Result:** verified
**Checkpoint:** 046802f
**Evidence:** conductor/tracks/20261208-core-seams/verification/phase-2.md

## Phase 3: Server handler extraction

- **Goal:** `createServer` wires dependencies and socket events; message handling
  lives in a module that takes an explicit session context, and
  `server/src/server.ts` is at or below 400 lines.
- **Depends on:** Phase 2
- **Covers:** FR-3, AC-3
- **Touches:** `server/src/handlers.ts`, `server/src/session.ts`, `server/src/server.ts`, `tests/unit/server-handlers.test.ts`
- **Verification:** `bun check -b && bun lint && bun fmt --check && bun run build && bun run test && bun run test:integration && bun run smoke && bun run test:e2e:smoke`
- **Status:** verified

- [x] **P3.T1: Define the session context and handler module** - covers: FR-3
  - [x] **P3.T1.1: Create `server/src/session.ts`** with the context type that
        names every map and callback a handler needs.
  - [x] **P3.T1.2: Move the message handlers** into `server/src/handlers.ts`,
        keeping `SocketData` and the `Bun.serve` generic typing intact.
- [x] **P3.T2: Shrink `server.ts` to wiring and lifecycle** - covers: FR-3, AC-3
  - [x] **P3.T2.1: Keep** the tick loop, upgrade path, disconnect hook, and room
        sweep in `server.ts`; delegate message dispatch.
  - [x] **P3.T2.2: Verify the file is at or below 400 lines** and that the
        handler module can be constructed with fakes.
- [x] **P3.T3: Test the extracted handlers** - covers: AC-3
  - [x] **P3.T3.1: Add `tests/unit/server-handlers.test.ts`** covering join,
        leave, hit, restart, and an unknown tag through the context.

**Result:** verified
**Checkpoint:** b4c8feb
**Evidence:** conductor/tracks/20261208-core-seams/verification/phase-3.md

## Phase 4: Client composition root

- **Goal:** `client/src/main.ts` is a bootstrap under 120 lines, and
  `client/src/app.ts` exposes a factory that imports without a DOM.
- **Depends on:** Phase 1
- **Covers:** FR-5, AC-4
- **Touches:** `client/src/app.ts`, `client/src/main.ts`, `tests/unit/client-app.test.ts`
- **Verification:** `bun check -b && bun lint && bun fmt --check && bun run build && bun run test && bun run smoke && bun run test:e2e:smoke`
- **Status:** verified

- [x] **P4.T1: Create the app factory** - covers: FR-5
  - [x] **P4.T1.1: Move module-scope state** (audio engine, tracker, overlays,
        timers, debug hook) inside `createApp`, taking the root element, the
        connection factory, and the element lookups as parameters.
  - [x] **P4.T1.2: Return a handle** that exposes the send loop and teardown so
        `main.ts` can start and stop timers explicitly.
- [x] **P4.T2: Reduce `main.ts` to a bootstrap** - covers: FR-5
  - [x] **P4.T2.1: Keep only** element resolution, `createApp(...)`, and startup.
  - [x] **P4.T2.2: Confirm** importing the factory in node does not touch
        `document`, `window`, or `WebSocket`.
- [x] **P4.T3: Test the wiring** - covers: AC-4
  - [x] **P4.T3.1: Add `tests/unit/client-app.test.ts`** with a fake connection
        and fake overlays, driving join to welcome to snapshot.

**Result:** verified
**Checkpoint:** 8c92ef1
**Evidence:** conductor/tracks/20261208-core-seams/verification/phase-4.md

<!--
Review fixes are appended by `conductor-review` as:

## Phase R1: Review Fixes

- **Goal:** Resolve review findings ...
- **Depends on:** Phase 4
- **Covers:** review findings
- **Touches:** ...
- **Verification:** ...
- **Status:** pending

- [ ] **R1.T1: Resolve <finding ID>** - covers: <finding ID>
-->
