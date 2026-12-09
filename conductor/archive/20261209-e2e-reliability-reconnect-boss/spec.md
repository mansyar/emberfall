# E2E Reliability: Reconnect Regression Test and Boss-Spec Deflake — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Test-only chore closing the two e2e gaps left by the Reconnect (RM-6) and
Gaunt (RM-5) tracks: the missing regression test for issue #18 (create-room
drop → automatic reconnect) and the intermittent 240 s Warden timeouts in
`tests/e2e/boss.spec.ts` seen on docker CI jobs.

## Problem / Motivation

The host-reconnect fix (`handleWelcome` adopts the wire `roomCode`,
`client/src/app.ts`) is covered only by a pure-helper unit test. Integration
rejoins pass `welcome.roomCode` explicitly, which is exactly how the original
bug was masked — a regression would ship silently (issue #18, Reconnect
review finding F8). Separately, the two-browser boss spec flaked twice on the
Gaunt PR's docker job, training everyone to ignore red CI.

## Goals & Success Metrics

- **Goal:** an e2e proves create-room → sever → auto-reconnect to the same
  seat with no manual room-code entry, mutation-sensitive to the adoption
  line; the boss spec passes reliably with its root-caused flake fixed.
- **Metric:** new spec green and demonstrably red under the mutation; boss
  spec green in ≥2 consecutive runs plus `bun run test:e2e:smoke` green.

## Scope

### In Scope

- New e2e regression spec for create-room drop → automatic reconnect (host
  path through the real lobby/UI and `/ws`), using existing e2e fixtures.
- Mutation verification of the new test against the `handleWelcome`
  room-code adoption (recorded, then reverted).
- Diagnosis and test-side deflake of `tests/e2e/boss.spec.ts` (pacing,
  polling waits, per-step budgets) with identical assertions.

### Out of Scope

- Production behavior changes — unless diagnosis proves a genuine bug, in
  which case the smallest fix plus an explicit deviation note (no silent
  product changes).
- New reconnect features, server changes, or client redesign.
- Broad e2e-suite restructuring or CI runner changes.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | An e2e test drives the real client: create a room from the lobby as host, sever the `/ws` connection, and assert the automatic reconnect rejoins the same seat (same room code and player identity) with no manual room-code entry. | must |
| FR-2 | The test is mutation-sensitive: removing the `withAuthoritativeRoomCode` adoption in `handleWelcome` (`client/src/app.ts`) makes the new test fail. The mutation check is performed during implementation and recorded; the mutation itself is reverted before completion. | must |
| FR-3 | The boss-spec flake root cause is identified from evidence (which step/waits time out under load) and fixed test-side (condition polling / budgets) without weakening existing assertions or shrinking coverage of the Warden fight. | must |
| FR-4 | Stability evidence: boss spec green in at least 2 consecutive runs and e2e smoke green, with timings recorded in verification. | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | No production-code change unless a genuine bug is proven by the failing test/diagnosis; any such change is minimal and called out in deviations. |
| NFR-2 | The new spec follows existing e2e fixture/helper conventions (`tests/e2e/fixtures.ts`, `dev-fixtures.ts`); no new harness framework. |
| NFR-3 | Issue #18 is closed with a link to the PR that adds the regression test. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | New e2e spec passes: host creates room, connection severed, auto-reconnect rejoins same seat without manual code entry. | FR-1 |
| AC-2 | Mutation check recorded: with the adoption removed the new test fails; mutation reverted, test green again. | FR-2 |
| AC-3 | Boss spec deflaked test-side with root cause recorded; no assertion weakened. | FR-3 |
| AC-4 | Boss spec ≥2 consecutive green runs + `bun run test:e2e:smoke` green, recorded. | FR-4 |

## Edge Cases

- Severing via browser offline emulation vs websocket route abort: pick
  whichever reliably drops `/ws` in both local and docker runs; the reconnect
  backoff must actually engage (no instant-restart masking).
- The room must survive the sever within the 60 s reconnect window; the test
  asserts rejoin, not respawn semantics (50% HP path is unit-covered).
- Boss-spec fix must hold under constrained CPU (docker CI): prefer polling
  on observable state over sleeps; keep the 240 s envelope unless evidence
  shows it is the binding constraint.

## Dependencies

- **Tracks:** `20261209-reconnect-resync` (RM-6, archived complete, PR #19) —
  origin of issue #18; `20261209-the-gaunt-second-boss` (RM-5, archived
  complete, PR #20) — origin of the boss spec.
- **External:** none. GitHub issue #18 to be closed by this track's PR (NFR-3).

## Open Questions & Assumptions

- **Assumption:** the boss flake is pacing/load sensitivity in the scripted
  two-browser fight, not a server-state bug; Phase 2 diagnosis either
  confirms this or escalates via the NFR-1 path.
- **Assumption:** Playwright websocket/offline controls in the existing
  harness can sever `/ws` deterministically; Phase 1 picks the mechanism.

## References

- GitHub issue #18 (Reconnect review F8, FR-6/AC-9 of `20261209-reconnect-resync`).
- `client/src/app.ts` `handleWelcome` + `client/src/net/reconnect-token.ts` (`withAuthoritativeRoomCode`).
- `tests/e2e/boss.spec.ts`, `tests/e2e/fixtures.ts`, `tests/e2e/dev-fixtures.ts`.
- Roadmap RM-30 (this track).
