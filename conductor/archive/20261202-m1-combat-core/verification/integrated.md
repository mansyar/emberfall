# Integrated Verification — M1a: Combat Core

| Field | Value |
|---|---|
| Track | `20261202-m1-combat-core` — M1a: Combat Core |
| Branch | `feat/20261202-m1-combat-core` |
| Base | `edb3ca1` (`main`) |
| Head | `c9447f8` (code; `e500ff8` plan state) |
| Date | 2026-12-02 |
| Result | PASS — every verification layer green at the head |

## How to read this

Each phase has its own `phase-<n>.md` with command output and acceptance detail. This file records
the combined gate run on the finished branch, the requirement trace, and the known limits.

## Integrated run at `c9447f8`

Working tree clean apart from untracked `.conductor/`.

| Layer | Command | Result |
|---|---|---|
| Static + unit + build | `bun run verify` | exit 0. 67 files typechecked, oxlint clean, 84 formatted, 24 test files / **309 tests**, client 875 modules (411.66 kB entry), server 116.69 KB |
| Coverage | `bun run test:coverage` | exit 0. **97.76%** statements / **93.33%** branches / **98.24%** functions / **97.71%** lines (gate 80%) |
| Integration | `bun run test:integration` | exit 0. 6 files / **61 tests** in 4.58 s |
| Container image | `docker build -t emberfall:test .` | exit 0 — `sha256:935cebaf10a6…`, multi-stage image on `oven/bun:1.4.5`, non-root `bun` runtime |
| Container smoke | `bun run smoke:container` | `container-smoke: ok — /health 200 and the client served on host port 32782` |
| Two-client E2E | `bun run test:e2e:smoke` | exit 0. `1 passed (11.0 s)` — flag-gated debug bridge, coordinate movement, three-hit kill with target-id absence on both tabs, downed teammate |
| CI | GitHub Actions on the PR | pass - run `46865859777` at `4cc37b4`: `static` 13 s, `unit` 21 s, `docker` 1 m 30 s including the container E2E; `deploy` skipped on the PR. Final head `87ebe58` (fire-parser fix) also passed: run `46866736509` |

Coverage detail: `server/src/sim` 97.15% lines, `server/src/rooms.ts` 95.23%, `shared/src` 98.43%.
`client/` remains excluded by design.

## Requirement trace

### Functional

| ID | Requirement | Evidence | Status |
|---|---|---|---|
| FR-1 | Protocol v2 snapshots carry HP/downed, fire HP, bounded enemies; v1 rejected | `shared/src/protocol.ts` `PROTOCOL_VERSION = 2`; codec range checks; `tests/unit/protocol.test.ts` version-mismatch and field cases; `tests/integration/rooms.test.ts` rejects a v1 join | PASS |
| FR-2 | Pistol, Shade, campsite are typed and validated content | `content/src/schemas.ts` (zod strict, unique ids, 5–7 obstacles, exactly 8 spawns, ≥220 px from fire); `tests/unit/content.test.ts` | PASS |
| FR-3 | Shared collision math stops players, enemies, and projectiles at obstacles and bounds | `shared/src/geometry.ts`; `tests/unit/geometry.test.ts`; `tests/unit/client-collision.test.ts`; `client/src/game/projectiles.ts` | PASS |
| FR-4 | Server spawns ≤ 6 Shades, 16 px flow field every 200 ms, contact every 500 ms, 8 s respawn | `server/src/sim/flow-field.ts`, `server/src/sim/world.ts`; `tests/unit/flow-field.test.ts`, `tests/unit/shade.test.ts`, `tests/integration/shades.test.ts` | PASS |
| FR-5 | Client pistol 3/s, local projectiles, dash 320 px/s × 0.16 s, 1.4 s cooldown, no i-frames | `client/src/game/game.ts`, `projectiles.ts`, `dash.ts`; `tests/unit/client-projectiles.test.ts`, `client-dash.test.ts`; live browser trace captured 12 tag-8 `shot` frames | PASS |
| FR-6 | Server accepts only live, in-range, ≤ 8 damage, 5/s hits; applies damage, death, kill credit; broadcasts | `world.ts` `acceptHit` (rate → downed → enemy → damage → range); shot origins clamped to 64 px of the server-tracked avatar; `tests/unit/damage.test.ts`; `tests/integration/damage.test.ts` (forged origin rejected), `combat-loop.test.ts` | PASS |
| FR-7 | Fire 100 HP, 4/s per adjacent Shade, ends at 0 | `world.ts` `stepWorld`/`damageFire`; `tests/unit/shade.test.ts`, `tests/unit/world.test.ts`; `tests/integration/combat-state.test.ts` | PASS |
| FR-8 | Players 100 HP, 10 damage per contact tick, downed at 0, room ends when all downed | `world.ts` `applyReport`/`evaluateEnd`; `tests/integration/combat-loop.test.ts` ends the room with both players downed | PASS |
| FR-9 | Client renders obstacles, Shades, fire, trails, hit flash, HUD, overlays without hiding the arena | `client/src/render/combat.ts`, `client/src/ui/hud.ts`; browser session showed fire/HP/dash/Shades/kills and the `The night is lost` overlay | PASS |
| FR-10 | Two clients demonstrate the loop from the built container | `tests/e2e/smoke.spec.ts` against `emberfall:test` (11.0 s); `tests/integration/combat-loop.test.ts` covers join → shared enemies → three-hit kill → all downed → end | PASS |

