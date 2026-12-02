# Emberfall

A co-op campfire survival game for one to four players. This repository is the M0
foundation: online rooms, synchronized movement, a container image, and CI/CD.

> The full design is in [docs/GDD.md](docs/GDD.md). M0 stops at a shared playfield;
> waves, enemies, upgrades, and combat arrive in later milestones.

## Requirements

- Bun 1.4.5 (`bun --version`)
- Docker 28+ for the container and the two-client E2E
- Git

## Quick start

```bash
bun install
bun run dev
```

Open <http://localhost:5173>, enter a name, and press **Create room**. Open a second
browser (or an incognito window), enter the same four-character code, and press
**Join room**. Both tabs should list two players and show each other's movement.

`bun run dev` starts Vite on 5173 and the Bun server on 3000; Vite proxies `/ws` to the
server.

## Scripts

| Command                    | What it does                                                 |
| -------------------------- | ------------------------------------------------------------ |
| `bun run dev`              | Client (5173) and server (3000) with reload                  |
| `bun run build`            | Production client and bundled server                         |
| `bun run check`            | Typecheck with `bun check -b`                                |
| `bun run lint`             | oxlint                                                       |
| `bun run fmt`              | Format with `bun fmt`                                        |
| `bun run test`             | Vitest unit and integration tests                            |
| `bun run test:integration` | Real-socket room tests                                       |
| `bun run test:coverage`    | Coverage gate: 80% on the shared/server logic                |
| `bun run test:e2e`         | Playwright against `E2E_BASE_URL` (default `:3000`)          |
| `bun run test:e2e:smoke`   | Two-client smoke; starts `emberfall:test` when no URL is set |
| `bun run smoke`            | Boot the server and probe `/health`                          |
| `bun run smoke:container`  | Run the image, probe `/health` and the client                |
| `bun run verify`           | check, lint, format check, tests, and build                  |

`bun run verify` is the local gate. It deliberately excludes E2E so it stays under a
minute; E2E is a separate job.

## Room flow

- Creating a room with an empty code returns a four-character code from
  `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no `I`, `O`, `0`, or `1`).
- Share the code; up to four players can join.
- A fifth player gets an error and stays in the lobby.
- The server drops rooms that stay empty for ten minutes.
- If the socket closes, the disconnect overlay appears; reload and rejoin with the code.

## Architecture

```
client/    Vite + TypeScript + PixiJS; DOM lobby and HUD
server/    Bun HTTP and WebSocket; rooms, 20 Hz snapshots, static client
shared/    Protocol types and the binary codec
content/   Data-driven content (placeholder in M0)
tests/     Vitest unit/integration and Playwright E2E
```

The client sends its state at 20 Hz and renders remote avatars at `now - 100 ms` with a
250 ms extrapolation cap. The server owns rooms, rosters, and snapshots. `shared/` and
`content/` never import `client/` or `server/`.

## Container

```bash
docker build -t emberfall:test .
docker run --rm -p 3000:3000 emberfall:test
```

`GET /health` returns `{ "status": "ok", "rooms": 0, "players": 0, "uptimeSeconds": 0 }`,
and the same origin serves the built client and `/ws`. The image runs as the non-root
`bun` user.

## Two-client E2E

```bash
docker build -t emberfall:test .
bun run test:e2e:smoke
```

The wrapper starts the image on an ephemeral port, waits for `/health`, runs Playwright
with two isolated browser contexts, and removes the container. To target an already
running server instead, set `E2E_BASE_URL=http://localhost:3000`.

## Deploy

The app is one container on port 3000 with no database in M0. Copy `.env.example` for
the local variable names; real secrets live only in GitHub.

`.github/workflows/ci.yml`:

- runs `static` and `unit` in parallel on every PR and push to `main`;
- builds the image, runs it, and checks `/health` on every run;
- runs the two-client E2E only when wire files change (`shared/`, `client/src/net/`,
  `server/src/{rooms,server}.ts`);
- pushes `ghcr.io/mansyar/emberfall:sha-<7>` and `:latest` only on `main`;
- calls the Coolify webhook from a `main`-only deploy job.

Repository secrets (Settings → Secrets and variables → Actions):

| Secret            | Purpose                      |
| ----------------- | ---------------------------- |
| `COOLIFY_WEBHOOK` | Coolify deploy webhook URL   |
| `COOLIFY_TOKEN`   | Bearer token for the webhook |

If either is missing, the deploy job logs a skip and exits successfully. PRs never push
images or deploy.

Coolify: Dockerfile build pack, port 3000, health check `/health`, one replica, HTTPS
through the existing proxy. The published GHCR tags are available for pulls as well.

## Documentation

- [Game design](docs/GDD.md)
- [Product](conductor/product.md)
- [Tech stack](conductor/tech-stack.md)
- [Workflow](conductor/workflow.md)
- [Track registry](conductor/tracks.md)

## Limits in M0

No combat, waves, upgrades, audio, or persistence yet. No accounts; identity is a display
name per session. Desktop browsers at 1280×720 or larger.
