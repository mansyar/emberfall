# Review — `20261204-session-2-readiness`

- Track: Session-2 readiness: legibility and end-of-run actions
- Branch: `feat/20261204-session-2-readiness`
- Base: `fc9146d33c29e0c7df94d9ae11121a7bd7f8b00a`
- Head under review: `2f18487` (`38ab3d5` is the runtime head; the review-fix phases are R1 `e517ec9` and R2 `38ab3d5`)
- Reviewer: `conductor-reviewer` subagent, read-only
- Round: 3 (final; R1 and R2 deltas both confirmed)
- Verdict: **PASS**

## Verification run

| Check | Command | Result |
| --- | --- | --- |
| Static | `bun check -b`, `oxlint`, `bun fmt --check` (via `bun run verify`) | pass — 150 files typecheck clean, 172 formatted |
| Unit | `bun run test` (via `bun run verify`) | pass - 914 tests in 67 files |
| Build | `bun run build` | pass — client 258.91 kB, server 168.69 kB |
| Integration | `bun run test:integration` | pass - 101 tests in 12 files |
| E2E | `bun run test:e2e:smoke` (container `emberfall:test` `sha256:a6b4c9cff41d.`) | pass - 9/9 in 2.7 min |
| Smoke | `bun run smoke` | pass — `/health` 200 |
| Coverage | `bun run test:coverage` | pass — 95.3% lines (2,050/2,151) |
| Performance | `.conductor/evidence/perf-240.mjs` | recorded, NFR-1 comparison questioned (F4) |

The reviewer confirmed the camera math (inversion at 1.75 and the fixed-mode
identity), server-side atomic restart/leave, and the minimal `.hud-overlay--ended`
fix, and found no Critical or High issue. It did not re-run the suites; it read the
sources and the recorded evidence.

## Requirements

| Requirement | Status | Evidence |
| --- | --- | --- |
| FR-1 follow camera, dead zone, clamp | covered | `client-camera.test.ts` |
| FR-2 `?camera=fixed` | partial | unit identity + E2E mode/zoom; gameplay equality only implied (F3) |
| FR-3 body scale, collision unchanged | covered | `client-movement`, `client-ui-art` |
| FR-4 wider core and trail | partial | geometry pinned; "visibly traceable" is visual, not asserted (AC-3) |
| FR-5 VFX proportional | covered | `art-vfx`, `client-ui-art` |
| FR-6 restart in place | covered | `restart-leave`, E2E test 1 |
| FR-7 downed/spectating restart | covered | `restart-leave` |
| FR-8 leave | covered | `restart-leave`, E2E test 2 |
| FR-9 overlay actions + summary | covered | `client-ui-art`, E2E |
| FR-10 aim/fire/reload/movement unchanged | partial | tuning pinned; aim inversion untested at game level (F3) |
| FR-11 reduced motion snaps | covered | `client-camera` |
| FR-12 debug + README | covered | E2E, README |
| NFR-1 no fps regression | partial | parity at one configuration, open gap at 4×full-window (F4) |
| NFR-2 v4 rejected | covered | `protocol.test.ts` |
| NFR-3 no void, no HUD clip | covered | clamp tests; HUD is DOM outside the world layer |
| NFR-4 no new assets | covered | no `client/public/art/**` change |
| NFR-5 restart atomic | partial | server atomic; client visual state leaks (F1) |
| AC-1 character scale | covered | `client-ui-art`, E2E |
| AC-2 fixed view identity | partial | F3 |
| AC-3 shot traceability | partial | geometry only |
| AC-4 reduced-motion clamp | covered | `client-camera` |
| AC-5 VFX budget | covered | `art-vfx`, `client-ui-art` |
| AC-6 two-client restart | covered | E2E test 1 |
| AC-7 downed + spectating | covered | `restart-leave` |
| AC-8 lobby exit | covered | E2E test 2, `restart-leave` |
| AC-9 overlay contents | covered | `client-ui-art` |
| AC-10 v4 refused | covered | `protocol.test.ts` |
| AC-11 container E2E | covered | 9/9 |
| AC-12 docs | covered | README, GDD |
| AC-13 fps ≥ 240 | partial | recorded as accepted debt: single-client refresh cap is 238 |

