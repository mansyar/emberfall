# Emberfall

A co-op campfire survival game for one to four players. This repository is the M1b
night loop: online rooms, synchronized movement, ten nights of pressure, dawn
upgrades, and a container image.

> The full design is in [docs/GDD.md](docs/GDD.md). M1b is the second playable
> milestone: three selectable arenas, one pistol, five trash enemies, and a complete run.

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
**Join room**. Both tabs should list two players, show each other's movement, and
agree on the night number and countdown.

`bun run dev` starts Vite on 5173 and the Bun server on 3000; Vite proxies `/ws` to the
server.

## Scripts

| Command                    | What it does                                                                           |
| -------------------------- | -------------------------------------------------------------------------------------- |
| `bun run dev`              | Client (5173) and server (3000) with reload                                            |
| `bun run dev:console`      | `dev` with `DEV_TOOLS=1`, opening `/?dev=1`                                            |
| `bun run build`            | Production client and bundled server                                                   |
| `bun run check`            | Typecheck with `bun check -b`                                                          |
| `bun run lint`             | oxlint                                                                                 |
| `bun run fmt`              | Format with `bun fmt`                                                                  |
| `bun run test`             | Vitest unit and integration tests                                                      |
| `bun run test:integration` | Real-socket room tests                                                                 |
| `bun run test:coverage`    | Coverage gate: 80% on the shared/server logic                                          |
| `bun run test:e2e`         | Playwright against `E2E_BASE_URL` (default `:3000`)                                    |
| `bun run test:e2e:smoke`   | Smoke + dev-console E2E; starts `emberfall:test` with `DEV_TOOLS=1` when no URL is set |
| `bun run smoke`            | Boot the server and probe `/health`                                                    |
| `bun run smoke:container`  | Run the image, probe `/health` and the client                                          |
| `bun run verify`           | check, lint, format check, tests, and build                                            |

`bun run verify` is the local gate. It deliberately excludes E2E so it stays under a
minute; E2E is a separate job.

## Dev Console

`bun run dev:console` is the easy path: it starts both dev servers with
`DEV_TOOLS=1` and opens <http://localhost:5173/?dev=1>. The console lets a tester
jump to any night, spawn enemies, edit loadouts, and inspect server truth without
replaying the run.

Manual fallback (the server gate and the URL flag are separate):

```powershell
$env:DEV_TOOLS="1"; bun run dev
```

Then open <http://localhost:5173/?dev=1>. In bash use
`DEV_TOOLS=1 bun run dev`.

- Backtick opens and closes the overlay; Escape also closes it.
- Enter runs the command, Up/Down recall history, and Tab completes verbs and
  content ids.
- `help` lists every verb. Core verbs: `state`, `night <1-10>`, `skip`,
  `pause <on|off>`, `charge <0-100>`, `spawn <kind> <count>`, `card <id>`,
  `teleport <x> <y>`, `bleedout <0-20> [target]`, `invuln <on|off>`, `seed <code>`,
  `restart`, and `log`.
- `window.__emberfallDebug.dev("state")` runs the same commands programmatically
  and returns the server's result.
- `window.__emberfallDebug` also exposes the end-of-run actions for tests:
  `restartRun()` restarts a finished run in place (the server rejects it mid-run)
  and `leaveRoom()` returns the client to the lobby. Both are no-ops before join.

Safety:

- Local and self-hosted only. Never set `DEV_TOOLS` in production, Coolify, or a
  public deployment; with the flag unset the dev handler does not exist and text
  frames are rejected exactly as before.
- Dev commands never substitute for normal acceptance tests. The smoke E2E and
  every product proof still run without cheats; only dev-specific tests use it.
- The surface is an allowlist: no `eval`, shell, dynamic import, or filesystem
  access. Every command is attributed to the calling player and the server keeps
  the last 50, readable with `log`.
- The binary protocol and `PROTOCOL_VERSION` do not change; dev commands are
  JSON text frames on the existing `/ws`.

The E2E container starts with `DEV_TOOLS=1` only so
`tests/e2e/dev-console.spec.ts` can drive the console; the smoke spec still runs
against the normal `?debug=1` surface.

## Room flow

