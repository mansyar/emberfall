# Emberfall — Technology Stack

## At a glance

| Layer | Choice |
|---|---|
| Language | TypeScript 7.0.2, `strict` |
| Runtime | Bun 1.4.5 for server, scripts, and tests; evergreen browsers for the client |
| Client | Vite 8.4.1 + PixiJS 8.23.0; DOM/CSS for menus and overlays |
| Server | `Bun.serve` with native WebSocket |
| Shared contract | `@emberfall/shared` workspace package |
| Content | `@emberfall/content` workspace package, validated by zod 4.6.7 |
| Data | SQLite via `bun:sqlite` |
| Typecheck | `bun check -b` (built into Bun) |
| Lint | `oxlint` 1.96.0 via the `lint` script |
| Format | `bun fmt` (built into Bun) |
| Unit tests | Vitest 5.1.2 |
| End-to-end | Playwright 1.65.2, 2–4 real browser clients |
| CI / CD | GitHub Actions → GHCR → Coolify deploy webhook |
| Hosting | Coolify, one Docker container, port 3000 |

## Version pins (checked 2026-12-02)

| Package | Version |
|---|---|
| `bun` | 1.4.5 |
| `typescript` | 7.0.2 |
| `vite` | 8.4.1 |
| `pixi.js` | 8.23.0 |
| `zod` | 4.6.7 |
| `vitest` | 5.1.2 |
| `oxlint` | 1.96.0 |
| `@playwright/test` | 1.65.2 |
| `@vitest/coverage-v8` | 5.1.2 |
| `@types/bun` | 1.4.5 |

No Biome, ESLint, or Prettier dependency. Bun covers check and format; oxlint covers lint.

## Languages and runtimes

- **TypeScript 7.0.2** everywhere, `strict: true`.
- **Bun 1.4.5** runs the server, scripts, tests, the type checker, and the
  formatter. **oxlint 1.96.0** is the linter. Bun executes TypeScript directly;
  the server has no build step in development.
- **Node 26.14.0 LTS** ("Lithium") is current, but not required. The machine has
  24.22.2, which is fine because Bun is the primary runtime.
- **Browser target:** last two versions of Chrome, Edge, Firefox, and Safari,
  with WebGL2 and WebSocket support.

## Frameworks and libraries

- **Vite 8** for the client dev server and production bundle.
- **PixiJS 8.23.0** for the playfield, sprites, particles, and camera. Pin the
  exact version; do not float majors.
- **DOM/CSS** for the lobby, dawn overlay, summary, settings, and HUD text.
  Pixi owns the world; the DOM owns forms and long text.
- **zod 4.6.7** for content validation at server boot and protocol payload
  guards at the edges.
- **`Bun.serve`** for HTTP and WebSocket on one port. No Express, no Socket.IO.
- **`bun:sqlite`** for run records. No ORM.

## Package manager and build tooling

- **Bun workspaces.** Four packages: `client/`, `server/`, `shared/`, `content/`.
  One root lockfile, one install, explicit `@emberfall/*` imports.
- Root `package.json` exposes: `dev`, `test`, `test:e2e`, `test:e2e:smoke`,
  `sim`, `build`, `check`, `lint`, `fmt`, `fetch-assets`.
- `tsconfig.base.json` holds shared compiler options; each package extends it.
- Vite resolves workspace packages directly. `bun build` produces the server
  bundle. In production Bun serves the built client and the WebSocket from the
  same container.

## Type checking

`bun check` is Bun's built-in checker (Bun 1.4.3+). It reads `tsconfig.json`,
reports TypeScript 7.0.2 rules, and uses every CPU core.

- Primary command: `bun check -b` from the root, which follows workspace project
  references.
- No `tsc --noEmit` in the normal workflow. `tsc` is kept only if a package ever
  needs `.d.ts` output.
- `bun test --check` and `bun build --check` gate tests and builds on types.
- `typescript@7.0.2` stays as a dev dependency so the editor's language server
  matches Bun's bundled checker. `bun -p process.versions.typescript` confirms
  the version.
- `@types/bun` provides Bun globals; `tsconfig` must list `"types": ["bun"]`
  because TypeScript 6+ no longer auto-includes every `@types` package.
- Caveat: the checker is young and tracks a specific TS version. Pin Bun in CI
  and treat a Bun upgrade like a TypeScript upgrade.

### Base `tsconfig.json`

```json
{
  "compilerOptions": {
    "lib": ["ESNext"],
    "target": "ESNext",
    "module": "Preserve",
    "moduleDetection": "force",
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "noEmit": true,
    "strict": true,
    "skipLibCheck": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "types": ["bun"]
  }
}
```

## Lint and format

- **`bun lint`** runs the root `lint` script, which invokes **oxlint 1.96.0**.
  oxlint is Rust-fast, zero-config, and has no type-aware rules; `bun check -b`
  covers types separately. Add project rules in `.oxlintrc.json` if the defaults
  are too loose.