## Findings

| ID | Severity | Location | Summary | Fix |
| --- | --- | --- | --- | --- |
| F1 | Medium | `client/src/game/game.ts:515-552` | `resetRun` clears combat state but not visuals/derived state (`enemyVisuals`, `enemyMotion`, `emberVisuals`, `globVisuals`, `latestPlayers/Enemies/Embers`, `lastCarriedEmbers`, `SnapshotTimeline`). Old enemies interpolate for ~100 ms, each removal emits a death burst, and the fresh run reuses visuals keyed by recycled ids (wrong kind/maxHp, missing spawn effect). | Clear and destroy the visual maps and latest-* arrays; add `SnapshotTimeline.reset(nowMs)` dropping pre-restart frames; or rebuild a visual when kind/maxHp no longer matches. |
| F2 | Medium | `client/src/main.ts:444-449` | `requestRestart` has no in-flight guard, so a double-click or two players pressing Restart sends a second message that the server answers with `invalid_phase: The run has not ended yet.`, which `handleError` writes to `#hud-status` and nothing clears — a permanent red banner on the fresh run. | Debounce client-side (ignore until `runRestarted`, disable the buttons) and make a restart inside the post-restart grace an idempotent no-op server-side. |
| F3 | Medium | `client/src/game/game.ts:1052-1061` | The pointer→world inversion is only tested inside `FollowCamera`; no test exercises `Game`'s aim path, so reverting `screenToWorld` would pass every suite while shots land up-left of the crosshair at 1.75. | Extract a pure `aimRadFromPointer(pointer, camera, local, shake)` and unit-test zoom 1.75, zoom 1, shake, and a clamped arena edge. |
| F4 | Medium | `verification/integrated.md:46` | NFR-1 says "covered (parity)" but parity is only shown at the scaled-window configuration; the 4×full-window row is 80.0 branch vs 119.0 base in a single base sample at a different tiling. | Re-measure base at the exact branch settings and tiling, alternating order; record covered only if the gap disappears, else keep NFR-1 partial with the gap as an open per-client cost. |
| F5 | Low | `client/index.html:123-145` | `#ended` has no `role="dialog"`, `aria-modal`, `aria-labelledby`, and focus never moves to Restart. | Mirror the victory panel's dialog semantics and focus the primary action on show. |
| F6 | Low | `client/src/render/camera.ts:19-22` | `CAMERA_MIN_ZOOM`/`CAMERA_MAX_ZOOM` are exported and documented but never clamp `currentZoom`. | Clamp a configurable zoom against the bounds with a test, or delete the constants and describe a fixed 1.75. |
| F7 | Low | `tests/integration/restart-leave.test.ts:211` | Suite labels cite the wrong requirements (stale-grace labelled FR-9/AC-8; leaving labelled FR-8/AC-9). | Relabel to `(FR-7, FR-10, NFR-5)` and `(FR-8, AC-8)`. |
| F8 | Low | `tests/integration/restart-leave.test.ts:102` | Reaches `TestClient`'s private socket with a double assertion, which the TS style guide forbids. | Add a public `closed()`/`waitForClose()` to `TestClient`. |

## Round 2 - delta confirmations and new findings

The round-2 reviewer confirmed all eight round-1 findings fixed, with the tests named
in the table below, and raised two new Low findings in the R1 code.

