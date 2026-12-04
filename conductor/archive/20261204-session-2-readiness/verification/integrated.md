# Integrated verification — `20261204-session-2-readiness`

- Track: Session-2 readiness: legibility and end-of-run actions
- Branch: `feat/20261204-session-2-readiness`
- Base: `fc9146d33c29e0c7df94d9ae11121a7bd7f8b00a`
- Head at verification: `118f800` (runtime code after both review-fix phases; the
  trailing commits are plan/metadata/evidence only)
- Date: 2026-12-05

## Strategy

| Layer | Command | Result |
| --- | --- | --- |
| Static | `bun check -b`, `oxlint`, `bun fmt --check` (inside `bun run verify`) | exit 0 — no type errors in 150 files; 172 files formatted |
| Unit | `bun run test` (inside `bun run verify`) | exit 0 — 914 tests in 67 files |
| Build | `bun run build` (inside `bun run verify`) | exit 0 — client 258.91 kB entry; server 168.69 kB |
| Integration | `bun run test:integration` | exit 0 — 101 tests in 12 files |
| E2E (container) | `docker build -t emberfall:test .` then `bun run test:e2e:smoke` | exit 0 - 9 passed in 2.7 min, image `sha256:a6b4c9cff41d` (rebuilt after both review-fix phases) |
| Smoke | `bun run smoke` | exit 0 — `/health` 200 on port 55859 |
| Coverage | `bun run test:coverage` | exit 0 — 95.3% lines (2,050/2,151), 95.39% statements, 90.21% branches (gate 80, server/shared scope) |
| Performance | `.conductor/evidence/perf-240.mjs`, four players / 40 enemies headed | one client 238 fps (refresh cap); four renderers 120 fps tier; base matches — see below |

The container E2E is the one that matters most for this track: it is the only layer
that can see CSS hit testing. Its first run found the defeat-card buttons were
unclickable (`.hud` is `pointer-events: none`; `.hud-overlay--ended` never opted
back in), which unit and integration suites could not detect. The fix is
`client/src/styles/hud.css` + a UI-art regression assertion, and the re-run is
green at 9/9 including both restart flows and the camera fallback.

## Requirement trace

| ID | Status | Evidence |
| --- | --- | --- |
| FR-1 follow camera, dead zone, zoom 1.6-2.0, arena clamp | covered | `client/src/render/camera.ts` (`cameraTarget`, `clampCameraOffset`, `stepCameraOffset`, `FollowCamera`); `tests/unit/client-camera.test.ts` |
| FR-2 `?camera=fixed` | covered | `readCameraMode` in `camera.ts`; `tests/unit/client-camera.test.ts`; runtime half in `tests/e2e/restart.spec.ts` camera test (mode `fixed`, zoom 1 vs `follow`, 1.75) |
| FR-3 body ~10 px visual radius, collision unchanged | covered | `PLAYER_VISUAL_RADIUS_PX = 10`; `PLAYER_RADIUS_PX = 6` untouched; `tests/unit/client-movement.test.ts`, `tests/unit/client-ui-art.test.ts` |
| FR-4 wider bullet core and longer trail, tuning unchanged | covered | `client/src/render/combat.ts` core 5 px and 24×2 trail; `PISTOL` 8 damage / 3 per s / 600 px per s / 12 mag / 1200 ms asserted unchanged |
| FR-5 VFX proportional to the body | covered | `bodyScale()` from `FX_TEXTURE_PX = 512`; largest sprite 22 px, spawn ring 32 px, ceiling 40 px; `WISP_GLOW_RADIUS_PX = 20` pinned to `REVIVE.wispLightRadiusPx`; `reviveBurstRadiusPx` 10→20 px; `tests/unit/art-vfx.test.ts`, `tests/unit/client-ui-art.test.ts` |
| FR-6 protocol v5 `restart` resets in place | covered | `PROTOCOL_VERSION = 5`, tag 22; `server/src/server.ts` `handleRestart` calls one `restartRun` and broadcasts `runRestarted`; `tests/integration/restart-leave.test.ts` |
| FR-7 restart from ended, downed, or spectating; no host | covered | `tests/integration/restart-leave.test.ts` — "restarts from a downed player…", "also restarts from a player who is spectating" |
| FR-8 protocol v5 `leave` | covered | tag 23; `handleLeave` reuses `handleDisconnect` then closes; `restart-leave` covers leaver removal, last player, pre-join |
| FR-9 defeat overlay Restart + Back to lobby + summary | covered | `client/index.html` `#ended-restart` / `#ended-lobby`; `client/src/main.ts:241-244`; E2E tests 1 and 2 |
| FR-10 aim, fire, reload, movement, dash, contact unchanged | covered | `PISTOL` values pinned by test; dash input untouched; camera transform only affects pointer→world inversion (`screenToWorld`) with existing `stepAim` maths |
| FR-11 reduced motion snaps the camera | covered | `FollowCamera.update` snap path; `tests/unit/client-camera.test.ts` |
| FR-12 debug camera mode/zoom, restart/leave, README | covered | `getDebugState().camera`; `window.__emberfallDebug.restartRun()` / `leaveRoom()`; README controls, ending, dev surface |
| NFR-1 no frame-rate regression | covered (parity) | matched alternating four-client runs put both commits on the same 80/120 vsync tiers; single client 238.1 fps on both; see the matched table below |
| NFR-2 v4 client rejected with `version_mismatch` | covered | `tests/unit/protocol.test.ts` — "rejects a v4-tagged restart with version_mismatch", "rejects a version mismatch and reports the received version" |
| NFR-3 camera never reveals the void or clips overlays | covered | clamp in `camera.ts` with arena bounds from the design space; camera applies to `world` only, HUD and overlays are DOM siblings outside it |
| NFR-4 no new art assets | covered | no `client/public/art/**` change; `fetch-assets:check` untouched by this track |
| NFR-5 restart atomic for the room | covered | one `restartRun` then one snapshot then one `runRestarted`; stale-report grace armed for every roster player (`tests/integration/restart-leave.test.ts`) |
| AC-1 character at least ~1.7x and inside the view | covered | radius 6→10 (1.67x radius, 2.8x area); E2E restart test asserts the canvas and HUD; `?art=off` shapes scale too |
| AC-2 `?camera=fixed` reproduces the shipped view | covered | camera unit tests + E2E camera test (zoom 1, mode fixed) |
| AC-3 shot visibly traceable; cadence/damage/reload unchanged | covered | core 3->5 px, trail 14x1->24x2; `PISTOL` values pinned; runtime: `shot-trace.png` in the PR media shows the wider core and trail at 1.75x zoom |
| AC-4 reduced motion snaps and clamps | covered | `client-camera` unit tests |
| AC-5 VFX/ring/glow within budget | covered | `art-vfx` px budget assertions; `client-ui-art` glow/ring equality |
| AC-6 two clients restart to night 1, full HP, same roster and code | covered | E2E test 1 + `restart-leave` integration |
| AC-7 downed and spectating players can each trigger restart | covered | `restart-leave` — two named tests |
| AC-8 lobby action removes the player and clears the code | covered | E2E test 2; `restart-leave` leaver tests |
| AC-9 overlay shows both actions and keeps the summary | covered | `client/index.html`, `styles/hud.css` pointer-events rule, `client-ui-art` markup/CSS assertions, E2E |
| AC-10 v4 client refused at join | covered | `protocol.test.ts` version-mismatch tests |
| AC-11 container E2E wipe→restart and leave→lobby | covered | 9/9 container run, both `restart.spec.ts` flows |
| AC-12 README + GDD D04/§5.4 describe camera, fallback, actions | covered | `README.md`, `docs/GDD.md` (D04, §5.4, §17.1 item 5, §20.1) |
| AC-13 fps at four players/40 enemies ≥ 240 baseline | **partial** | 238 fps single client; 120 fps tier with four renderers; base commit matches. Absolute 240 with four rendering clients is not reproducible on this laptop's iGPU — recorded as debt, not a pass |

