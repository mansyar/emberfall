# M0 Foundation: Rooms, Sync, and Deploy — Implementation Plan

> **Branch:** `feat/20261202-m0-foundation`
> **Base:** `main` @ `7cf68e6`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Workspace and Protocol Codec

- **Goal:** `bun install` and `bun run verify` pass on a four-package workspace with a minimal client/server and a tested binary codec.
- **Depends on:** none
- **Covers:** FR-1, FR-2, AC-1, AC-3, AC-4
- **Touches:** `package.json`, `bunfig.toml`, `tsconfig.base.json`, `client/`, `server/`, `shared/`, `content/`, `tests/unit/protocol*`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P1.T1: Bun workspace, root scripts, and shared tsconfig** — covers: FR-1
- [x] **P1.T2: Minimal client and server entry points so the production build succeeds** — covers: FR-1
- [x] **P1.T3: Protocol message types, version, binary codec, and validation** — covers: FR-2
- [x] **P1.T4: Codec unit tests: round-trip, malformed frames, version mismatch** — covers: FR-2

**Result:** Four-package Bun workspace with a minimal Vite client, a Bun server, and a
versioned binary codec. `bun run verify` passes on Bun 1.4.5: typecheck, oxlint, format,
26 codec tests, and both builds. `bun run dev` serves the client on 5173 and the server on
3000.
**Checkpoint:** `2140a28`
**Evidence:** `conductor/archive/20261202-m0-foundation/verification/phase-1.md`

## Phase 2: Rooms and Health

- **Goal:** the server creates and joins rooms, rejects a fifth player, broadcasts the roster, and serves `/health`.
- **Depends on:** Phase 1
- **Covers:** FR-3, FR-5, FR-7, AC-5
- **Touches:** `server/src/**`, `tests/integration/**`, `scripts/smoke.*`
- **Verification:** `bun run test:integration && bun run smoke`
- **Status:** verified

- [x] **P2.T1: Bun HTTP server with `/health` and a `/ws` upgrade** — covers: FR-7
- [x] **P2.T2: Room manager: code generation, create/join/leave, max 4, roster events** — covers: FR-3
- [x] **P2.T3: 20 Hz tick loop and snapshot broadcast** — covers: FR-5
- [x] **P2.T4: Integration tests for join, full room, leave, and health** — covers: FR-3, FR-7
- [x] **P2.T5: `smoke` script: boot, curl `/health`, exit non-zero on failure** — covers: FR-7

**Result:** The server owns rooms with unambiguous 4-symbol codes, a 4-player cap, a
10-minute empty-room TTL, immediate roster snapshots on join/leave, a 20 Hz snapshot
tick, ping/pong, and `GET /health` JSON. A real-socket integration suite (44 tests) and
a spawned-process smoke check pass; `bun run verify` is green with 70 tests.
**Checkpoint:** `2fd818c`
**Evidence:** `conductor/archive/20261202-m0-foundation/verification/phase-2.md`

## Phase 3: Client Lobby, Playfield, and Sync

- **Goal:** the client creates or joins a room, renders the roster, moves its own shape, and interpolates remote shapes, with the math covered by unit tests.
- **Depends on:** Phase 2
- **Covers:** FR-4, FR-6
- **Touches:** `client/src/**`, `client/index.html`, `client/vite.config.ts`, `tests/unit/client*`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P3.T1: Vite + PixiJS boot and DOM lobby (name, create/join, code)** — covers: FR-4
- [x] **P3.T2: WebSocket client handshake, roster rendering, and error states** — covers: FR-4
- [x] **P3.T3: Playfield, local movement, camera, and name tags** — covers: FR-6
- [x] **P3.T4: Remote interpolation at 100 ms with a 250 ms cap, plus clock sync** — covers: FR-6
- [x] **P3.T5: Unit tests for input, movement, and interpolation math** — covers: FR-6

**Result:** The client boots PixiJS into a 1280×720 playfield, creates or joins a room
through the DOM lobby, renders the roster and HUD, simulates its own avatar at 150 px/s,
and interpolates remote avatars at 100 ms with a 250 ms extrapolation cap. Two real
browser tabs shared room `MFMR` with no console errors, and movement appeared in both
views. `bun run verify` is green with 93 tests.
**Checkpoint:** `e110adb`
**Evidence:** `conductor/archive/20261202-m0-foundation/verification/phase-3.md`

## Phase 4: Container

- **Goal:** `docker build` produces an image that runs and serves the client, WebSocket, and `/health` on port 3000.
- **Depends on:** Phase 3
- **Covers:** FR-8, AC-5
- **Touches:** `Dockerfile`, `.dockerignore`, `scripts/container-smoke.*`
- **Verification:** `docker build -t emberfall:test . && bun run smoke:container`
- **Status:** verified

- [x] **P4.T1: Multi-stage Dockerfile with a frozen install, build, and non-root runtime** — covers: FR-8
- [x] **P4.T2: `.dockerignore` and copy only the client, server, and content outputs** — covers: FR-8
- [x] **P4.T3: Container smoke script: run, wait for `/health`, assert 200, stop** — covers: FR-8