- **`bun fmt`** is Bun's built-in Prettier-compatible formatter for TS/JS, CSS,
  HTML, JSON, YAML, Markdown, and more. `bun fmt --check` is the CI command;
  `--staged` formats only staged files; `--changed` formats what differs from the
  default branch.
- Formatting options live in `bunfig.toml` under `[fmt]`.
- *Corrected 2026-12-02:* Bun 1.4.5 (and 1.4.4) ships `bun check` and `bun fmt`
  but **no `bun lint`**. Phase 1 added `oxlint` as the single lint dependency;
  the earlier "built into Bun" note was wrong.

## Data stores and schemas

- **SQLite** at `./data/emberfall.sqlite` in development, on a Coolify
  persistent volume in production (`DATABASE_PATH` env, FR-10).
- Tables: `players`, `runs`, `run_players` (GDD §20.5).
- Migrations via `PRAGMA user_version`; no migration framework.
- Writes happen once at run end, never per tick.
- Records travel over the WebSocket protocol (v18 `recordsRequest` /
  `clearStats`); there is no HTTP records endpoint. Client identity is a
  localStorage UUID (`emberfall.identity.v1`, D103).
- If the DB cannot be opened at boot, the server logs a warning and
  continues without persistence.
- No Redis, no Postgres, no external cache.
- *Updated 2026-12-10 (track `20261210-run-history-end-of-run-summary`,
  RM-19):* run-history persistence implemented as above; the env var is
  `DATABASE_PATH`, correcting the earlier `DB_PATH` note.

## External services and APIs

- **Coolify** for the container, TLS, and the persistent volume.
- **GitHub Actions** for typecheck, lint, format check, tests, build, and E2E,
  running as parallel cached jobs with a < 5 minute PR target.
- **GitHub** for source and pull requests.
- **Traefik / Cloudflare** in front of Coolify for TLS and WebSocket keep-alive.
- **Discord** for voice; the game does not integrate with it.

## Hosting and deployment

- Single Docker image, multi-stage build on `oven/bun:1.4.5`.
- Build stage: install with a frozen lockfile and `bun run build`. CI already
  ran typecheck, lint, format, and tests, so the image build stays fast.
- Runtime stage: copy the client bundle, server bundle, and content; run as a
  non-root user.
- One replica. Rooms live in memory, so horizontal scaling is out of scope.
- Port `3000`; health check `GET /health`; WebSocket at `/ws`.
- **Registry:** `main` pushes `ghcr.io/mansyar/emberfall:sha-<short>` and
  `:latest`; PRs build the image without pushing.
- **Deploy:** the `main` job calls the Coolify webhook after all checks; it
  skips cleanly when the webhook secrets are absent. Deploys happen between
  sessions because a restart drops active runs.
- Client connects to `wss://<same-host>/ws`; no CORS and no separate API host.
- WebSocket keep-alive ping every 5 s so Traefik/Cloudflare do not idle-close
  the socket.

## Test and coverage

- **Unit:** Vitest, colocated under `tests/unit/` and package-level `*.test.ts`.
- **Coverage:** Vitest v8 provider. Gate: 80% on new code in `shared/` and
  `server/`; `client/` is excluded and covered by playtests and screenshots.
- **End-to-end:** Playwright launches 2–4 browser contexts against a local
  server, creates a room, and asserts shared state. A 2-client smoke test is the
  PR gate; the full suite runs on `main`. E2E is never part of `bun run verify`.
- **Balance:** `bun run sim` runs the headless simulation and prints a summary.
- **Test runner shape (2026-12-09, track `20261209-test-speed-flake-hardening`):**
  Vitest workers are bounded (`VITEST_MAX_WORKERS`, default 4, invalid → 4) and
  the unit (5 s) and integration (30 s) projects carry separate test/hook
  timeouts via `vitest.config.ts` projects; a catch-all `package` project
  (unit timeouts) keeps colocated package-level `*.test.ts` files discoverable.
  `bun run verify` is
  static + unit + build only; integration and coverage run as separate
  single-run layers (`bun run test:integration`, `bun run test:coverage`) —
  see `conductor/workflow.md` for the layering, the known-flake registry, and
  the targeted-rerun protocol. The Chromium smoke runner builds a
  per-worktree image tag (worktree + HEAD + Dockerfile hash + working-tree
  hash) so parallel worktrees never share an `emberfall:test` image and
  uncommitted edits never reuse a stale image.
- **CI shape (fast but sufficient):** parallel jobs, cached install, PR budget
  under 5 minutes.
  - `static` (check, lint, fmt) and `unit` (Vitest + coverage) run in parallel.
  - `docker` builds the image without pushing, runs it, and asserts `/health`.
  - On wire changes, the 2-client E2E smoke runs against that container; there
    is no separate Bun build job and no dev-server E2E.
  - `main` additionally pushes `ghcr.io/mansyar/emberfall:sha-<short>` and
    `:latest`, then calls the Coolify webhook.
  - The deploy job skips cleanly when `COOLIFY_WEBHOOK`/`COOLIFY_TOKEN` are absent.
  - `concurrency` cancels superseded runs; Bun, Playwright, and Docker layer
    caches are restored.