| ID | Status | Evidence at the round-2 head |
| --- | --- | --- |
| F1 | fixed | `client/src/game/game.ts` `resetRun` destroys the four visual maps, resets the `latest*` caches, and calls `timeline.reset`; `tests/unit/client-interpolation.test.ts` |
| F2 | fixed | `client/src/main.ts` `requestRestart` guard + `setEndActionsBusy`; `server/src/server.ts` `restartedRooms`; `tests/integration/restart-leave.test.ts` "treats a restart inside the post-restart grace as an idempotent no-op" |
| F3 | fixed | `aimRadFromPointer` at `game.ts`; `tests/unit/client-camera.test.ts` aim suite (1.75, zoom 1, shake, clamped edge, pointer-on-player) |
| F4 | fixed | matched alternating A/B in `verification/phase-R1.md`; both commits appear on both the 80 and 120 tiers, so NFR-1 is parity and AC-13 stays partial |
| F5 | fixed | `client/index.html` dialog + `aria-labelledby`; `tests/unit/client-ui-art.test.ts`; focus move at `hud.ts` is read-only |
| F6 | fixed | `FollowCamera` clamps a supplied zoom; `tests/unit/client-camera.test.ts` bounds |
| F7 | fixed | suites relabelled `(FR-7, FR-10, NFR-5)` and `(FR-8, AC-8)` |
| F8 | fixed | `TestClient.closed()` in `tests/integration/helpers.ts` |
| F9 | Low, fixed in Phase R2 | `SnapshotTimeline.reset` dropped the fresh post-restart frame (`firstKept === -1`), freezing remote avatars up to 50 ms; now keeps the newest frame as the anchor, with a real-order test |
| F10 | Low, fixed in Phase R2 | `handleError` did not clear `restartInFlight`, so a refused restart stranded the defeat card; now clears the flag and re-arms the end actions |
## Round 3 - final delta confirmation

The round-3 reviewer confirmed both R2 findings and found no regression and no new
finding.

| ID | Status | Evidence |
| --- | --- | --- |
| F9 | fixed | `client/src/game/interpolation.ts:281-292` keeps the newest frame as the anchor when `firstKept === -1`; the sampler's `count === 1` branch returns it directly, so no interpolation or extrapolation crosses the restart and the 100 ms delay resumes on the next 20 Hz frame. Tests `tests/unit/client-interpolation.test.ts:236-248` (real push-then-reset order) and `:224-234`; the prefix-drop invariant is still pinned at `:250-262`. |
| F10 | fixed | `client/src/main.ts:456-461` clears `restartInFlight` and calls `setEndActionsBusy(false)` before surfacing the error. The state machine is total: request `:474-475`, success `:503-505`, error `:458-459`, fresh ended transition `:299-300`, welcome `:344-346`, lobby `:525-527`. |

Round 3 also supplied the human-readable half of FR-4/AC-3, which the unit suites can
only pin geometrically: `shot-trace.png` (attached to the PR) shows a fired round's
wider core and trail crossing the frame at 1.75x zoom, next to the 20 px body, with
fire cadence, damage, and reload unchanged.
## Plan compliance

- Every phase contract was followed; the Phase 4 Touches were amended twice
  (`client/src/styles/hud.css` and the pointer-events subtask) because the container
  E2E found a defect the plan could not have anticipated. Both amendments are
  recorded in `plan.md`.
- `tests/e2e/revive.spec.ts` was edited in Phase 3 (summary assertions) and the
  deviation is recorded in the phase evidence and the plan Touches.
- No app-code change was made outside a phase's declared scope without a recorded
  deviation.

## Debt and overrides

- **AC-13 accepted partial.** The 240 fps baseline is a single-client refresh-cap
  figure; the branch reaches 238 fps single-client, and four rendering clients on
  this laptop's iGPU sit on the 120 fps vsync tier. Recorded in `integrated.md` and
  Phase 4 evidence. The reviewer agreed this should not block.
- F1–F8 are all fixable inside this track; they become Phase R1.

## History

| Round | Verdict | Critical | High | Medium | Low | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | PASS WITH FINDINGS | 0 | 0 | 4 | 4 | 0 |
| 2 | PASS WITH FINDINGS | 0 | 0 | 0 | 2 | 8 |
| 3 | PASS | 0 | 0 | 0 | 0 | 2 |

## Doc sync

`none` - README and GDD were reconciled in Phase 4; the review-fix phases changed no documented behaviour. No conductor doc (`product.md`, `product-guidelines.md`, `tech-stack.md`) mentions the camera, restart, or lobby.