**Result:** A multi-stage `oven/bun:1.4.5` image serves the Vite client and the bundled
server on port 3000 as the non-root `bun` user (uid 1000). Static serving maps `/` to
`index.html`, serves hashed `/assets/` immutably, rejects traversal, and keeps the dev
plain-text root when no build exists. `docker build` and `bun run smoke:container` pass;
the image is 233 MB. The runtime copies both build outputs with `COPY --from=build`.
**Checkpoint:** `b826667`
**Evidence:** `conductor/archive/20261202-m0-foundation/verification/phase-4.md`

## Phase 5: E2E and CI/CD

- **Goal:** the 2-client Playwright smoke passes against the container; PR CI builds and runs it; `main` pushes GHCR tags and triggers Coolify only when secrets exist.
- **Depends on:** Phase 4
- **Covers:** FR-5, FR-6, FR-8, FR-9, AC-2, AC-6, AC-7, AC-8
- **Touches:** `playwright.config.ts`, `tests/e2e/**`, `.github/workflows/ci.yml`, `.env.example`
- **Verification:** `docker build -t emberfall:test . && bun run test:e2e:smoke`
- **Status:** verified

- [x] **P5.T1: Playwright config and fixtures: two contexts, one code, one movement assertion** — covers: FR-5, FR-6
- [x] **P5.T2: 2-client smoke against the container** — covers: FR-5, FR-6
- [x] **P5.T3: CI: parallel static/unit, Docker build + run + `/health`, wire-change E2E filter** — covers: FR-9
- [x] **P5.T4: `main`-only GHCR push (`sha` + `latest`) and Coolify webhook with a secret guard** — covers: FR-8, FR-9
- [x] **P5.T5: `.env.example` and secret documentation** — covers: FR-9

**Result:** A two-context Playwright smoke passes against the built container (`1 passed`,
8.5 s), and `bun run test:coverage` gates the pure shared/server modules at 96.86% lines
against an 80% threshold. `.github/workflows/ci.yml` runs parallel static and unit jobs, a
Docker build/run plus `/health` on every PR, wire-filtered E2E, `main`-only GHCR tags, and a
secret-guarded Coolify webhook. The workflow parses and its static commands pass locally.
**Checkpoint:** `7fc383f`
**Evidence:** `conductor/archive/20261202-m0-foundation/verification/phase-5.md`

## Phase 6: Docs and Milestone Verification

- **Goal:** a clean clone follows the README to a working two-player room, and the M0 exit evidence is recorded.
- **Depends on:** Phase 5
- **Covers:** FR-10, AC-9, AC-2
- **Touches:** `README.md`, `conductor/archive/20261202-m0-foundation/verification/**`
- **Verification:** `bun run verify`
- **Status:** verified

- [x] **P6.T1: README: setup, scripts, room flow, deploy secrets** — covers: FR-10
- [x] **P6.T2: Record E2E, container health, and cross-city evidence** - covers: AC-2
- [x] **P6.T3: Final `verify` and acceptance checklist** - covers: FR-10

**Result:** `README.md` documents the quick start, scripts, room flow, container, E2E,
deploy secrets, and M0 limits. A fresh clone at `c7059b8` passed a frozen install
(71 packages), `bun run verify` (102 tests), and `bun run dev` (client 200, `/health` 200).
Phase 6 evidence records the CI run, the container checks, and the AC matrix.
**Checkpoint:** `c7059b8`
**Evidence:** `conductor/archive/20261202-m0-foundation/verification/phase-6.md`

## Phase R1: Review Fixes

- **Goal:** Resolve review findings F1-F6.
- **Depends on:** Phase 6
- **Covers:** F1, F2, F3, F4, F5, F6
- **Touches:** `shared/src/codec.ts`, `server/src/server.ts`, `client/package.json`, `server/package.json`, `package.json`, `bun.lock`, `tests/unit/protocol.test.ts`, `tests/integration/rooms.test.ts`, `tests/integration/helpers.ts`, `.github/workflows/ci.yml`, `conductor/archive/20261202-m0-foundation/verification/integrated.md`
- **Verification:** `bun run verify && bun run test:coverage && bun run test:integration`
- **Status:** verified

- [x] **R1.T1: Reject non-finite floats and guard state (F1)** — covers: F1
- [x] **R1.T2: Widen the E2E trigger filter (F2)** — covers: F2
- [x] **R1.T3: Tighten the 20 Hz cadence test (F3)** — covers: F3
- [x] **R1.T4: Cap WebSocket payloads (F4)** — covers: F4
- [x] **R1.T5: Declare the shared workspace dependency (F5)** — covers: F5
- [x] **R1.T6: Re-key the integrated FR trace (F6)** — covers: F6

**Result:** The codec rejects non-finite and float32-overflowing coordinates on both
encode and decode, the server ignores them defensively, and the room keeps
broadcasting. CI runs the container E2E for any client, server, or shared change,
the cadence test catches a 10 Hz regression, WebSocket payloads are capped at the
protocol frame size, the workspace packages declare their shared dependency, and
the integrated trace matches the spec. `bun run verify` is green with 105 tests.
**Checkpoint:** `5011757`
**Evidence:** `conductor/archive/20261202-m0-foundation/verification/phase-R1.md`
