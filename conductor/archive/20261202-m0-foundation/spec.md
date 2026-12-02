# M0 Foundation: Rooms, Sync, and Deploy — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

The smallest end-to-end slice that proves Emberfall's riskiest foundations: a Bun
monorepo, a versioned binary protocol, a WebSocket room server, a PixiJS client
with client-owned movement and interpolated remote avatars, and a production
container that ships to GHCR and can trigger a Coolify deploy. No combat, enemies,
fire, or persistence.

## Problem / Motivation

There is no code yet. The highest-risk unknowns are room lifecycle, the binary
wire format, client/server authority, and the deploy path. Building them first,
with two moving shapes, prevents a later rewrite and gives every future milestone
a working multiplayer spine.

## Goals & Success Metrics

- **Goal:** two browsers in different cities join one room code and see each
  other move.
- **Metric:** the 2-client Playwright smoke passes in CI, and a manual
  cross-city check succeeds on the deployed URL.

## Scope

### In Scope

- Bun workspaces: `client/`, `server/`, `shared/`, `content/`.
- Versioned binary protocol codec for `join`, `welcome`, `state`, `snapshot`,
  `ping`/`pong`, `error`.
- Room create/join with a unique 4-letter code, max 4 players, roster broadcast.
- 20 Hz client state upload and server snapshot broadcast.
- Local movement at 150 px/s; remote avatars interpolate at 100 ms.
- `/health` endpoint.
- Docker image, GHCR publish on `main`, Coolify webhook deploy job.
- GitHub Actions: static, unit, Docker build/run/health, 2-client E2E smoke.
- README for local dev and deploy secrets.

### Out of Scope

- Enemies, combat, fire, waves, upgrades, weapons, arenas, audio, sprites.
- SQLite, run records, accounts, meta-progression.
- Reconnect, host migration, PWA install, matchmaking, chat.
- Gamepad, mobile, touch.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | The repo is a Bun workspace with root scripts `dev`, `build`, `check`, `lint`, `fmt`, `test`, `test:e2e`, `test:e2e:smoke`, `verify`. | must |
| FR-2 | `shared/` exports a typed, versioned binary codec for all M0 messages; malformed input is rejected without crashing. | must |
| FR-3 | The server creates a unique 4-letter room code and accepts up to 4 players; a 5th is rejected with an `error` message. | must |
| FR-4 | The client can create or join a room by code and shows the current roster. | must |
| FR-5 | Each client sends its avatar state at 20 Hz; the server broadcasts a 20 Hz snapshot to every player in the room. | must |
| FR-6 | The local avatar moves with WASD/arrows at 150 px/s; remote avatars render at `now − 100 ms` with a 250 ms extrapolation cap. | must |
| FR-7 | `GET /health` returns 200 with a small JSON body. | must |
| FR-8 | A multi-stage Docker image builds the client and server and serves both on port 3000. PR CI builds and runs it without pushing and asserts `/health`; `main` additionally publishes `ghcr.io/mansyar/emberfall:sha-<short>` and `:latest`. | must |
| FR-9 | The `main`-only deploy job calls the Coolify webhook after every required job passes, when `COOLIFY_WEBHOOK` and `COOLIFY_TOKEN` exist; otherwise it skips. PRs never deploy. | should |
| FR-10 | README documents local setup, the room flow, and the deploy secrets. | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | 20 Hz snapshots, 100 ms interpolation, playable at 200 ms RTT. |
| NFR-2 | `bun run verify` under 60 s locally; PR CI under 5 minutes. PR CI has no separate Bun build and no deploy; the Docker build is the build check. |
| NFR-3 | No accounts, no PII, no database in M0. |
| NFR-4 | Protocol carries a version; room codes avoid ambiguous characters. |
| NFR-5 | 1280×720 minimum, keyboard + mouse. |
| NFR-6 | TypeScript strict; 80% coverage on new `shared/` and `server/` code. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | `bun install && bun run dev` starts the client on 5173 and the server on 3000. | FR-1 |
| AC-2 | Two browser contexts join the same code through the built container and each sees the other's shape move. | FR-3, FR-4, FR-5, FR-6 |
| AC-3 | The codec round-trips every M0 message and rejects malformed input. | FR-2 |
| AC-4 | `bun run verify` exits 0. | FR-1, NFR-2 |
| AC-5 | `/health` returns 200 from the running server and the container. | FR-7 |
| AC-6 | PR CI builds and runs the container; `/health` returns 200 from it. | FR-8 |
| AC-7 | `main` CI publishes both GHCR tags; PR CI publishes nothing. | FR-8 |
| AC-8 | The `main` deploy job skips without secrets and calls the webhook when present; PR runs have no deploy job. | FR-9 |
| AC-9 | The README's commands work from a clean clone. | FR-10 |

## Edge Cases

- Room code collision, room full, invalid or expired code.
- Duplicate display names; a player leaves mid-room.
- One client stops sending state; the server marks it idle and keeps the room
  alive.
- Malformed or oversized frames; protocol version mismatch.
- Server restart closes rooms; clients show a plain "room closed" message.
- Clock offset and snapshot jitter; interpolation never overshoots the cap.

## Dependencies

- **Tracks:** none.
- **External:** GitHub repo `mansyar/emberfall`, GHCR, Coolify webhook secrets
  (added later).

## Open Questions & Assumptions

- **Assumption:** secret names are `COOLIFY_WEBHOOK` and `COOLIFY_TOKEN`.
- **Assumption:** image name is `ghcr.io/mansyar/emberfall`.
- **Assumption:** room-code alphabet is `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`
  (no I/O/0/1).
- **Question:** should the server expire empty rooms after 10 minutes, or leave
  that to M1?

## References

- `docs/GDD.md` §16 (netcode), §17 (UX), §20 (architecture/deploy), §24 (M0).
- `conductor/tech-stack.md`, `conductor/workflow.md`.