- Creating a room with an empty code returns a four-character code from
  `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no `I`, `O`, `0`, or `1`).
- Share the code; up to four players can join.
- A fifth player gets an error and stays in the lobby.
- The server drops rooms that stay empty for ten minutes.
- If the socket closes, the disconnect overlay appears; reload and rejoin with the code.

## Night loop

A run is ten nights. Each night is a timed wave: the fire's light is the safe zone,
and the server spends a per-night threat budget on enemies every five seconds,
capped at 40 alive at once.

- **Nights.** The server owns the clock and broadcasts `night`, `phase`, and
  `remainingMs` in every snapshot. Night 1 is a short scripted tutorial; nights 2–10
  follow the content night table.
- **Dawn.** When a night's timer reaches zero, remaining trash is cleared, the fire
  heals 15, downed players revive at half HP, and the light shrinks 5 px for the next
  night. Dawn lasts at most 20 s, or ends early when every player readies.
- **Dawn flare.** Holding `E` at the fire charges one shared gauge (100 over 3 s).
  The server owns the charge, keeps it between nights, and spends it exactly once
  at dawn. Three tiers decide what the flare removes: 1–33 clears Swarmling and
  Spitter, 34–66 adds Shade and Cinder, and 67–100 adds Brute. Every in-tier kill
  pays one ember (5 HP), clamped by the fire's maximum, to the last stoker and
  advances their pity counter; above-tier enemies are removed but pay nothing.
- **Embers.** Kills build a pity counter; an ember drops every five kills, or every
  three while the fire is below half. Walk within 24 px to carry up to three, and
  within 40 px of the fire to deposit each for +5 fire HP. A downed carrier drops
  what they hold.
- **Cards.** At each dawn every player privately gets three cards from a pool of
  eight, picks one, and readies. Cards stack up to their cap and are resolved by the
  server; other players only see the chosen tag. A late joiner banks
  `min(3, floor(night / 2))` catch-up picks for the next dawn.
- **Light.** The fire starts at 160 px and shrinks 5 px per night. Inside it you
  regenerate 2 HP/s after 3 s without damage and fire 10% faster; several cards only
  work in or out of the light.
- **Ammo.** The pistol holds 12 rounds and reloads automatically in 1.2 s when the
  magazine empties, 20% faster inside the light. There is no manual reload.
- **Enemies.** Swarmling, Shade, Spitter, Cinder, and Brute, each unlocking from its
  first night. Spitters lob globs; Cinders charge the fire and detonate.
- **Ending.** Fire HP 0 or every player downed ends the run in defeat. Surviving
  night 10 shows victory with the seed. Both end screens offer **Restart** and
  **Back to lobby** without a page reload: a restart resets the run in place for
  the whole room (same room code and roster, night 1, full HP; any player may
  ask), and Back to lobby removes that player from the roster and returns them
  to the lobby. The run does not continue past victory. Rooms take one to four
  players; enemy count and HP scale with the roster.

## Controls and combat

- **Move** with `WASD` or the arrow keys; aim with the mouse.
- **View.** The camera follows your avatar with a 48 px dead zone at 1.75x zoom,
  smoothed over ~90 ms and clamped to the arena, so the 1280×720 design space
  scrolls with the team. `?camera=fixed` restores the one-screen view at zoom 1;
  it changes presentation only.
- **Fire** by holding the left mouse button. The pistol does 8 damage at 3 shots/s
  and reloads itself when the magazine empties.
- **Dash** with `Space` for a short burst in the aim direction.
- **Downed** means 0 HP: you become a wisp at 40% speed with a small light and
  cannot attack. A teammate holds `E` within 24 px to revive you at half HP
  (1.5 s with two players). The 20 s bleedout runs at half speed inside the
  firelight, and a downed player taps `Q` for a Help ping.
- **Stoke** by holding `E` within 40 px of the fire to charge the dawn flare
  (3 s to full). Revive always wins `E`: when a downed teammate is in range, the
  same hold revives instead of stoking.
- **End of run.** The defeat and victory screens offer **Restart** (same room and
  roster, night 1, full HP; any player may ask) and **Back to lobby** (leave the
  roster and return to the lobby with the room code cleared). Neither reloads
  the page.
- Kills, carried embers, ammo, and teammate state are in the HUD.

To try it locally, run `bun run dev`, open two browser tabs (or a normal and an incognito
window), create a room in one, and join it in the other with the four-character code.
Both tabs should show the same night, timer, enemies, fire, and roster.

## Architecture

```
client/    Vite + TypeScript + PixiJS; DOM lobby and HUD
server/    Bun HTTP and WebSocket; rooms, 20 Hz snapshots, static client
shared/    Protocol types and the binary codec
content/   Data-only nights, enemies, cards, pistol, and campsite definitions
tests/     Vitest unit/integration and Playwright E2E
```

The client sends its state at 20 Hz and renders remote avatars at `now - 100 ms` with a
250 ms extrapolation cap. The server owns rooms, rosters, snapshots, enemies, the night
clock, embers, loadouts, fire HP, and hit validation. Each client owns its avatar, HP,
projectiles, and damage reports. `shared/` and `content/` never import `client/` or
`server/`.

## Art

The playfield and UI use a pinned, checksummed CC0 subset; nothing is fetched from
a CDN at runtime. Packs: Kenney Tiny Dungeon, Tiny Town, Particle Pack, Pixel UI,
and Fonts, plus Clint Bellanger's Tiny Creatures.

- Assets live under `client/public/art/`; the manifest is
  `client/public/art/manifest.json`, licenses are `client/public/art/LICENSES.md`
  and `client/public/art/licenses/*.txt`.
- `bun run fetch-assets` downloads the pinned archives and verifies checksums;
  `bun run fetch-assets:check` verifies the committed files without writing.
- The Warden's cold-tinted knight body and its separate shield come from CC0 Tiny
  Dungeon tiles (`actors/warden.png`, `actors/warden_shield.png`); `?art=off`
  restores the shape fallback for both. Credits and CC0 1.0 licence text are in
  `client/public/art/LICENSES.md` and `client/public/art/licenses/`.
- `?art=off` restores the shape renderer for the playfield; the game stays
  playable. The shared UI font and panels are DOM chrome and still load.

## Art limits

- Three arenas picked by the room creator at room creation: The Campsite, Ruined Chapel, and The Frozen Pond.
- Five enemy sprites, plus the night-5 Warden (knight body and a separate shield).
  Night 7 still uses trash placeholders; the Gaunt has no art.
- A composite campfire (stone ring, logs, layered flame, embers, smoke), not a
  single sprite.
- No audio or music.
- The shape fallback is retained per asset and through `?art=off`.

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

## Limits in M1b

- **Night 5 is the Warden.** It has 1,600 HP solo (+50% per extra player), a knight
  body and a separate shield, a 1 s entry warning with a boss HUD and telegraphs, a
  60% phase-2 transition with a 4 s weak point, and a 120 s enrage. Its death ends
  the night and banks one extra dawn pick for every connected player; the 70 s night
  timer is clamped and ignored while it lives. The boss HUD and telegraphs fall back to
  shapes with `?art=off`. Night 7 remains a trash placeholder; the Gaunt and all audio
  are absent, and no four-player clear is claimed here.
- Three arenas (`campsite`, `chapel`, `pond`) picked by the room creator at creation, one weapon (the pistol), and eight cards.
- Three difficulty presets (Ember/Blaze/Inferno) lock at room creation and tune
  fire HP, night shrink, revival speed, and scaling. The stoke/flare channel is
  live: one shared charge, three tiers, and an ember payload for every cleared enemy.
- Settings (volume, shake, UI scale, outlines, remappable keys) are stored
  locally per browser; solo runs pause with Esc. No accounts or meta-progression;
  the only view control is the `?camera=fixed` fallback.
- Desktop browsers at 1280×720 or larger; identity is a display name per session.
- Damage is client-reported: each client resolves its own projectiles and sends hit
  reports, which the server bounds by rate, range, damage ceiling, and target.
- The revive grant is server-validated; movement and damage stay client-reported.
- `?debug=1` exposes a test bridge (read-only telemetry, scripted shots and downs,
  and the end-of-run restart/leave actions) for the browser E2E; it is not a
  shipping feature.