## Performance detail

Environment: Intel Iris Xe driving a 2560×1440 display at 239 Hz, RTX 3070 Ti
Laptop GPU present, Playwright 1.65.2 Chromium headed with
`--disable-backgrounding-occluded-windows --disable-renderer-backgrounding
--disable-background-timer-throttling`, server = container built from each commit,
`DEV_TOOLS=1`, four 1280×720 clients in one room with 40 enemies, 5 s sample.

Matched A/B runs, alternating order, identical probe settings:

| Run | Branch `e517ec9` (fps per client) | Base `fc9146d` (fps per client) |
| --- | --- | --- |
| A | 81.3 / 117.6 / 117.6 / 119.0 | 80.0 / 80.0 / 80.0 / 80.0 |
| B | 80.6 / 80.6 / 80.6 / 80.6 | 117.6 / 80.6 / 81.3 / 81.3 |
| C | 80.0 / 80.0 / 80.0 / 80.0 | 80.0 / 80.0 / 80.0 / 80.0 |
| Single client | 238.1 (1%-low 220.6) | 238.1 (1%-low 223.9) |

Per-client frame rate in the four-window configuration lands on the display's 80 or
120 vsync tier depending on window compositing on the integrated GPU, and the same
build produces both tiers across runs. The earlier "80 branch vs 119 base" pair was
an unmatched single sample; at matched settings the two commits share one
distribution, so **NFR-1 is covered as parity**. `?camera=fixed` also measures on
those tiers and `?art=off` restores the 120 tier, so the tier split is integrated
GPU fill rate from four full-size scenes, not the camera transform. AC-13 stays
partial: four full-size clients cannot reach the 240 fps single-client baseline on
this hardware, while a single client holds the 238 fps refresh cap on both commits.

## Notes carried forward

- The defeat-card hit-test defect existed only in the integration of Phase 3 code
  with the HUD's pointer-events rule; it is now covered by both a CSS assertion and
  two container E2E flows.
- `?camera=fixed` is documented as presentation-only and is proven so by the E2E:
  the same room and gameplay values serve both pages.
- The perf probe lives in `.conductor/evidence/perf-240.mjs` (untracked scratch) and
  now supports `PERF_CLIENTS`, `PERF_TEAMMATE_SIZE`, `PERF_SAMPLE_FIRST`, and
  `PERF_QUERY` for A/B runs; the numbers above record the exact settings used.
