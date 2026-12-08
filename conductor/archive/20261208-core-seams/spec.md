# Refactor: server seams, shared constants, thin client entry - Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

This track extracts the three structural seams that the codebase is missing:
one home for the cross-package contract constants and the `clamp`/`lerp`
helpers, a broadcast/handler boundary inside the server, and a client
composition root that can be imported without a live document. It is a
behavior-preserving refactor: no wire format, gameplay rule, or public export
changes.

## Problem / Motivation

Three modules concentrate most of the remaining structural debt.

- `server/src/server.ts` is ~1,420 lines. `createServer` owns everything, and
  seven broadcast functions repeat the same lookup, encode, and per-socket send
  loop with only a log label different. A behavior change to sending (for
  example adding backpressure or metrics) means editing seven copies.
- `client/src/main.ts` is ~740 lines and performs DOM lookups plus
  `GameConnection` construction at module scope, so importing it requires a
  browser. The join, welcome, phase, restart, and reconnect flows can only be
  exercised through Playwright.
- Four values that both packages must agree on (`ROOM_CODE_LENGTH`,
  `MAX_DISPLAY_NAME_LENGTH`, `PLAYER_RADIUS_PX`, `DEV_COMMAND_MAX`) are declared
  independently on each side. They are equal today; a tuning change in one place
  silently desynchronizes the other. `clamp`/`lerp` are likewise reimplemented
  in five client modules.

## Goals & Success Metrics

- **Goal:** give each of the three seams a dedicated module with a narrow
  contract.
- **Metric:** `server/src/server.ts` at or below 400 lines,
  `client/src/main.ts` at or below 120 lines, one declaration per contract
  constant, one `clamp`/`lerp` implementation, and the existing test suite
  passing with no pre-existing test modified.

## Scope

### In Scope

- Shared contract constants in `@emberfall/shared`, with re-export shims in the
  modules that declare them today.
- A shared `clamp`/`lerp` module consumed by the client copies.
- A server broadcast seam that all room-scoped sends go through, covered by unit
  tests.
- Extracting server message handlers out of `createServer` behind an explicit
  session context.
- A client `createApp` composition root; `main.ts` becomes a bootstrap.

### Out of Scope

- Any change to the wire protocol, `shared/src/codec.ts`, `PROTOCOL_VERSION`, or
  gameplay tuning.
- Splitting `client/src/render/combat.ts` or `client/src/game/game-types.ts`.
- Converting the `server/src/dev.ts` command switches into a command table.
- Splitting the oversized test files.
- Removing the unused exports identified in the analysis.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | `ROOM_CODE_LENGTH`, `MAX_DISPLAY_NAME_LENGTH`, `PLAYER_RADIUS_PX`, and `DEV_COMMAND_MAX` are declared exactly once, in `@emberfall/shared`. The modules that declare them today re-export the shared binding so existing imports keep working. | must |
| FR-2 | `@emberfall/shared` exports a single `clamp` and `lerp`. The local copies in client geometry-adjacent modules are replaced by imports from it. | must |
| FR-3 | `server/src/server.ts` retains bootstrap, socket lifecycle, and tick wiring only. Room broadcast and message handling live in dedicated modules that receive an explicit context object. | must |
| FR-4 | Every room-scoped send in the server goes through one encode-and-loop helper that tolerates a closed or throwing socket without aborting the remaining sends. No hand-rolled copy remains in `server.ts`. | must |
| FR-5 | `client/src/main.ts` is a bootstrap. App wiring is a factory that imports safely when no `document` exists, so a node test can drive it with a fake connection. | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Behavior preserving: identical wire bytes for the same inputs and identical simulation outcomes. The existing test suite passes with no pre-existing assertion's expected text changed. A pre-existing test may only be edited to follow source that moved between files, and every such retarget must be recorded as a deviation. *(Revised 2026-12-09 during review round 1: the original wording required that no pre-existing test be modified at all, which no correct implementation of FR-5 can satisfy — two source-text assertions read `client/src/main.ts` for snippets that FR-5 moves to `client/src/app.ts`. The original wording is superseded, not withdrawn; see `review.md` F1.)* |
| NFR-2 | New `server/` modules are added to the Vitest coverage include list and meet the 80% lines/functions/branches/statements gate. |
| NFR-3 | All configured verification layers pass: static, unit, integration, smoke, plus the E2E smoke for phases touching rooms or client startup. |
| NFR-4 | No public export is removed from `@emberfall/shared`, `@emberfall/content`, or the client modules under test. Changes are additive or re-exported under the existing name. |
| NFR-5 | No new runtime dependency is added to any workspace. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | A unit test imports the four constants from the shared package and from each former declaration site and asserts value identity, and asserts that no module outside `shared/src/constants.ts` contains a numeric literal assignment for them. | FR-1 |
| AC-2 | `clamp` and `lerp` are tested for in-range values, below-minimum, above-maximum, and an inverted range, with the documented result. | FR-2 |
| AC-3 | `server/src/server.ts` is at or below 400 lines and contains no broadcast loop. The broadcast helper is unit-tested with open sockets, a closed socket, and a socket whose `send` throws. | FR-3, FR-4 |
| AC-4 | `client/src/main.ts` is at or below 120 lines. Importing the app factory in a node test succeeds without a DOM, and a fake connection drives join, welcome, and a snapshot through it. | FR-5 |
| AC-5 | The full existing suite passes with every pre-existing assertion's expected text intact (source paths may follow moved code, per the revised NFR-1), and `bun check -b`, `bun lint`, and `bun run build` are clean. | NFR-1, NFR-3 |

## Edge Cases

- Module-scope side effects in `main.ts` (audio engine construction, debug hook
  installation, timer handles) must move inside the factory so importing the
  module stays inert.
- Socket set iteration must keep today's tolerance: a socket that throws during
  `send` is skipped and the rest still receive the frame.
- The extracted handler module must preserve `SocketData` and the `Bun.serve`
  generic typing so the WebSocket upgrade path still type-checks.
- `clamp` with `min > max` is unspecified by the current copies; the shared
  implementation must document and test the chosen behavior rather than change
  call-site expectations.
- Handlers that mutate room state (join, leave, restart) must still mutate the
  same maps that the tick loop reads; extraction must not introduce a second
  source of truth.

## Dependencies

- **Tracks:** none
- **External:** none

## Open Questions & Assumptions

- **Assumption:** keeping re-export shims (`export { ROOM_CODE_LENGTH } from ...`)
  is preferred over updating every import site, because it keeps the diff small
  and the review focused on the seam.
- **Assumption:** `server/src/server.ts` staying outside the coverage include
  list is intentional; only the new, testable modules are added to it.
- **Question:** whether `DEV_COMMAND_MAX` belongs in the shared package or in a
  dev-tooling module. This track puts it in shared because the client frames
  module enforces the same limit against the server.

## References

- `conductor/roadmap.md` RM-24
- `conductor/tech-stack.md` (workspaces, coverage gate)
- `conductor/workflow.md` (verification layers)
