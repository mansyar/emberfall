# Host migration (RM-23) — Implementation Plan

> **Branch:** `t3/complete-host-migration-track`
> **Base:** `main` @ `49592a94b15dc9cf6a7513973c58da34ddd6c211`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Server host identity + promotion

- **Goal:** Snapshots carry authoritative `isHost`; creator is initial host; promotion fires on leave/window-expiry with no reclaim and AFK/downed unaffected.
- **Depends on:** none
- **Covers:** FR-1, FR-2, FR-3, FR-4, FR-5, FR-7, NFR-1, NFR-2, NFR-3, AC-1, AC-2, AC-3, AC-4, AC-6
- **Touches:** `shared/src/**`, `server/src/**`, `tests/integration/host-migration.test.ts`
- **Verification:** `bun run test:integration` (new host suite green, no regressions) + `bun run verify`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** a97fb47
- **Evidence:** conductor/tracks/20261209-host-migration/verification/phase-1.md

- [x] **P1.T1: Snapshot `isHost` protocol** — covers: FR-5, NFR-2
  - Add per-player `isHost` to the binary snapshot format in `shared/` (encode/decode + versioning as required), keeping the change additive.
- [x] **P1.T2: Server host state at creation/join** — covers: FR-1
  - Creator becomes host at room creation; track join sequence per seat for deterministic promotion order.
- [x] **P1.T3: Promotion on leave/window-expiry** — covers: FR-2, FR-3, FR-4, FR-7
  - Promote earliest-joined remaining seat-holder on explicit leave or 60s-window expiry; disconnect-in-window keeps host; rejoin after promotion does not reclaim; AFK/downed retains; last-leave → hostless (existing expiry).
- [x] **P1.T4: Integration tests** — covers: AC-1, AC-2, AC-3, AC-4, AC-6
  - New `tests/integration/host-migration.test.ts`: leave-promotion, window-keeps-host + seat restore, expiry-promotion + no-reclaim, AFK/downed keeps host, creator-initial + last-leave hostless.

## Phase 2: Client badge + toast

- **Goal:** Roster shows the host badge from snapshot `isHost`; host changes toast the new host's name.
- **Depends on:** Phase 1
- **Covers:** FR-6, AC-5 (client half)
- **Touches:** `client/src/**`, `tests/unit/**`
- **Verification:** `bun run verify`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** fc6d59a
- **Evidence:** conductor/tracks/20261209-host-migration/verification/phase-2.md

- [x] **P2.T1: Consume `isHost` in client snapshot handling** — covers: FR-6
  - Thread the snapshot flag into client player/roster state.
- [x] **P2.T2: Roster host badge** — covers: FR-6
  - Render a host badge/crown on the host's roster entry.
- [x] **P2.T3: Host-change toast + unit coverage** — covers: FR-6
  - Toast naming the new host when the snapshot host id changes; unit-test the change-detection logic.

## Phase 3: E2E + integrated verification

- **Goal:** Two-client e2e proves promotion visibility and late-joiner correctness; integrated layering green.
- **Depends on:** Phase 1, Phase 2
- **Covers:** AC-5, AC-6
- **Touches:** `tests/e2e/**`
- **Verification:** `bun run test:e2e` (new host specs) + `bun run test:e2e:smoke` + `bun run test:integration` + `bun run smoke`; coverage gate at integrated
- **Status:** verified
- **Result:** verified
- **Checkpoint:** cc7dee0
- **Evidence:** conductor/tracks/20261209-host-migration/verification/phase-3.md

- [x] **P3.T1: E2E host promotion spec** — covers: AC-5
  - Two clients: host leaves → survivor observes badge move + toast; late joiner observes correct host from snapshots.
- [x] **P3.T2: Integrated verification evidence** — covers: AC-6
  - Run the integrated layering (integration + coverage + e2e affected specs + smoke), record evidence under `verification/`.

## Phase R1: Review Fixes

- **Goal:** Resolve review findings F1, F2, F3, F4 from `review.md` round 1.
- **Depends on:** Phase 3
- **Covers:** F1 (FR-5, FR-6, AC-5), F2 (AC-4, FR-4), F3 (FR-7), F4
- **Touches:** `shared/src/**`, `server/src/**`, `client/src/**`, `tests/integration/host-migration.test.ts`, `tests/unit/**`, `tests/e2e/**`
- **Verification:** `bun run verify` + `bun run test:integration` + `bun run test:coverage`
- **Status:** verified
- **Result:** verified
- **Checkpoint:** 83d9576
- **Evidence:** conductor/tracks/20261209-host-migration/verification/phase-R1.md

- [x] **R1.T1: Away-entry host flag end-to-end (F1)** — covers: F1, FR-5, FR-6, AC-5
  - `RosterEntry.isHost`; codec away host bit (snapshot flags byte + welcome-roster bitmask, size estimate, protocol versioning per `protocol.ts` convention); `awayRoster` stamps host; client threads it, renders `[Host]` alongside `[Away]`, `detectHostChange` considers away entries (promotion to an away seat-holder toasts). Tests: integration late-joiner-sees-away-host + promotion-to-away-seat-holder (+expiry onward), codec round-trip, client unit away cases.
- [x] **R1.T2: Idle-host retention behavioral test (F2)** — covers: F2, AC-4, FR-4
  - Integration: active host sends no input/state for a sustained period while peers act; host retains `isHost`.
- [x] **R1.T3: Hostless intermediate-state registry test (F3)** — covers: F3, FR-7
  - Unit: `room.hostId === null` and `emptySinceMs` set immediately after solo `leaveRoom`.
- [x] **R1.T4: Group roster badge CSS declarations (F4)** — covers: F4
  - `.hud-roster-tag, .hud-roster-host` shared rule; host rule keeps only its color.