### Non-functional

| ID | Requirement | Evidence | Status |
|---|---|---|---|
| NFR-1 | 20 Hz, ≤ 6 enemies, snapshot < 8 KiB, 60 fps | 50 ms server tick; `MAX_SHADES = 6`; worst-case 4-player/6-enemy snapshot measures **473 bytes** in `tests/unit/protocol.test.ts`; Pixi renders 872 modules at 1280×720 in the browser session | PASS |
| NFR-2 | Malformed/oversized/non-finite/out-of-order frames rejected without stopping the tick | `codec.ts` non-finite and range checks; `server.ts` `maxPayloadLength`; `tests/unit/protocol.test.ts` raw NaN/oversize cases; `tests/integration/rooms.test.ts` protocol-error then continued snapshots | PASS |
| NFR-3 | 80% coverage on new `shared/`/`server/`, `client/` excluded | 97.76/93.33/98.24/97.71; `server/src/sim/**` added to `coverage.include` in Phase 6 | PASS |
| NFR-4 | `verify` < 60 s, PR CI < 5 min, no PR deploy | `verify` 7 s locally; CI `static`/`unit`/`docker` only, `deploy` gated to `main` | PASS |
| NFR-5 | WASD/arrows, mouse aim, hold LMB, Space dash; shape/motion not color alone | `client/src/game/input.ts`; `client/index.html` hints; hit flash + fire pulse + overlays carry text, not color only | PASS |
| NFR-6 | M0 room behavior intact | 309 unit tests include the M0 room suite; integration 61/61; E2E still proves room join and movement | PASS |

### Acceptance criteria

| ID | Evidence | Status |
|---|---|---|
| AC-1 | `combat-loop.test.ts`: same-tick `enemies` deep-equal and equal `fireHp`/`fireMaxHp`; E2E: identical `Shades n` and `Fire 100/100` on both tabs | PASS |
| AC-2 | `combat-loop.test.ts`: three 8-damage hits → `enemyHp` `[16, 8, 0]`, `killed` `[false, false, true]`, killer `kills` 1 | PASS |
| AC-3 | `tests/unit/damage.test.ts` (rate/sequence/damage), `tests/integration/damage.test.ts` (dead enemy, out of range) — rejected reports leave HP unchanged | PASS |
| AC-4 | `tests/unit/geometry.test.ts`, `client-collision.test.ts`, `client-dash.test.ts`; server resolves reported positions; E2E proves remote movement by sampled coordinates | PASS |
| AC-5 | `tests/unit/shade.test.ts` (4 HP/s within 24 px), `tests/unit/world.test.ts` (fire 0 ends), `combat-state.test.ts`; browser showed fire drain | PASS |
| AC-6 | `combat-loop.test.ts` all players downed → `ended: true`; `client/src/game/health.ts` unit tests; overlay handlers `setDowned`/`setEnded` | PASS (solo immediately shows the ended overlay, which supersedes the downed marker) |
| AC-7 | `tests/unit/protocol.test.ts` v1 frame → `version_mismatch`; `tests/integration/rooms.test.ts` room keeps serving v2 clients after rejecting v1 | PASS |
| AC-8 | `client-dash.test.ts` (51.2 px, cooldown); browser: Space → `Dash 1.2s` then `Dash ready`; early second dash ignored | PASS |
| AC-9 | The integrated run table above; M0 room tests inside the 309; container smoke and two-client E2E green | PASS |

## Known limits (carried to later milestones)

- One arena, one enemy type, one weapon; no revive, waves, nights, upgrades, cards, audio, or
  persistence.
- `welcome` is sent only to the joining socket (unchanged M0 behavior); rosters converge on the next
  snapshot.
- `bun run test:e2e:smoke` runs an already-built `emberfall:test` image by design. Rebuild before
  running it locally; CI builds the image in its `docker` job first.
- Hit reports are client-computed and server-validated; shot origins are clamped to the tracked avatar,
  but a client that lies about its own position still controls its range. Anti-cheat is intentionally
  out of scope for a private-room game with siblings.
- Known E2E note: the kill proof uses the target-id assertion rather than a count delta, because the
  5 s spawn ramp can refill the room. The E2E marks both avatars invulnerable through `?debug=1` so a
  slow container cannot turn the timed movement/kill proofs into a death test. N6: the relayed shot
  trail is cosmetic and still carries the unclamped origin.
- The `?debug=1` bridge is unauthenticated and gives auto-aim at the server's 5/s hit bucket; it is a
  PvE-only convenience with no persisted score, not a production control path.
- NFR-1's 60 fps target is unmeasured; the snapshot budget (473 bytes) and 20 Hz cadence are verified.

## Deviations carried by the track

- `server/src/server.ts`, `client/src/main.ts`, and `client/src/net/connection.ts` received
  compile-only adaptations in Phase 1 as the protocol grew.
- Phase 3 added additive tag 12 `enemyContact` without bumping `PROTOCOL_VERSION`; the client ignores
  it until Phase 5 uses it.
- Phase 5 widened its Touches to `server/src/sim/world.ts` to send the enemy body radius.
- Phase 6 added `vitest.config.ts` to gate `server/src/sim/**`.