## Local development environment

- No containers required for day-to-day work.
- `bun install`, then `bun run dev` starts Vite on `5173` and Bun on `3000`, with
  Vite proxying `/ws` to Bun.
- `bun run fetch-assets` copies the pinned CC0 subset into `client/public/art/`
  from `client/public/art/manifest.json` and the pinned CC0 audio subset into
  `client/public/audio/` from `client/public/audio/manifest.json`;
  `bun run fetch-assets:check` verifies every checksum, license, and byte count
  offline. The committed subsets (57 art assets, ~1.4 MB; 26 Kenney CC0 audio
  samples, ~354 KB, added 2026-12-06) and license files keep builds offline and
  fast.
- Client audio (added 2026-12-06) uses the native browser Web Audio API only
  (zero new runtime dependencies): a 4-bus mixer (`master`, `sfx`, `ambience`,
  `music`) with `localStorage` persistence (`emberfall.audio.v1`), pinned CC0
  SFX/jingles with procedural fallback synthesis, and procedural campfire/wind
  ambience + adaptive music beds.
- The pixel UI font is a `fontTools.subset` rebuild of Kenney `kenpixel.ttf`
  because the upstream file fails Chromium OTS decoding; `fetch-assets` preserves
  the rebuilt file instead of overwriting it.
- SQLite is created on first run; delete `./data/emberfall.sqlite` to reset.
- No secrets are required locally. Production reads `COOLIFY_WEBHOOK` and
  `COOLIFY_TOKEN` from GitHub secrets; the app itself needs neither.

## Constraints

- CC0 assets only (Kenney Tiny Dungeon, Tiny Town, Particle Pack, Pixel UI,
  Kenney Fonts; Clint Bellanger Tiny Creatures).
- No database server; SQLite is embedded.
- No native wrapper in v1; web + PWA only.
- Desktop-first; mobile is out of scope.
- Single developer plus a coding agent; tooling must stay legible.

## Rejected alternatives

- **Tauri / Electron:** deferred. PWA install covers v1; a native wrapper adds
  build and signing work without gameplay value yet.
- **Colyseus:** an extra room/state layer over a model that is already simple.
  Native WebSocket plus a hand-written protocol is less magic and easier to
  debug.
- **Phaser:** heavier and more opinionated than needed; Pixi gives direct control
  over the render loop and snapshot interpolation.
- **Godot:** excellent engine, but web export, binary protocol control, and
  agent-friendly iteration are weaker for this workflow.
- **React:** the menus are a handful of screens; DOM plus TypeScript is enough.
- **Postgres / Redis:** a single replica with embedded SQLite needs neither.
- **Socket.IO:** native WebSocket is sufficient; no fallback transport needed.
- **msgpack / protobuf:** a hand-packed binary codec is smaller and has no schema
  compiler; the message set is small and stable.
- **ESLint + Prettier + Biome:** rejected. Bun ships `bun fmt` and `bun check`
  but no linter, so oxlint is the one lint dependency; neither Prettier nor a
  formatting plugin is needed.
- **Bun test runner:** Vitest is kept because it shares Vite's transform pipeline
  and has the coverage provider the project needs.

## Deferred experiments

- **Bun AOT (`bun compile`).** Experimental in Bun 1.4.5. It compiles typed
  TypeScript to machine code and embeds the runtime, giving faster startup and
  better typed-code throughput. Emberfall's server is I/O-bound at 20 Hz with a
  40-enemy cap, so the gain is not needed for v1. AOT also removes the JIT,
  freezes built-ins, and prevents breakpoints. Revisit at M4 if profiling shows
  a CPU bottleneck; stable `bun build --compile` already covers single-binary
  packaging.

## Upgrade and maintenance policy

- Pin exact dependency versions; no floating majors.
- Upgrade Bun minor versions at milestone boundaries, then run `bun check -b`,
  `bun lint`, unit, e2e, and the sim before deploying.
- Treat a Bun upgrade as a TypeScript upgrade: `bun check` tracks a specific TS
  version, so verify the editor and CI still agree.
- Review dependency updates monthly; do not auto-merge.
- Keep `shared/` dependency-free except for TypeScript types.
- Revisit PixiJS and Vite majors only between milestones.

## Open questions & assumptions

- **Assumption:** Bun's native WebSocket is sufficient for 4 players and 20 Hz
  snapshots without a compression extension.
- **Assumption:** WebGL2 is available on all target machines.
- **Assumption:** oxlint's default rule set is strict enough; add rules in
  `.oxlintrc.json` if it is not.
- **Open:** whether `bun fmt` import sorting is enabled in `bunfig.toml`.
